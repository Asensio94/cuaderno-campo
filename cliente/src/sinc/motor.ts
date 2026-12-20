// El ciclo de sincronización, sin saber de Supabase ni de OPFS.
//
// **No hay cola aparte.** El registro local ya es la cola de subida: es de solo añadir y cada
// aparato numera sus sucesos con un `seq` sin huecos. Lo que falta por subir es, por
// construcción, «lo que tengo de cada aparato por encima de lo que el servidor dice tener», y eso
// se recalcula en cada ciclo. No hay una segunda estructura que pueda desincronizarse del
// registro, perderse con la caché o quedarse a medias tras cerrar la aplicación a mitad de
// subida: si un lote no llegó, el servidor sigue diciendo el `seq` de antes y se vuelve a
// mandar; si llegó y no nos enteramos, se vuelve a mandar y cuenta como repetido.
//
// Con los archivos pasa lo mismo: lo pendiente es «los medios del registro que el servidor no
// lista», no una lista que alguien tenga que mantener.
//
// El orden de un ciclo es **bajar, luego subir**. Bajar primero es lo que permite ver un
// conflicto: lo que yo tengo sin subir se escribió sin conocer lo que está a punto de llegar.
//
// Las dependencias entran por dos interfaces —`Local` y `Remoto`— para que este fichero corra
// igual en el navegador (OPFS + Supabase) y en las pruebas (SQLite en memoria + la pila local).

import { TIPOS_POR_CLAVE } from '../../../nucleo/generado/terminos.ts';
import type { Informe } from '../../../nucleo/registro-ts/almacen.ts';
import type { Fila } from '../../../nucleo/registro-ts/pliegue.ts';
import { datosDe, sha256Hex } from '../../../nucleo/registro-ts/suceso.ts';
import type { Suceso } from '../../../nucleo/registro-ts/suceso.ts';
import { cambiaPolitica, redactar } from './redaccion.ts';
import type { Alcance, Sensibilidad, SucesoSubible } from './redaccion.ts';

export type Rol = 'propietario' | 'editor' | 'lector';

export interface Cursor {
  readonly dispositivo_id: string;
  readonly seq: number;
  /** El aparato es de la cuenta que tiene la sesión. */
  readonly propio: boolean;
}

export interface ObjetoRemoto {
  readonly hash: string;
  readonly clase: 'original' | 'mini';
  readonly sha256_subido: string;
  readonly bytes: number;
  readonly formato: string;
}

export interface ArchivoPreparado {
  readonly bytes: Uint8Array;
  readonly formato: string;
  readonly saneado: boolean;
}

export class ErrorRemoto extends Error {
  /** `permiso`: el servidor dice que no (revocado, sesión de otra cuenta). `cuota`: no cabe
   * más. `hueco`: el `seq` que mandé no es el que esperaba. `red`: no hubo respuesta. */
  readonly clase: 'permiso' | 'cuota' | 'hueco' | 'red' | 'otro';
  constructor(clase: ErrorRemoto['clase'], mensaje: string) {
    super(mensaje);
    this.clase = clase;
  }
}

export interface Remoto {
  cursores(cuaderno: string): Promise<Cursor[]>;
  bajar(cuaderno: string, dispositivo: string, desdeSeq: number, limite: number): Promise<SucesoSubible[]>;
  subir(cuaderno: string, lote: readonly SucesoSubible[]): Promise<{ nuevos: number; repetidos: number }>;
  redactarSubido(cuaderno: string, s: SucesoSubible): Promise<void>;
  objetos(cuaderno: string): Promise<ObjetoRemoto[]>;
  subirArchivo(cuaderno: string, hash: string, clase: 'original' | 'mini', a: ArchivoPreparado): Promise<void>;
  registrarObjeto(cuaderno: string, hash: string, clase: 'original' | 'mini', sha256: string, a: ArchivoPreparado): Promise<void>;
  anotarConflicto(cuaderno: string, c: Conflicto): Promise<void>;
}

export interface Local {
  cursor(dispositivo: string): Promise<number>;
  desde(dispositivo: string, seq: number, limite?: number): Promise<Suceso[]>;
  dispositivos(): Promise<string[]>;
  anadir(sucesos: readonly Suceso[], opciones?: { verificar?: boolean }): Promise<Informe>;
  filas(tabla: string): Promise<Fila[]>;
  /** El medio tal como está en el aparato, o null si no está. */
  medio(hash: string): Promise<Blob | null>;
  /** Lo que sube de ese medio: saneado y, para las fotos, su miniatura. `null` en `original` si
   * no se sabe sanear (no sube); `mini` solo para fotos. */
  preparar(blob: Blob, tipo: string, formato: string): Promise<{ original: ArchivoPreparado | null; mini: ArchivoPreparado | null; motivo?: string }>;
}

export interface Conflicto {
  readonly sujeto_tipo: string;
  readonly sujeto_id: string;
  readonly campo: string;
  /** El suceso de este aparato, todavía sin subir cuando llegó el otro. */
  readonly suceso_a: string;
  /** El que llegó. */
  readonly suceso_b: string;
}

export interface Resultado {
  readonly bajados: number;
  readonly subidos: number;
  readonly redactados: number;
  readonly reredactados: number;
  readonly archivosSubidos: number;
  readonly archivosPendientes: number;
  readonly archivosOmitidos: { hash: string; motivo: string }[];
  readonly conflictos: Conflicto[];
  readonly reconstruida: boolean;
  /** Si el ciclo se cortó: por qué. Lo ya hecho, hecho está. */
  readonly corte?: { clase: ErrorRemoto['clase']; mensaje: string };
}

export interface Opciones {
  readonly cuaderno: string;
  readonly miDispositivo: string;
  readonly rol: Rol;
  readonly alcance: Alcance;
  readonly lote?: number;
  /** Tope de bytes por archivo; lo que pase no sube y se dice. */
  readonly maxBytesArchivo?: number;
  /** Para parar entre pasos (cierre de sesión, cambio de cuenta). */
  readonly seguir?: () => boolean;
  readonly avance?: (mensaje: string) => void;
}

const LOTE = 200;
const MAX_ARCHIVO = 25 * 1024 * 1024;
const TABLA_OCURRENCIA = 'proy_ocurrencia';
const TABLA_MEDIO = 'proy_medio';

/** Los campos que un suceso de tipo parche fija, para comparar dos parches. */
function camposDeParche(s: Suceso): Record<string, unknown> | null {
  const tipo = TIPOS_POR_CLAVE[`${s.tipo}@${s.tipo_version}`];
  if (!tipo || tipo.modo !== 'parche') return null;
  return { ...datosDe(s), ...tipo.fija };
}

/**
 * Los conflictos entre lo mío sin subir y lo que llega: dos parches al mismo campo del mismo
 * sujeto, con valores distintos, escritos sin haberse visto. Los dos están (o van a estar) en el
 * registro y el pliegue enseña el de HLC mayor; el conflicto solo dice que hay otro.
 */
export function detectarConflictos(pendientes: readonly Suceso[], llegan: readonly Suceso[]): Conflicto[] {
  const mios = new Map<string, { s: Suceso; valor: string }>();
  for (const s of pendientes) {
    const campos = camposDeParche(s);
    if (!campos) continue;
    for (const [campo, valor] of Object.entries(campos)) {
      // El último mío por campo es el que cuenta.
      mios.set(`${s.sujeto_tipo}\n${s.sujeto_id}\n${campo}`, { s, valor: JSON.stringify(valor) });
    }
  }
  if (mios.size === 0) return [];
  const salida: Conflicto[] = [];
  const vistos = new Set<string>();
  for (const s of llegan) {
    const campos = camposDeParche(s);
    if (!campos) continue;
    for (const [campo, valor] of Object.entries(campos)) {
      const clave = `${s.sujeto_tipo}\n${s.sujeto_id}\n${campo}`;
      const mio = mios.get(clave);
      if (!mio || mio.valor === JSON.stringify(valor) || mio.s.dispositivo_id === s.dispositivo_id) continue;
      const id = `${mio.s.suceso_id}\n${s.suceso_id}\n${campo}`;
      if (vistos.has(id)) continue;
      vistos.add(id);
      salida.push({ sujeto_tipo: s.sujeto_tipo, sujeto_id: s.sujeto_id, campo, suceso_a: mio.s.suceso_id, suceso_b: s.suceso_id });
    }
  }
  return salida;
}

async function sha256Bytes(b: Uint8Array): Promise<string> {
  const copia = new Uint8Array(b);
  const r = await crypto.subtle.digest('SHA-256', copia.buffer);
  return Array.from(new Uint8Array(r)).map((x) => x.toString(16).padStart(2, '0')).join('');
}

async function todosDesde(local: Local, dispositivo: string, seq: number): Promise<Suceso[]> {
  const salida: Suceso[] = [];
  for (;;) {
    const trozo = await local.desde(dispositivo, seq + salida.length, 1000);
    salida.push(...trozo);
    if (trozo.length < 1000) return salida;
  }
}

/** Un ciclo: bajar, subir el registro, subir archivos. Idempotente y reanudable: cortarlo en
 * cualquier punto y volver a llamarlo da el mismo resultado final. */
export async function sincronizar(local: Local, remoto: Remoto, o: Opciones): Promise<Resultado> {
  const lote = o.lote ?? LOTE;
  const seguir = o.seguir ?? (() => true);
  const decir = o.avance ?? (() => {});
  const r = {
    bajados: 0,
    subidos: 0,
    redactados: 0,
    reredactados: 0,
    archivosSubidos: 0,
    archivosPendientes: 0,
    archivosOmitidos: [] as { hash: string; motivo: string }[],
    conflictos: [] as Conflicto[],
    reconstruida: false,
    corte: undefined as Resultado['corte'],
  };
  const puedeEscribir = o.rol === 'propietario' || o.rol === 'editor';

  try {
    // --- Bajar -------------------------------------------------------------------------
    decir('mirando qué hay en la nube');
    let cursores = await remoto.cursores(o.cuaderno);
    const remotoDe = (d: string) => cursores.find((c) => c.dispositivo_id === d);
    const pendientesMios = puedeEscribir
      ? await todosDesde(local, o.miDispositivo, remotoDe(o.miDispositivo)?.seq ?? 0)
      : [];

    for (const c of cursores) {
      if (c.dispositivo_id === o.miDispositivo) continue;
      let tengo = await local.cursor(c.dispositivo_id);
      while (tengo < c.seq && seguir()) {
        decir(`bajando el registro de ${c.dispositivo_id}`);
        const llegan = await remoto.bajar(o.cuaderno, c.dispositivo_id, tengo, lote);
        if (llegan.length === 0) break;
        // Lo que llega se verifica contra su propio hash, redactado o no: el servidor guarda
        // sucesos coherentes consigo mismos (redaccion.ts).
        const conflictos = detectarConflictos(pendientesMios, llegan);
        const informe = await local.anadir(llegan.map(sinExtras), { verificar: true });
        r.bajados += informe.nuevos;
        r.reconstruida ||= informe.reconstruida;
        for (const k of conflictos) {
          r.conflictos.push(k);
          if (puedeEscribir) await remoto.anotarConflicto(o.cuaderno, k).catch(() => undefined);
        }
        tengo += llegan.length;
      }
    }

    // --- Subir el registro -------------------------------------------------------------
    if (puedeEscribir && seguir()) {
      const ocurrencias = new Map<string, Sensibilidad>();
      for (const f of await local.filas(TABLA_OCURRENCIA)) {
        ocurrencias.set(String(f['dwc:occurrenceID']), (f['cdc:politicaSensibilidad'] as Sensibilidad) ?? 'publico');
      }
      const politicaDe = (id: string) => ocurrencias.get(id);

      for (const d of await local.dispositivos()) {
        const suyo = remotoDe(d);
        // Lo de un aparato de otra cuenta no lo subo yo: lo sube su cuenta.
        if (suyo && !suyo.propio) continue;
        let desde = suyo?.seq ?? 0;
        let reintento = false;
        for (;;) {
          if (!seguir()) break;
          const trozo = await local.desde(d, desde, lote);
          if (trozo.length === 0) break;
          decir(`subiendo ${trozo.length} apuntes`);
          const subibles: SucesoSubible[] = [];
          for (const s of trozo) subibles.push(await redactar(s, o.alcance, politicaDe));
          try {
            const hecho = await remoto.subir(o.cuaderno, subibles);
            r.subidos += hecho.nuevos;
            r.redactados += subibles.filter((s) => s.redactado).length;
          } catch (error) {
            // El servidor tiene otro `seq` del que creía: alguien subió entre medias (otra
            // pestaña, un reintento que sí llegó). Se vuelve a preguntar y se sigue, una vez.
            if (error instanceof ErrorRemoto && error.clase === 'hueco' && !reintento) {
              reintento = true;
              cursores = await remoto.cursores(o.cuaderno);
              desde = remotoDe(d)?.seq ?? 0;
              continue;
            }
            throw error;
          }

          // Redacción tardía: si en este lote una observación pasa a ser sensible, lo que ya
          // subió de ella con su posición exacta se sustituye en el servidor.
          for (const s of trozo.filter(cambiaPolitica)) {
            const anteriores = (await todosDesde(local, d, 0)).filter(
              (x) => x.sujeto_id === s.sujeto_id && x.seq < s.seq,
            );
            for (const x of anteriores) {
              const nuevo = await redactar(x, o.alcance, politicaDe);
              if (!nuevo.redactado) continue;
              await remoto.redactarSubido(o.cuaderno, nuevo);
              r.reredactados += 1;
            }
          }
          desde += trozo.length;
        }
      }
    }

    // --- Subir archivos ----------------------------------------------------------------
    if (puedeEscribir && o.alcance.archivos && seguir()) {
      const arriba = new Set((await remoto.objetos(o.cuaderno)).map((x) => `${x.clase}/${x.hash}`));
      const medios = (await local.filas(TABLA_MEDIO)).filter((m) => m['cdc:desadjuntado'] !== true);
      const tope = o.maxBytesArchivo ?? MAX_ARCHIVO;
      const hechos = new Set<string>();
      for (const m of medios) {
        if (!seguir()) break;
        const hash = String(m['cdc:hashSha256']);
        if (hechos.has(hash)) continue;
        hechos.add(hash);
        const tipo = String(m['dc:type']);
        const faltaOriginal = !arriba.has(`original/${hash}`);
        const faltaMini = tipo === 'StillImage' && !arriba.has(`mini/${hash}`);
        if (!faltaOriginal && !faltaMini) continue;
        const blob = await local.medio(hash);
        if (!blob) {
          // No está en este aparato (se bajó el registro, no el fichero): no es un fallo.
          continue;
        }
        // La integridad se comprueba antes de mandar nada: un fichero que no es el del registro
        // no sube con el nombre del que sí lo era.
        if ((await sha256Bytes(new Uint8Array(await blob.arrayBuffer()))) !== hash) {
          r.archivosOmitidos.push({ hash, motivo: 'el fichero local no cuadra con su hash' });
          continue;
        }
        const listo = await local.preparar(blob, tipo, String(m['dcterms:format'] ?? ''));
        if (!listo.original) {
          r.archivosOmitidos.push({ hash, motivo: listo.motivo ?? 'no se sabe sanear' });
          continue;
        }
        if (listo.original.bytes.length > tope) {
          r.archivosOmitidos.push({ hash, motivo: `pesa más de ${Math.round(tope / 1048576)} MB` });
          continue;
        }
        decir(tipo === 'Sound' ? 'subiendo un audio' : 'subiendo una foto');
        // La miniatura primero: es lo que el otro aparato enseña mientras llega el original.
        if (faltaMini && listo.mini) {
          await remoto.subirArchivo(o.cuaderno, hash, 'mini', listo.mini);
          await remoto.registrarObjeto(o.cuaderno, hash, 'mini', await sha256Bytes(listo.mini.bytes), listo.mini);
        }
        if (faltaOriginal) {
          await remoto.subirArchivo(o.cuaderno, hash, 'original', listo.original);
          await remoto.registrarObjeto(o.cuaderno, hash, 'original', await sha256Bytes(listo.original.bytes), listo.original);
          r.archivosSubidos += 1;
        }
      }
    }
  } catch (error) {
    if (!(error instanceof ErrorRemoto)) throw error;
    r.corte = { clase: error.clase, mensaje: error.message };
  }
  return r;
}

/** El suceso sin las dos columnas que solo existen en el servidor. */
function sinExtras(s: SucesoSubible): Suceso {
  const { redactado: _r, original_sha256: _o, ...resto } = s;
  return resto;
}

/** Cuánto queda por subir, sin subir nada: para la pantalla, antes de activar. */
export async function pendiente(
  local: Local,
  cursores: readonly Cursor[],
): Promise<{ sucesos: number; medios: number; bytes: number }> {
  let sucesos = 0;
  for (const d of await local.dispositivos()) {
    const suyo = cursores.find((c) => c.dispositivo_id === d);
    if (suyo && !suyo.propio) continue;
    sucesos += Math.max(0, (await local.cursor(d)) - (suyo?.seq ?? 0));
  }
  const medios = (await local.filas(TABLA_MEDIO)).filter((m) => m['cdc:desadjuntado'] !== true);
  const unicos = new Map<string, number>();
  for (const m of medios) unicos.set(String(m['cdc:hashSha256']), Number(m['cdc:bytes'] ?? 0));
  let bytes = 0;
  for (const b of unicos.values()) bytes += b;
  return { sucesos, medios: unicos.size, bytes };
}

export { sha256Hex };
