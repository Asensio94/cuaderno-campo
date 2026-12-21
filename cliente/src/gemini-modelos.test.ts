// Pruebas de paquetes `.modelo`, BirdNET+ V3.0, descarga reanudable y separación de licencias (Tarea D).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { beforeEach, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

// --- Hooks de carga en Node para ?url y simulación de VITE_EDICION=comercial ---------------

const CON_ENV_VITE = new Set([
  '/cliente/src/edicion.ts',
  '/cliente/src/birdnet/index.ts',
  '/cliente/src/imagen/index.ts',
]);
const GRAFICA_COMERCIAL = new Set([
  '/cliente/src/edicion.ts',
  '/cliente/src/modelos/paquete.ts',
  '/cliente/src/birdnet/index.ts',
  '/cliente/src/imagen/index.ts',
]);

function rutaSinQuery(url: string): string {
  const sinQuery = url.split('?')[0];
  try {
    return fileURLToPath(sinQuery).replace(/\\/g, '/');
  } catch {
    return sinQuery;
  }
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.endsWith('?url')) {
      const base = nextResolve(specifier.slice(0, -'?url'.length), context);
      return { shortCircuit: true, url: `${base.url}?url` };
    }
    if (context.parentURL?.includes('edicion=comercial')) {
      // Mismo alias que cliente/vite.config.ts en construcción comercial.
      if (specifier === './ejecutor-tfjs.ts') {
        const ausente = nextResolve('./ejecutor-ausente.ts', context);
        return { shortCircuit: true, url: ausente.url };
      }
      if (specifier.startsWith('./') || specifier.startsWith('../')) {
        const resuelto = nextResolve(specifier, context);
        const ruta = rutaSinQuery(resuelto.url);
        if ([...GRAFICA_COMERCIAL].some((s) => ruta.endsWith(s))) {
          return { shortCircuit: true, url: `${resuelto.url.split('?')[0]}?edicion=comercial` };
        }
        return resuelto;
      }
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.endsWith('?url')) {
      const real = url.slice(0, -'?url'.length);
      return { shortCircuit: true, format: 'module', source: `export default ${JSON.stringify(real)};` };
    }
    const ruta = rutaSinQuery(url);
    if ([...CON_ENV_VITE].some((s) => ruta.endsWith(s))) {
      const res = nextLoad(url, context);
      const esComercial = url.includes('edicion=comercial');
      const envLit = JSON.stringify({
        VITE_EDICION: esComercial ? 'comercial' : 'personal',
        DEV: false,
      });
      const texto = Buffer.from(res.source as Uint8Array)
        .toString('utf8')
        .replaceAll('import.meta.env', envLit);
      return { ...res, source: texto };
    }
    return nextLoad(url, context);
  },
});

// --- Simulación en memoria de OPFS, localStorage, Worker y audio ------------------------------

class OpfsError extends Error {
  constructor(name: string, message: string) {
    super(message);
    this.name = name;
  }
}

class MemoriaFileHandle {
  readonly kind = 'file' as const;
  readonly name: string;
  #dir: MemoriaDirectoryHandle;
  #bytes: Uint8Array;
  #conMove: boolean;

  constructor(dir: MemoriaDirectoryHandle, name: string, bytes: Uint8Array, conMove = true) {
    this.#dir = dir;
    this.name = name;
    this.#bytes = bytes;
    this.#conMove = conMove;
  }

  async getFile(): Promise<File> {
    return new File([new Uint8Array(this.#bytes)], this.name, { type: 'application/octet-stream' });
  }

  async createWritable(opciones?: { keepExistingData?: boolean }) {
    let buffer = opciones?.keepExistingData ? new Uint8Array(this.#bytes) : new Uint8Array(0);
    let cursor = 0;
    let cerrado = false;
    const asegurar = (tam: number) => {
      if (tam <= buffer.byteLength) return;
      const nuevo = new Uint8Array(tam);
      nuevo.set(buffer);
      buffer = nuevo;
    };
    const aBytes = (dato: ArrayBuffer | ArrayBufferView | string): Uint8Array => {
      if (typeof dato === 'string') return new TextEncoder().encode(dato);
      if (ArrayBuffer.isView(dato)) return new Uint8Array(dato.buffer, dato.byteOffset, dato.byteLength);
      return new Uint8Array(dato);
    };
    return {
      write: async (dato: ArrayBuffer | ArrayBufferView | string) => {
        if (cerrado) throw new Error('flujo cerrado');
        const trozo = aBytes(dato);
        asegurar(cursor + trozo.byteLength);
        buffer.set(trozo, cursor);
        cursor += trozo.byteLength;
      },
      seek: async (pos: number) => {
        if (cerrado) throw new Error('flujo cerrado');
        cursor = pos;
      },
      close: async () => {
        if (cerrado) return;
        cerrado = true;
        this.#bytes = buffer;
      },
      abort: async () => {
        cerrado = true;
      },
    };
  }

  async move(nuevoNombre: string): Promise<void> {
    if (!this.#conMove) throw new Error('move no disponible');
    this.#dir._renombrar(this.name, nuevoNombre, this.#bytes);
  }
}

class MemoriaDirectoryHandle {
  readonly kind = 'directory' as const;
  readonly name: string;
  #dirs = new Map<string, MemoriaDirectoryHandle>();
  #files = new Map<string, MemoriaFileHandle>();
  #conMove: boolean;

  constructor(name: string, conMove = true) {
    this.name = name;
    this.#conMove = conMove;
  }

  async getDirectoryHandle(nombre: string, opts?: { create?: boolean }): Promise<MemoriaDirectoryHandle> {
    let sub = this.#dirs.get(nombre);
    if (!sub) {
      if (!opts?.create) throw new OpfsError('NotFoundError', `no existe directorio ${nombre}`);
      sub = new MemoriaDirectoryHandle(nombre, this.#conMove);
      this.#dirs.set(nombre, sub);
    }
    return sub;
  }

  async getFileHandle(nombre: string, opts?: { create?: boolean }): Promise<MemoriaFileHandle> {
    let f = this.#files.get(nombre);
    if (!f) {
      if (!opts?.create) throw new OpfsError('NotFoundError', `no existe fichero ${nombre}`);
      f = new MemoriaFileHandle(this, nombre, new Uint8Array(0), this.#conMove);
      this.#files.set(nombre, f);
    }
    return f;
  }

  async removeEntry(nombre: string): Promise<void> {
    if (this.#files.delete(nombre)) return;
    if (this.#dirs.delete(nombre)) return;
    throw new OpfsError('NotFoundError', `no existe entrada ${nombre}`);
  }

  async *values(): AsyncIterableIterator<MemoriaDirectoryHandle | MemoriaFileHandle> {
    for (const d of this.#dirs.values()) yield d;
    for (const f of this.#files.values()) yield f;
  }

  _renombrar(viejo: string, nuevo: string, bytes: Uint8Array): void {
    this.#files.delete(viejo);
    this.#files.set(nuevo, new MemoriaFileHandle(this, nuevo, bytes, this.#conMove));
  }

  async _escribirRaw(nombre: string, bytes: Uint8Array): Promise<void> {
    this.#files.set(nombre, new MemoriaFileHandle(this, nombre, new Uint8Array(bytes), this.#conMove));
  }

  async _nombres(): Promise<string[]> {
    return [...this.#files.keys()].sort();
  }
}

let raizOpfs: MemoriaDirectoryHandle;
let cuotaSimulada = 2 * 1024 * 1024 * 1024;
let usoSimulado = 0;

function instalarEntorno(conMove = true) {
  raizOpfs = new MemoriaDirectoryHandle('root', conMove);
  cuotaSimulada = 2 * 1024 * 1024 * 1024;
  usoSimulado = 0;

  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      userAgent: 'node',
      storage: {
        getDirectory: async () => raizOpfs,
        estimate: async () => ({ usage: usoSimulado, quota: cuotaSimulada }),
      },
    },
  });

  const ls = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => ls.get(k) ?? null,
      setItem: (k: string, v: string) => {
        ls.set(k, String(v));
      },
      removeItem: (k: string) => {
        ls.delete(k);
      },
      clear: () => ls.clear(),
    },
  });

  if (typeof (globalThis as Record<string, unknown>).Worker === 'undefined') {
    (globalThis as Record<string, unknown>).Worker = class DummyWorker {
      addEventListener() {}
      postMessage() {}
      terminate() {}
    };
  }
}

// --- Constructor de paquetes `.modelo` sintéticos ---------------------------------------------

interface ParteSintetica {
  nombre: string;
  contenido: string | Uint8Array;
}

function construirPaqueteModelo(
  cabeceraParcial: Record<string, unknown>,
  partes: ParteSintetica[],
  opciones?: { magia?: string; truncarCabeceraBytes?: number; cuerpoExtra?: number; truncarCuerpoBytes?: number },
): Uint8Array {
  const enc = new TextEncoder();
  const trozos: Uint8Array[] = [];
  const indice: { nombre: string; desplazamiento: number; bytes: number }[] = [];
  let desplazamiento = 0;
  for (const p of partes) {
    const bytes = typeof p.contenido === 'string' ? enc.encode(p.contenido) : p.contenido;
    indice.push({ nombre: p.nombre, desplazamiento, bytes: bytes.byteLength });
    trozos.push(bytes);
    desplazamiento += bytes.byteLength;
  }

  const cabecera = {
    formato: 1,
    modelo: 'birdnet',
    pesos: 'V2.4',
    etiquetas: 6522,
    conMetadatos: false,
    licencia: 'CC BY-NC-SA 4.0',
    atribucion: 'BirdNET sintético',
    ...cabeceraParcial,
    partes: cabeceraParcial.partes ?? indice,
  };

  const magia = enc.encode(opciones?.magia ?? 'CDCMODEL');
  const jsonBytes = enc.encode(JSON.stringify(cabecera));
  const lenCabecera = jsonBytes.byteLength + (opciones?.truncarCabeceraBytes ?? 0);
  const cuerpoTotal = Math.max(0, desplazamiento + (opciones?.cuerpoExtra ?? 0) - (opciones?.truncarCuerpoBytes ?? 0));

  const out = new Uint8Array(magia.byteLength + 4 + jsonBytes.byteLength + cuerpoTotal);
  out.set(magia, 0);
  new DataView(out.buffer).setUint32(magia.byteLength, lenCabecera, true);
  out.set(jsonBytes, magia.byteLength + 4);

  let pos = magia.byteLength + 4 + jsonBytes.byteLength;
  const limiteCuerpo = pos + cuerpoTotal;
  for (const t of trozos) {
    if (pos >= limiteCuerpo) break;
    const copiar = t.subarray(0, Math.min(t.byteLength, limiteCuerpo - pos));
    out.set(copiar, pos);
    pos += copiar.byteLength;
  }
  return out;
}

function comoFile(bytes: Uint8Array, nombre: string): File {
  return new File([bytes], nombre, { type: 'application/octet-stream' });
}

// --- Carga de módulos bajo prueba -------------------------------------------------------------

instalarEntorno(true);

const edicionPersonal = await import('./edicion.ts');
const paquetePersonal = await import('./modelos/paquete.ts');
const birdnetPersonal = await import('./birdnet/index.ts');
const logicaBirdnet = await import('./birdnet/logica.ts');

const edicionComercial = await import('./edicion.ts?edicion=comercial');
const paqueteComercial = await import('./modelos/paquete.ts?edicion=comercial');
const birdnetComercial = await import('./birdnet/index.ts?edicion=comercial');
const imagenComercial = await import('./imagen/index.ts?edicion=comercial');

// --- Batería de pruebas -----------------------------------------------------------------------

describe('Gemini · Modelos locales y BirdNET+ (Tarea D)', () => {
  beforeEach(() => {
    instalarEntorno(true);
  });

  describe('1. Lectura y validación de cabecera (.modelo)', () => {
    test('importa un paquete sintético válido, lo lista en catalogo y lee sus partes por rango', async () => {
      const bytes = construirPaqueteModelo(
        { modelo: 'birdnet', pesos: 'V3.0', licencia: 'Apache-2.0', ejecutor: 'onnx', etiquetas: 2 },
        [
          { nombre: 'labels.json', contenido: '["Turdus merula","Erithacus rubecula"]' },
          { nombre: 'modelo.onnx', contenido: new Uint8Array([1, 2, 3, 4, 5]) },
        ],
      );
      const res = await paquetePersonal.importar(comoFile(bytes, 'BirdNET+ V3.0 (Prueba).modelo'));
      assert.equal(res.nombre, 'birdnet-v3-0-prueba.modelo');
      assert.equal(res.parcial, false);
      assert.equal(res.cabecera?.pesos, 'V3.0');

      const cat = await paquetePersonal.catalogo();
      assert.equal(cat.length, 1);
      assert.equal(cat[0].nombre, 'birdnet-v3-0-prueba.modelo');
      assert.equal(cat[0].cabecera?.licencia, 'Apache-2.0');

      const abierto = await paquetePersonal.abrir(res.nombre);
      assert.equal(await abierto.texto('labels.json'), '["Turdus merula","Erithacus rubecula"]');
      assert.deepEqual(new Uint8Array(await abierto.parte('modelo.onnx')), new Uint8Array([1, 2, 3, 4, 5]));
      await assert.rejects(() => abierto.parte('no-existe'), /no tiene la parte no-existe/);
    });

    test('rechaza formato desconocido, magia inválida, truncado, tamaño real distinto y sin partes', async () => {
      const parte = [{ nombre: 'labels.json', contenido: '[]' }];

      // Formato desconocido
      const fmt2 = construirPaqueteModelo({ formato: 2 }, parte);
      await assert.rejects(() => paquetePersonal.importar(comoFile(fmt2, 'fmt2.modelo')), /formato 2/);

      // Magia inválida
      const malaMagia = construirPaqueteModelo({}, parte, { magia: 'OTRAMAGI' });
      await assert.rejects(() => paquetePersonal.importar(comoFile(malaMagia, 'magia.modelo')), /no es un paquete/);

      // Fichero demasiado corto (< 12 bytes)
      await assert.rejects(
        () => paquetePersonal.importar(comoFile(new Uint8Array([1, 2, 3]), 'corto.modelo')),
        /demasiado corto/,
      );

      // Cabecera truncada (longitud declarada mayor que el fichero)
      const truncada = construirPaqueteModelo({}, parte, { truncarCabeceraBytes: 500 });
      await assert.rejects(() => paquetePersonal.importar(comoFile(truncada, 'trunc.modelo')), /truncada/);

      // Cabecera no JSON
      const enc = new TextEncoder();
      const noJson = new Uint8Array(12 + 4);
      noJson.set(enc.encode('CDCMODEL'), 0);
      new DataView(noJson.buffer).setUint32(8, 4, true);
      noJson.set(enc.encode('{mal'), 12);
      await assert.rejects(() => paquetePersonal.importar(comoFile(noJson, 'nojson.modelo')), /no es JSON/);

      // Tamaño real distinto a cabecera (falta cola y sobran bytes)
      const faltaCola = construirPaqueteModelo({}, parte, { truncarCuerpoBytes: 1 });
      await assert.rejects(() => paquetePersonal.importar(comoFile(faltaCola, 'cola.modelo')), /incompleto o alterado/);
      const sobraCola = construirPaqueteModelo({}, parte, { cuerpoExtra: 3 });
      await assert.rejects(() => paquetePersonal.importar(comoFile(sobraCola, 'extra.modelo')), /incompleto o alterado/);

      // Sin partes
      const sinPartes = construirPaqueteModelo({ partes: [] }, []);
      await assert.rejects(() => paquetePersonal.importar(comoFile(sinPartes, 'vacio.modelo')), /no trae partes/);
    });

    test('comprobarHueco impide importar si no queda holgura mínima de 200 MiB', async () => {
      cuotaSimulada = 100 * 1024 * 1024;
      const bytes = construirPaqueteModelo({}, [{ nombre: 'labels.json', contenido: '[]' }]);
      await assert.rejects(() => paquetePersonal.importar(comoFile(bytes, 'grande.modelo')), /no cabe/);
      assert.equal((await paquetePersonal.catalogo()).length, 0);
    });
  });

  describe('2. Coexistencia y selección de versiones', () => {
    test('con V2.4 y V3.0 en el mismo directorio OPFS, paqueteDe("birdnet") elige V3.0', async () => {
      const v24 = construirPaqueteModelo(
        { pesos: 'V2.4', licencia: 'CC BY-NC-SA 4.0', ejecutor: 'tfjs' },
        [{ nombre: 'labels.json', contenido: '[]' }],
      );
      const v30 = construirPaqueteModelo(
        { pesos: 'V3.0', licencia: 'Apache-2.0', ejecutor: 'onnx' },
        [{ nombre: 'labels.json', contenido: '[]' }],
      );
      await paquetePersonal.importar(comoFile(v24, 'birdnet-2.4.modelo'));
      await paquetePersonal.importar(comoFile(v30, 'birdnet-3.0.modelo'));

      const elegido = await paquetePersonal.paqueteDe('birdnet');
      assert.equal(elegido?.cabecera?.pesos, 'V3.0');
    });

    test(
      'HALLAZGO G-D-01: paqueteDe("birdnet") debe elegir V10.0 frente a V3.0 (falla por ordenación lexicográfica)',
    {},
      async () => {
        const v30 = construirPaqueteModelo(
          { pesos: 'V3.0', licencia: 'Apache-2.0', ejecutor: 'onnx' },
          [{ nombre: 'labels.json', contenido: '[]' }],
        );
        const v10 = construirPaqueteModelo(
          { pesos: 'V10.0', licencia: 'Apache-2.0', ejecutor: 'onnx' },
          [{ nombre: 'labels.json', contenido: '[]' }],
        );
        await paquetePersonal.importar(comoFile(v30, 'birdnet-3.0.modelo'));
        await paquetePersonal.importar(comoFile(v10, 'birdnet-10.0.modelo'));

        const elegido = await paquetePersonal.paqueteDe('birdnet');
        assert.equal(elegido?.cabecera?.pesos, 'V10.0');
      },
    );
  });

  describe('3. Compatibilidad de cachés, etiquetas reales en disco y ejecutores BirdNET', () => {
    test('datos/birdnet/V2.4/etiquetas.tsv y V3.0/etiquetas.tsv cuadran con sus version.json', () => {
      const raizDatos = new URL('../../datos/birdnet/', import.meta.url);
      for (const ver of ['V2.4', 'V3.0'] as const) {
        const version = JSON.parse(readFileSync(new URL(`${ver}/version.json`, raizDatos), 'utf8')) as {
          pesos: string;
          etiquetas: number;
          versionArbolGbif: string;
        };
        const tsv = readFileSync(new URL(`${ver}/etiquetas.tsv`, raizDatos), 'utf8');
        const tabla = logicaBirdnet.parsearEtiquetas(tsv);
        assert.equal(version.pesos, ver);
        assert.equal(tabla.size, version.etiquetas, `desajuste en ${ver}`);
        assert.ok(tabla.get('Erithacus rubecula_European Robin')?.gbifKey === 2492462);
      }
    });

    test('analizarAudio despacha V2.4 (48 kHz, tfjs) vs V3.0 (32 kHz, onnx), rechaza tabla desconocida y desajuste de etiquetas', async () => {
      const frecuencias: number[] = [];
      const workersCreados: { url: string; name?: string }[] = [];

      class MockOfflineAudioContext {
        #sr: number;
        constructor(opts: { sampleRate: number }) {
          this.#sr = opts.sampleRate;
          frecuencias.push(opts.sampleRate);
        }
        async decodeAudioData() {
          const len = this.#sr * 3;
          return {
            numberOfChannels: 1,
            length: len,
            getChannelData: () => new Float32Array(len),
          };
        }
      }

      class MockWorker {
        #listeners = new Map<string, ((e: unknown) => void)[]>();
        constructor(url: URL, opts?: { name?: string }) {
          workersCreados.push({ url: url.href, name: opts?.name });
        }
        addEventListener(tipo: string, fn: (e: unknown) => void) {
          const arr = this.#listeners.get(tipo) ?? [];
          arr.push(fn);
          this.#listeners.set(tipo, arr);
        }
        postMessage(msg: { id: number; metodo: string; args: unknown[] }) {
          queueMicrotask(() => {
            let valor: unknown;
            if (msg.metodo === 'cargar') {
              const cab = msg.args[0] as { etiquetas: number; conMetadatos: boolean; ejecutor?: string };
              valor = {
                backend: cab.ejecutor === 'onnx' ? 'wasm' : 'webgl',
                etiquetas: cab.etiquetas,
                conMetadatos: cab.conMetadatos,
              };
            } else if (msg.metodo === 'analizar') {
              valor = [
                {
                  inicio: 0,
                  fin: 3,
                  detecciones: [{ etiqueta: 'Erithacus rubecula_European Robin', confianza: 0.88 }],
                },
              ];
            } else if (msg.metodo === 'lista') {
              valor = ['Erithacus rubecula_European Robin'];
            }
            for (const fn of this.#listeners.get('message') ?? []) fn({ data: { id: msg.id, valor } });
          });
        }
        terminate() {}
      }

      const fetchPrevio = globalThis.fetch;
      const workerPrevio = (globalThis as Record<string, unknown>).Worker;
      const audioPrevio = (globalThis as Record<string, unknown>).OfflineAudioContext;

      (globalThis as Record<string, unknown>).Worker = MockWorker;
      (globalThis as Record<string, unknown>).OfflineAudioContext = MockOfflineAudioContext;
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u.startsWith('file://')) {
          const contenido = readFileSync(fileURLToPath(u), 'utf8');
          return new Response(contenido, { status: 200 });
        }
        throw new Error(`fetch inesperado: ${u}`);
      }) as typeof fetch;

      try {
        // 1) Tabla desconocida
        const v99 = construirPaqueteModelo(
          { pesos: 'V9.9', licencia: 'Apache-2.0', ejecutor: 'onnx', etiquetas: 1 },
          [{ nombre: 'labels.json', contenido: '["x"]' }],
        );
        const p99 = await paquetePersonal.importar(comoFile(v99, 'birdnet-9.9.modelo'));
        await assert.rejects(
          () => birdnetPersonal.analizarAudio(new Blob([new Uint8Array(8)]), null),
          /no tiene tabla de etiquetas para los pesos V9\.9/,
        );

        // 2) Desajuste de conteo de etiquetas con V3.0 (10064 esperadas vs 10 declaradas)
        await paquetePersonal.borrar(p99.nombre);
        const v30Malo = construirPaqueteModelo(
          { pesos: 'V3.0', licencia: 'Apache-2.0', ejecutor: 'onnx', etiquetas: 10 },
          [{ nombre: 'labels.json', contenido: '[]' }],
        );
        const p30Malo = await paquetePersonal.importar(comoFile(v30Malo, 'birdnet-3.0-malo.modelo'));
        await assert.rejects(
          () => birdnetPersonal.analizarAudio(new Blob([new Uint8Array(8)]), null),
          /10 etiquetas y la tabla de la aplicación es de V3\.0 con 10064/,
        );

        // 3) V2.4 válido -> 48 kHz + birdnet-tfjs
        await paquetePersonal.borrar(p30Malo.nombre);
        const v24 = construirPaqueteModelo(
          { pesos: 'V2.4', licencia: 'CC BY-NC-SA 4.0', etiquetas: 6522, conMetadatos: true },
          [
            { nombre: 'model.json', contenido: '{}' },
            { nombre: 'labels.json', contenido: '[]' },
          ],
        );
        await paquetePersonal.importar(comoFile(v24, 'birdnet-2.4.modelo'));
        const r24 = await birdnetPersonal.analizarAudio(new Blob([new Uint8Array(8)]), {
          latitud: 43.1,
          longitud: -3.9,
          semana: 12,
        });
        assert.equal(r24.por, 'birdnet-tfjs');
        assert.equal(r24.version, '2.4');
        assert.equal(frecuencias.at(-1), 48000);
        assert.equal(workersCreados.at(-1)?.name, 'birdnet');

        // 4) Coexiste V3.0 -> gana V3.0, 32 kHz + birdnet-onnx
        const v30 = construirPaqueteModelo(
          {
            pesos: 'V3.0',
            licencia: 'Apache-2.0',
            ejecutor: 'onnx',
            etiquetas: 10064,
            conMetadatos: true,
            audio: { hz: 32000, segundosVentana: 3 },
          },
          [
            { nombre: 'modelo.onnx', contenido: new Uint8Array([9, 8]) },
            { nombre: 'labels.json', contenido: '[]' },
          ],
        );
        await paquetePersonal.importar(comoFile(v30, 'birdnet-3.0.modelo'));
        const r30 = await birdnetPersonal.analizarAudio(new Blob([new Uint8Array(8)]), {
          latitud: 43.1,
          longitud: -3.9,
          semana: 12,
        });
        assert.equal(r30.por, 'birdnet-onnx');
        assert.equal(r30.version, '3.0');
        assert.equal(frecuencias.at(-1), 32000);
        assert.equal(workersCreados.at(-1)?.name, 'birdnet-onnx');

        // yaOido distingue V2.4 (birdnet-tfjs) frente a V3.0 (birdnet-onnx)
        const medio = { id: 'm1', tipo: 'Audio' as const, hash: 'h1', bytes: 8, formato: 'audio/wav' };
        const obs = {
          id: 'o1',
          identificaciones: [{ medioId: 'm1', por: birdnetPersonal.IDENTIFICADO_POR }],
        } as Parameters<typeof birdnetPersonal.yaOido>[0];
        assert.equal(birdnetPersonal.yaOido(obs, medio, birdnetPersonal.IDENTIFICADO_POR), true);
        assert.equal(birdnetPersonal.yaOido(obs, medio, birdnetPersonal.IDENTIFICADO_POR_ONNX), false);
      } finally {
        globalThis.fetch = fetchPrevio;
        (globalThis as Record<string, unknown>).Worker = workerPrevio;
        (globalThis as Record<string, unknown>).OfflineAudioContext = audioPrevio;
      }
    });
  });

  describe('4. Descarga interrumpida (.parcial) y reanudación por Range', () => {
    test('corte de stream deja .parcial visible en catalogo() y reanudables(), y el segundo intento reanuda con Range', async () => {
      const paquete = construirPaqueteModelo(
        { pesos: 'V3.0', licencia: 'Apache-2.0', ejecutor: 'onnx', etiquetas: 1 },
        [{ nombre: 'modelo.onnx', contenido: new Uint8Array([10, 20, 30, 40, 50, 60, 70, 80]) }],
      );
      const corte = Math.floor(paquete.byteLength / 2);
      const rangosPedidos: (string | null)[] = [];
      let intento = 0;

      const fetchPrevio = globalThis.fetch;
      globalThis.fetch = (async (_url: RequestInfo | URL, init?: RequestInit) => {
        if (init?.method === 'HEAD') {
          return new Response(null, {
            status: 200,
            headers: {
              'content-length': String(paquete.byteLength),
              etag: '"v3-etag-1"',
              'accept-ranges': 'bytes',
            },
          });
        }
        intento += 1;
        const headers = new Headers(init?.headers);
        rangosPedidos.push(headers.get('Range'));

        if (intento === 1) {
          let fase = 0;
          const stream = new ReadableStream<Uint8Array>({
            pull(controller) {
              if (fase === 0) {
                fase = 1;
                controller.enqueue(paquete.subarray(0, corte));
              } else {
                controller.error(new Error('red cortada'));
              }
            },
          });
          return new Response(stream, { status: 200 });
        }

        const desde = Number(headers.get('Range')?.match(/^bytes=(\d+)-$/)?.[1] ?? 0);
        const resto = paquete.subarray(desde);
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(resto);
            controller.close();
          },
        });
        return new Response(stream, { status: desde > 0 ? 206 : 200 });
      }) as typeof fetch;

      try {
        await assert.rejects(
          () => paquetePersonal.descargar('https://ejemplo.local/modelos/birdnet-3.0.modelo'),
          /se puede reanudar/,
        );

        const catParcial = await paquetePersonal.catalogo();
        assert.equal(catParcial.length, 1);
        assert.deepEqual(catParcial[0], {
          nombre: 'birdnet-3-0.modelo',
          bytes: corte,
          cabecera: null,
          parcial: true,
        });

        const rean = await paquetePersonal.reanudables();
        assert.deepEqual(rean, [
          { nombre: 'birdnet-3-0.modelo', escritos: corte, total: paquete.byteLength },
        ]);

        const dirModelos = await raizOpfs.getDirectoryHandle('modelos');
        const notaSize = (await (await dirModelos.getFileHandle('birdnet-3-0.modelo.json')).getFile()).size;
        const espParcial = await paquetePersonal.espacio();
        assert.equal(espParcial.modelos, corte + notaSize);

        // Reanudación con el mismo ETag
        const completado = await paquetePersonal.descargar('https://ejemplo.local/modelos/birdnet-3.0.modelo');
        assert.equal(completado.parcial, false);
        assert.equal(completado.bytes, paquete.byteLength);
        assert.equal(completado.cabecera?.pesos, 'V3.0');
        assert.deepEqual(rangosPedidos, [null, `bytes=${corte}-`]);
        assert.equal((await paquetePersonal.espacio()).modelos, paquete.byteLength);

        assert.equal((await paquetePersonal.reanudables()).length, 0);
        const catFinal = await paquetePersonal.catalogo();
        assert.equal(catFinal.length, 1);
        assert.equal(catFinal[0].parcial, false);

        const abierto = await paquetePersonal.abrir('birdnet-3-0.modelo');
        assert.deepEqual(
          new Uint8Array(await abierto.parte('modelo.onnx')),
          new Uint8Array([10, 20, 30, 40, 50, 60, 70, 80]),
        );

        await paquetePersonal.borrar('birdnet-3-0.modelo');
        assert.equal((await paquetePersonal.catalogo()).length, 0);
      } finally {
        globalThis.fetch = fetchPrevio;
      }
    });

    test('si cambia el ETag del servidor, reinicia la descarga desde 0 sin enviar Range', async () => {
      const paquete = construirPaqueteModelo(
        { pesos: 'V3.0', licencia: 'Apache-2.0', ejecutor: 'onnx', etiquetas: 1 },
        [{ nombre: 'labels.json', contenido: '["a"]' }],
      );
      let etagActual = '"etag-viejo"';
      let cortar = true;
      const rangos: (string | null)[] = [];

      const fetchPrevio = globalThis.fetch;
      globalThis.fetch = (async (_url: RequestInfo | URL, init?: RequestInit) => {
        if (init?.method === 'HEAD') {
          return new Response(null, {
            status: 200,
            headers: {
              'content-length': String(paquete.byteLength),
              etag: etagActual,
              'accept-ranges': 'bytes',
            },
          });
        }
        rangos.push(new Headers(init?.headers).get('Range'));
        if (cortar) {
          cortar = false;
          return new Response(
            new ReadableStream<Uint8Array>({
              start(c) {
                c.enqueue(paquete.subarray(0, 10));
                c.error(new Error('corte'));
              },
            }),
            { status: 200 },
          );
        }
        return new Response(paquete, { status: 200 });
      }) as typeof fetch;

      try {
        await assert.rejects(() => paquetePersonal.descargar('https://ejemplo.local/m.modelo'), /reanudar/);
        etagActual = '"etag-nuevo"';
        const ok = await paquetePersonal.descargar('https://ejemplo.local/m.modelo');
        assert.equal(ok.bytes, paquete.byteLength);
        assert.deepEqual(rangos, [null, null]);
      } finally {
        globalThis.fetch = fetchPrevio;
      }
    });
  });

  describe('5. Separación de licencias: edición personal vs VITE_EDICION=comercial', () => {
    test('licenciaComercial admite solo la lista cerrada y rechaza NC, vacías y desconocidas', () => {
      const admitidas = [
        'Apache-2.0',
        'apache 2.0',
        '  Apache-2.0  ',
        'MIT',
        'mit',
        'BSD-3-Clause',
        'bsd-3-clause',
        'CC BY 4.0',
        'cc-by-4.0',
        'CC0',
        'cc0-1.0',
      ];
      for (const l of admitidas) {
        assert.equal(edicionPersonal.licenciaComercial(l), true, `debería admitir ${l}`);
      }

      const rechazadas = [
        'CC BY-NC-SA 4.0',
        'CC BY-NC 4.0',
        'cc-by-nc-4.0',
        'CC BY-NC-ND 4.0',
        'Non-Commercial',
        'NonCommercial',
        'no comercial',
        '',
        '   ',
        undefined,
        'desconocida',
        'GPL-3.0',
        'CC BY-SA 4.0',
        'CC0 1.0',
      ];
      for (const l of rechazadas) {
        assert.equal(edicionPersonal.licenciaComercial(l), false, `debería rechazar ${String(l)}`);
      }
    });

    test('vite.config.ts configura el alias comercial ejecutor-tfjs.ts -> ejecutor-ausente.ts', () => {
      const viteConfig = readFileSync(new URL('../vite.config.ts', import.meta.url), 'utf8');
      assert.match(viteConfig, /process\.env\.VITE_EDICION\s*===\s*'comercial'/);
      assert.match(viteConfig, /find:\s*\/\^\\\.\\\/ejecutor-tfjs\\\.ts\$\//);
      assert.match(viteConfig, /replacement:\s*'\.\/ejecutor-ausente\.ts'/);
    });

    test('en edición comercial: rechaza NC al importar y descargar, ignora NC previo en paqueteDe y bloquea ejecutor TF.js', async () => {
      assert.equal(edicionComercial.EDICION, 'comercial');
      assert.equal(edicionComercial.ES_COMERCIAL, true);
      assert.equal(edicionComercial.modeloAdmitido('CC BY-NC-SA 4.0'), false);
      assert.equal(edicionComercial.modeloAdmitido('Apache-2.0'), true);

      // 1) importar rechaza CC BY-NC-SA 4.0 y CC BY-NC 4.0 antes de copiar nada a OPFS
      const v24 = construirPaqueteModelo(
        { pesos: 'V2.4', licencia: 'CC BY-NC-SA 4.0', ejecutor: 'tfjs' },
        [{ nombre: 'labels.json', contenido: '[]' }],
      );
      const fungi = construirPaqueteModelo(
        { modelo: 'fungitastic', pesos: '2024', licencia: 'CC BY-NC 4.0', ejecutor: 'onnx' },
        [{ nombre: 'labels.json', contenido: '[]' }],
      );
      await assert.rejects(() => paqueteComercial.importar(comoFile(v24, 'v24.modelo')), /uso comercial/);
      await assert.rejects(() => paqueteComercial.importar(comoFile(fungi, 'fungi.modelo')), /uso comercial/);
      assert.equal((await paqueteComercial.catalogo()).length, 0);

      // 2) descargar rechaza CC BY-NC 4.0 y no deja .parcial ni modelo en OPFS
      const fetchPrevio = globalThis.fetch;
      globalThis.fetch = (async (_url: RequestInfo | URL, init?: RequestInit) => {
        if (init?.method === 'HEAD') {
          return new Response(null, {
            status: 200,
            headers: { 'content-length': String(fungi.byteLength), 'accept-ranges': 'bytes' },
          });
        }
        return new Response(fungi, { status: 200 });
      }) as typeof fetch;
      try {
        await assert.rejects(() => paqueteComercial.descargar('https://ejemplo.local/fungi.modelo'), /uso comercial/);
        assert.equal((await paqueteComercial.catalogo()).length, 0);
      } finally {
        globalThis.fetch = fetchPrevio;
      }

      // 3) Un V2.4 preexistente en OPFS sigue en catalogo() (para mostrar candado) pero paqueteDe lo excluye
      const dirModelos = await raizOpfs.getDirectoryHandle('modelos', { create: true });
      await dirModelos._escribirRaw('birdnet-2.4.modelo', v24);
      assert.equal((await paqueteComercial.catalogo()).length, 1);
      assert.equal(await paqueteComercial.paqueteDe('birdnet'), null);

      // 4) Si se importa un paquete birdnet Apache-2.0 SIN ejecutor:'onnx' (es decir tfjs), el alias lanza ejecutor-ausente
      const tfjsApache = construirPaqueteModelo(
        { pesos: 'V2.4', licencia: 'Apache-2.0', etiquetas: 6522 },
        [{ nombre: 'labels.json', contenido: '[]' }],
      );
      await paqueteComercial.importar(comoFile(tfjsApache, 'birdnet-tfjs-apache.modelo'));

      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u.startsWith('file://')) return new Response(readFileSync(fileURLToPath(u), 'utf8'), { status: 200 });
        throw new Error(`fetch inesperado: ${u}`);
      }) as typeof fetch;
      try {
        await assert.rejects(
          () => birdnetComercial.analizarAudio(new Blob([new Uint8Array(8)]), null),
          /esta edición no incluye el ejecutor de BirdNET V2\.4/,
        );
      } finally {
        globalThis.fetch = fetchPrevio;
      }
    });

    test(
      'HALLAZGO G-D-02: imagen/index.ts modelosInstalados() no debe incluir BirdNET+ V3.0 ni modelos NC en edición comercial',
      {
      },
      async () => {
        const birdnetV3 = construirPaqueteModelo(
          {
            modelo: 'birdnet',
            pesos: 'V3.0',
            licencia: 'Apache-2.0',
            ejecutor: 'onnx',
            audio: { hz: 32000, segundosVentana: 3 },
          },
          [{ nombre: 'modelo.onnx', contenido: new Uint8Array([1]) }],
        );
        const fungiPrevio = construirPaqueteModelo(
          {
            modelo: 'fungitastic',
            pesos: '2024',
            licencia: 'CC BY-NC 4.0',
            ejecutor: 'onnx',
            entrada: { lado: 224, media: [0.5, 0.5, 0.5], desviacion: [0.5, 0.5, 0.5], recorte: 'centro' },
          },
          [{ nombre: 'modelo.onnx', contenido: new Uint8Array([2]) }],
        );
        const dirModelos = await raizOpfs.getDirectoryHandle('modelos', { create: true });
        await dirModelos._escribirRaw('birdnet-3.0.modelo', birdnetV3);
        await dirModelos._escribirRaw('fungitastic.modelo', fungiPrevio);

        const lista = await imagenComercial.modelosInstalados();
        assert.deepEqual(lista, []);
      },
    );

    test(
      'HALLAZGO G-D-03: descargar un modelo NC en edición comercial debe borrar también el metadato .json de reanudación',
      {
      },
      async () => {
        const fungi = construirPaqueteModelo(
          { modelo: 'fungitastic', pesos: '2024', licencia: 'CC BY-NC 4.0', ejecutor: 'onnx' },
          [{ nombre: 'labels.json', contenido: '[]' }],
        );
        const fetchPrevio = globalThis.fetch;
        globalThis.fetch = (async (_url: RequestInfo | URL, init?: RequestInit) => {
          if (init?.method === 'HEAD') {
            return new Response(null, {
              status: 200,
              headers: { 'content-length': String(fungi.byteLength), 'accept-ranges': 'bytes' },
            });
          }
          return new Response(fungi, { status: 200 });
        }) as typeof fetch;
        try {
          await assert.rejects(() => paqueteComercial.descargar('https://ejemplo.local/fungi.modelo'), /uso comercial/);
          const dirModelos = await raizOpfs.getDirectoryHandle('modelos');
          assert.deepEqual(await dirModelos._nombres(), []);
        } finally {
          globalThis.fetch = fetchPrevio;
        }
      },
    );
  });
});
