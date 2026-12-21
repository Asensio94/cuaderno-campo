// BirdNET en el teléfono: la cara que ve el resto de la aplicación.
//
// Reúne las piezas: el paquete de pesos en OPFS (`modelos/paquete.ts`), el trabajador que corre
// el modelo (`trabajador.ts`), la lógica pura que convierte ventanas en hipótesis (`logica.ts`) y
// la escritura en el registro (`campo.ts`). El audio se decodifica aquí, en el hilo principal,
// porque `decodeAudioData` no existe dentro de un trabajador: un `OfflineAudioContext` a 48 kHz
// remuestrea de paso a lo que esperan los pesos.
//
// Dos versiones de pesos, dos ejecutores, una sola cara (§15.21, §15.24):
//
//   - V2.4 en TensorFlow.js (`trabajador.ts`), firma `birdnet-tfjs`: los mismos pesos que el
//     trabajador de Python, otro ejecutor.
//   - BirdNET+ V3.0 en ONNX Runtime (`trabajador-onnx.ts`), firma `birdnet-onnx`: el paquete
//     «BirdNET Live» de BirdNET, a 32 kHz, con su geomodelo V3.0.5 de filtro.
//
// Qué ejecutor se usa lo dice la cabecera del paquete instalado (`ejecutor`); con los dos
// dentro, gana el de pesos más nuevos (`paqueteDe`). Ninguna hipótesis se acepta aquí
// (restricción 3).

import etiquetasV24Url from '../../../datos/birdnet/V2.4/etiquetas.tsv?url';
import versionV24Url from '../../../datos/birdnet/V2.4/version.json?url';
import etiquetasV30Url from '../../../datos/birdnet/V3.0/etiquetas.tsv?url';
import versionV30Url from '../../../datos/birdnet/V3.0/version.json?url';

import { anotarAnalisisAcustico } from '../campo.ts';
import type { Medio, Observacion } from '../campo.ts';
import { leer } from '../medios.ts';
import { abrir, paqueteDe } from '../modelos/paquete.ts';
import type { Paquete } from '../modelos/paquete.ts';
import { crearTrabajadorTfjs } from './ejecutor-tfjs.ts';
import { HZ, IDENTIFICADO_POR, IDENTIFICADO_POR_ONNX, analizar, parsearEtiquetas, semanaBirdnet } from './logica.ts';
import type { Analisis, Contexto, Etiqueta, Ventana } from './logica.ts';
import type { Cargado, Peticion, Progreso, Respuesta } from './mensajes.ts';

export { IDENTIFICADO_POR, IDENTIFICADO_POR_ONNX } from './logica.ts';

export class ErrorBirdnet extends Error {}

/** Qué está pasando, para la pantalla: «compilando…», «oyendo: ventana 3 de 7». */
export type Informar = (mensaje: string) => void;

const MODELO = 'birdnet';

export const modeloInstalado = (): Promise<Paquete | null> => paqueteDe(MODELO);

type Ejecutor = 'tfjs' | 'onnx';

const ejecutorDe = (p: Paquete | null | undefined): Ejecutor => (p?.cabecera?.ejecutor === 'onnx' ? 'onnx' : 'tfjs');

/** Quién firma lo que oiga este paquete. */
export const firmaDe = (p: Paquete | null | undefined): string =>
  ejecutorDe(p) === 'onnx' ? IDENTIFICADO_POR_ONNX : IDENTIFICADO_POR;

/** Si este audio ya lo oyó este ejecutor: la hipótesis que lo cita es la marca de «ya oído»,
 * como en el trabajador de Python. Con otra firma —V2.4 frente a V3.0— no cuenta: son otros
 * pesos y se puede volver a oír. */
export function yaOido(o: Observacion, medio: Medio, por: string = IDENTIFICADO_POR): boolean {
  return o.identificaciones.some((i) => i.por === por && i.medioId === medio.id);
}

// --- Las etiquetas y su versión ---------------------------------------------------------------

interface Version {
  pesos: string;
  etiquetas: number;
  versionArbolGbif: string;
}

/** Una tabla por versión de pesos, en `datos/birdnet/<pesos>/`. La de un paquete que no esté
 * aquí no se adivina: se dice. */
const TABLAS: Record<string, { etiquetas: string; version: string }> = {
  'V2.4': { etiquetas: etiquetasV24Url, version: versionV24Url },
  'V3.0': { etiquetas: etiquetasV30Url, version: versionV30Url },
};

const tablas = new Map<string, Promise<{ etiquetas: Map<string, Etiqueta>; version: Version }>>();

function tablaEtiquetas(pesos: string) {
  const urls = TABLAS[pesos];
  if (!urls) {
    throw new ErrorBirdnet(`la aplicación no tiene tabla de etiquetas para los pesos ${pesos}; actualízala`);
  }
  let tabla = tablas.get(pesos);
  if (!tabla) {
    tabla = (async () => {
      const [v, tsv] = await Promise.all([
        fetch(urls.version).then((r) => r.json() as Promise<Version>),
        fetch(urls.etiquetas).then((r) => r.text()),
      ]);
      return { etiquetas: parsearEtiquetas(tsv), version: v };
    })();
    tablas.set(pesos, tabla);
  }
  return tabla;
}

// --- El trabajador --------------------------------------------------------------------------

interface Espera {
  ok: (valor: unknown) => void;
  falla: (error: Error) => void;
  avance?: (p: Progreso) => void;
}

let trabajador: Worker | null = null;
let ejecutorActual: Ejecutor | null = null;
let siguiente = 1;
const esperas = new Map<number, Espera>();
/** El paquete que tiene cargado el trabajador, para no volver a mandarle 80 MB. */
let cargado: { nombre: string; que: Cargado } | null = null;

function crear(ejecutor: Ejecutor): Worker {
  if (ejecutor === 'onnx') {
    // La URL escrita entera: Vite solo empaqueta un trabajador si ve `new URL('…')` literal.
    return new Worker(new URL('./trabajador-onnx.ts', import.meta.url), { type: 'module', name: 'birdnet-onnx' });
  }
  // V2.4 (CC BY-NC-SA): en la edición comercial este módulo es otro y lanza (ejecutor-tfjs.ts).
  return crearTrabajadorTfjs();
}

function conectar(ejecutor: Ejecutor = ejecutorActual ?? 'tfjs'): Worker {
  if (trabajador && ejecutorActual === ejecutor) return trabajador;
  // Otro ejecutor: el trabajador anterior se tira entero, con su modelo en memoria.
  trabajador?.terminate();
  cargado = null;
  ejecutorActual = ejecutor;
  const w = crear(ejecutor);
  w.addEventListener('message', (suceso: MessageEvent<Respuesta>) => {
    const r = suceso.data;
    const e = esperas.get(r.id);
    if (!e) return;
    if (r.avance !== undefined) {
      e.avance?.(r.avance);
      return;
    }
    esperas.delete(r.id);
    if (r.error !== undefined) e.falla(new ErrorBirdnet(r.error));
    else e.ok(r.valor);
  });
  w.addEventListener('error', (suceso) => {
    // Un trabajador roto no se reutiliza: se tira y el siguiente intento arranca otro.
    const error = new ErrorBirdnet(`el trabajador de BirdNET falló: ${suceso.message || 'sin detalle'}`);
    for (const e of esperas.values()) e.falla(error);
    esperas.clear();
    w.terminate();
    trabajador = null;
    cargado = null;
  });
  trabajador = w;
  return w;
}

function llamar<T>(
  metodo: Peticion['metodo'],
  args: unknown[],
  transferir: Transferable[] = [],
  avance?: (p: Progreso) => void,
): Promise<T> {
  const w = conectar();
  const id = siguiente++;
  return new Promise<T>((ok, falla) => {
    esperas.set(id, { ok: ok as (v: unknown) => void, falla, avance });
    w.postMessage({ id, metodo, args } satisfies Peticion, transferir);
  });
}

async function asegurarCargado(paquete: Paquete, informar: Informar): Promise<Cargado> {
  conectar(ejecutorDe(paquete));
  if (cargado && cargado.nombre === paquete.nombre && trabajador) return cargado.que;
  informar('leyendo el modelo');
  const abierto = await abrir(paquete.nombre);
  const partes: Record<string, ArrayBuffer> = {};
  for (const p of abierto.cabecera.partes) partes[p.nombre] = await abierto.parte(p.nombre);
  const que = await llamar<Cargado>('cargar', [abierto.cabecera, partes], Object.values(partes), (p) => {
    if (typeof p === 'string') informar(p);
  });
  cargado = { nombre: paquete.nombre, que };
  return que;
}

// --- El audio -------------------------------------------------------------------------------

/** PCM mono a la frecuencia de los pesos (48 kHz V2.4, 32 kHz V3.0), venga el fichero como
 * venga: el contexto remuestrea al decodificar. */
async function decodificar(fichero: Blob, hz: number = HZ): Promise<Float32Array> {
  const contexto = new OfflineAudioContext({ numberOfChannels: 1, length: 1, sampleRate: hz });
  let buffer: AudioBuffer;
  try {
    buffer = await contexto.decodeAudioData(await fichero.arrayBuffer());
  } catch (error) {
    throw new ErrorBirdnet(`el audio no se decodifica: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (buffer.numberOfChannels === 1) return buffer.getChannelData(0);
  const mono = new Float32Array(buffer.length);
  for (let c = 0; c < buffer.numberOfChannels; c += 1) {
    const canal = buffer.getChannelData(c);
    for (let i = 0; i < mono.length; i += 1) mono[i] += canal[i] / buffer.numberOfChannels;
  }
  return mono;
}

// --- Analizar e identificar -----------------------------------------------------------------

export interface Resultado {
  readonly analisis: Analisis;
  readonly ventanas: number;
  readonly backend: string;
  /** La versión de los pesos sin la V (`2.4`), como la escribe el trabajador de Python. */
  readonly version: string;
  readonly versionArbol: string;
  /** La firma de las hipótesis: `birdnet-tfjs` o `birdnet-onnx`. */
  readonly por: string;
}

/**
 * Pasa un audio por el modelo con el contexto dado y devuelve lo que se escribiría, sin
 * escribirlo. Es lo que usa `identificar` y lo que sirve para comprobar, con el `sample.wav` de
 * BirdNET, que el teléfono dice lo mismo que el ordenador.
 */
export async function analizarAudio(
  fichero: Blob,
  contexto: Contexto | null,
  informar: Informar = () => {},
): Promise<Resultado> {
  const paquete = await modeloInstalado();
  if (!paquete?.cabecera) throw new ErrorBirdnet('no hay ningún modelo de BirdNET en este aparato');
  const { etiquetas, version } = await tablaEtiquetas(paquete.cabecera.pesos);
  if (paquete.cabecera.pesos !== version.pesos || paquete.cabecera.etiquetas !== version.etiquetas) {
    throw new ErrorBirdnet(
      `el paquete trae los pesos ${paquete.cabecera.pesos} con ${paquete.cabecera.etiquetas} etiquetas y la tabla de la aplicación es de ${version.pesos} con ${version.etiquetas}`,
    );
  }
  const que = await asegurarCargado(paquete, informar);

  informar('leyendo el audio');
  const pcm = await decodificar(fichero, paquete.cabecera.audio?.hz ?? HZ);
  const ventanas = await llamar<Ventana[]>('analizar', [pcm], [pcm.buffer], (p) => {
    if (typeof p === 'object') informar(`oyendo: ventana ${p.hecho + 1} de ${p.total}`);
  });

  let lista: ReadonlySet<string> | null = null;
  if (contexto && que.conMetadatos) {
    const posibles = await llamar<string[] | null>('lista', [contexto.latitud, contexto.longitud, contexto.semana]);
    if (posibles) lista = new Set(posibles);
  }
  const sinV = version.pesos.replace(/^V/, '');
  return {
    analisis: analizar(ventanas, etiquetas, { lista, contexto, version: sinV }),
    ventanas: ventanas.length,
    backend: que.backend,
    version: sinV,
    versionArbol: version.versionArbolGbif,
    por: firmaDe(paquete),
  };
}

/** La lista del filtro geográfico y fenológico para un contexto, tal como la da el modelo de
 * metadatos del paquete; `null` si el paquete no lo trae. Sirve para comprobar que el teléfono y
 * el ordenador filtran igual. */
export async function listaDe(
  contexto: Contexto,
  umbral?: number,
  informar: Informar = () => {},
): Promise<string[] | null> {
  const paquete = await modeloInstalado();
  if (!paquete?.cabecera) throw new ErrorBirdnet('no hay ningún modelo de BirdNET en este aparato');
  const que = await asegurarCargado(paquete, informar);
  if (!que.conMetadatos) return null;
  return llamar<string[] | null>('lista', [contexto.latitud, contexto.longitud, contexto.semana, umbral]);
}

/** El contexto del filtro: coordenadas de la ocurrencia y semana del audio (o de la captura). */
export function contextoDe(o: Observacion, medio: Medio): Contexto | null {
  // Sin posición no hay filtro por lugar: el modelo oye igual y propone sin acotar.
  if (o.latitud === undefined || o.longitud === undefined) return null;
  if (!Number.isFinite(o.latitud) || !Number.isFinite(o.longitud)) return null;
  return { latitud: o.latitud, longitud: o.longitud, semana: semanaBirdnet(medio.creado ?? o.capturadoEn) };
}

/** Oye un audio de la observación y escribe lo que salga. Devuelve el resultado y cuánto se
 * escribió. */
export async function identificar(
  o: Observacion,
  medio: Medio,
  salidaId: string,
  informar: Informar = () => {},
): Promise<Resultado & { escrito: { hipotesis: number; resueltas: number; senales: number } }> {
  const fichero = await leer(medio.hash);
  if (!fichero) throw new ErrorBirdnet('el audio no está en este aparato');
  const r = await analizarAudio(fichero, contextoDe(o, medio), informar);
  informar('apuntando');
  const escrito = await anotarAnalisisAcustico({
    ocurrenciaId: o.id,
    medioId: medio.id,
    salidaId,
    identificadoPor: r.por,
    version: r.version,
    versionArbol: r.versionArbol,
    hipotesis: r.analisis.hipotesis,
    senales: r.analisis.senales,
  });
  return { ...r, escrito };
}

// En desarrollo, a mano desde la consola: `await birdnet.analizarAudio(blob, null)`.
if (import.meta.env.DEV) Object.assign(globalThis, { birdnet: { analizarAudio, listaDe, modeloInstalado } });
