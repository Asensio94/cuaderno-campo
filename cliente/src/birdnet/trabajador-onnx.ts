// BirdNET+ V3.0 dentro de un trabajador, con ONNX Runtime Web.
//
// **Por qué otro trabajador.** V2.4 solo existe para el navegador como LayersModel de TensorFlow.js
// con una capa propia (`trabajador.ts`). V3.0 se publica en ONNX, y el paquete «BirdNET Live» es
// la exportación que el propio equipo de BirdNET hace para correr en un móvil: espectrograma
// dentro del grafo (con `MatMul`, sin `STFT`), convoluciones en media precisión y la sigmoide
// incluida. Aquí entra audio mono a 32 kHz en [-1, 1] y sale una probabilidad por clase: no hay
// capa que reescribir ni normalización que imitar. ONNX Runtime ya viaja con la aplicación por los
// modelos de imagen (§15.23), así que V3.0 no añade un tercer runtime.
//
// **Qué hace.** Recibe del hilo principal las partes del paquete —`modelo.onnx`,
// `geomodelo.onnx` y `labels.json`—, abre las dos sesiones (WebGPU si el navegador lo tiene y el
// modelo arranca en él, WASM de un hilo si no) y:
//
//   - `analizar`: corta el audio en ventanas de 3 s como V2.4 (`ventanear`, a 32 kHz) y pasa
//     cada una por el modelo; devuelve las diez mejores etiquetas de cada ventana.
//   - `lista`: las especies que el geomodelo V3.0.5 espera en unas coordenadas y una semana
//     BirdNET (1–48) con probabilidad ≥ 0,03, el umbral de BirdNET Live. Con semana -1, todo el
//     año: el máximo de las 48 semanas. El geomodelo tiene una salida por especie y su índice es
//     el mismo que el del modelo de audio (lo comprueba el empaquetador).
//
// El protocolo es el de `trabajador.ts`, con los mismos tipos (`mensajes.ts`): el hilo principal
// no distingue qué ejecutor tiene detrás más que por la firma de las hipótesis.

import * as ort from 'onnxruntime-web/webgpu';
// El binario que corresponde a este paquete de ORT (ver `imagen/trabajador.ts`).
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url';

import { POR_VENTANA, UMBRAL_LISTA, mejores, ventanear } from './logica.ts';
import type { Ventana } from './logica.ts';
import type { Cabecera, Cargado, Peticion, Progreso, Respuesta } from './mensajes.ts';

ort.env.wasm.wasmPaths = { wasm: new URL(wasmUrl, self.location.href).href };
ort.env.wasm.numThreads = 1;
ort.env.wasm.proxy = false;

let audio: ort.InferenceSession | null = null;
let geo: ort.InferenceSession | null = null;
let etiquetas: string[] = [];
let hz = 32000;
let backend = '';

const texto = (b: ArrayBuffer) => new TextDecoder().decode(b);

async function hayWebGpu(): Promise<boolean> {
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown | null> } }).gpu;
  if (!gpu) return false;
  try {
    return (await gpu.requestAdapter()) !== null;
  } catch {
    return false;
  }
}

async function liberar(): Promise<void> {
  await audio?.release();
  await geo?.release();
  audio = null;
  geo = null;
  backend = '';
}

async function pasada(muestras: Float32Array): Promise<Float32Array> {
  if (!audio) throw new Error('el modelo no está cargado');
  const entrada = new ort.Tensor('float32', muestras, [1, muestras.length]);
  const salida = await audio.run({ [audio.inputNames[0]]: entrada }, ['predictions']);
  const p = salida.predictions;
  const valores = (p.data as Float32Array).slice();
  p.dispose?.();
  return valores;
}

async function cargar(id: number, cabecera: Cabecera, partes: Record<string, ArrayBuffer>): Promise<Cargado> {
  const modelo = partes['modelo.onnx'];
  if (!modelo) throw new Error('el paquete no trae la parte modelo.onnx');
  await liberar();
  etiquetas = JSON.parse(texto(partes['labels.json'])) as string[];
  if (etiquetas.length !== cabecera.etiquetas) {
    throw new Error(`el paquete dice ${cabecera.etiquetas} etiquetas y trae ${etiquetas.length}`);
  }
  hz = cabecera.audio?.hz ?? 32000;
  const muestras = hz * (cabecera.audio?.segundosVentana ?? 3);

  // WebGPU primero si lo hay; si el modelo no arranca en él (media precisión sin `shader-f16`,
  // un operador sin núcleo), WASM. La primera pasada compila y se hace aquí, con el aviso puesto:
  // un fallo de WebGPU que solo aparece al correr también tiene que caer a WASM.
  const orden: ('webgpu' | 'wasm')[] = (await hayWebGpu()) ? ['webgpu', 'wasm'] : ['wasm'];
  let ultimo: unknown = null;
  for (const ep of orden) {
    try {
      avance(id, `cargando el modelo en ${ep}`);
      audio = await ort.InferenceSession.create(new Uint8Array(modelo), {
        executionProviders: [ep],
        graphOptimizationLevel: 'all',
      });
      avance(id, `primera pasada en ${ep} (compila; la primera vez tarda)`);
      const prueba = await pasada(new Float32Array(muestras));
      if (prueba.length !== etiquetas.length || prueba.some((x) => !Number.isFinite(x))) {
        throw new Error(`la primera pasada en ${ep} no da ${etiquetas.length} probabilidades finitas`);
      }
      backend = ep;
      break;
    } catch (error) {
      ultimo = error;
      await audio?.release();
      audio = null;
    }
  }
  if (!audio) {
    throw new Error(`ONNX Runtime no arranca BirdNET en ${orden.join(' ni ')}: ${ultimo instanceof Error ? ultimo.message : String(ultimo)}`);
  }

  // El geomodelo es pequeño (7 MB) y una pasada son microsegundos: siempre en WASM, que no
  // compite con el de audio por la gráfica.
  if (cabecera.conMetadatos && partes['geomodelo.onnx']) {
    avance(id, 'cargando el filtro geográfico');
    geo = await ort.InferenceSession.create(new Uint8Array(partes['geomodelo.onnx']), {
      executionProviders: ['wasm'],
    });
  }
  return { backend, etiquetas: etiquetas.length, conMetadatos: geo !== null };
}

async function analizar(id: number, pcm: Float32Array): Promise<Ventana[]> {
  if (!audio) throw new Error('el modelo no está cargado');
  const trozos = ventanear(pcm, hz);
  const ventanas: Ventana[] = [];
  for (const [i, t] of trozos.entries()) {
    avance(id, { hecho: i, total: trozos.length });
    const p = await pasada(t.muestras);
    ventanas.push({ inicio: t.inicio, fin: t.fin, detecciones: mejores(p, etiquetas, POR_VENTANA) });
  }
  return ventanas;
}

async function lista(latitud: number, longitud: number, semana: number, umbral = UMBRAL_LISTA): Promise<string[] | null> {
  if (!geo) return null;
  const semanas = semana >= 1 && semana <= 48 ? [semana] : Array.from({ length: 48 }, (_, i) => i + 1);
  const datos = new Float32Array(semanas.length * 3);
  semanas.forEach((s, i) => datos.set([latitud, longitud, s], i * 3));
  const salida = await geo.run({ [geo.inputNames[0]]: new ort.Tensor('float32', datos, [semanas.length, 3]) });
  const t = salida[geo.outputNames[0]];
  const p = t.data as Float32Array;
  const n = p.length / semanas.length;
  const posibles: string[] = [];
  for (let j = 0; j < n; j += 1) {
    let maximo = 0;
    for (let s = 0; s < semanas.length; s += 1) maximo = Math.max(maximo, p[s * n + j]);
    if (maximo >= umbral) posibles.push(etiquetas[j]);
  }
  t.dispose?.();
  return posibles;
}

// --- El RPC -----------------------------------------------------------------------------------

function avance(id: number, progreso: Progreso): void {
  self.postMessage({ id, avance: progreso } satisfies Respuesta);
}

self.addEventListener('message', (suceso: MessageEvent<Peticion>) => {
  const { id, metodo, args } = suceso.data;
  void (async () => {
    try {
      let valor: unknown;
      if (metodo === 'cargar') valor = await cargar(id, args[0] as Cabecera, args[1] as Record<string, ArrayBuffer>);
      else if (metodo === 'analizar') valor = await analizar(id, args[0] as Float32Array);
      else if (metodo === 'lista') valor = await lista(args[0] as number, args[1] as number, args[2] as number, args[3] as number | undefined);
      else throw new Error(`método desconocido: ${String(metodo)}`);
      self.postMessage({ id, valor } satisfies Respuesta);
    } catch (error) {
      self.postMessage({ id, error: error instanceof Error ? error.message : String(error) } satisfies Respuesta);
    }
  })();
});
