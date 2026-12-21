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
import { Reloj } from '../../../nucleo/registro-ts/hlc.ts';
import { rangoDeMalla, redactar } from './redaccion.ts';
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
   * más. `hueco`: el `seq` que mandé no es el que esperaba. `red`: no hubo respuesta. `ajeno`:
   * ese archivo es de un medio que adjuntó otra cuenta. */
  readonly clase: 'permiso' | 'cuota' | 'hueco' | 'red' | 'ajeno' | 'otro';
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
  /** Los sucesos de ocurrencia que esta cuenta subió y siguen en el servidor sin redactar. */
  /** Los apuntes propios con posición, redactados o no, de esos sujetos (o de todos si `null`). */
  paraRedactar(cuaderno: string, tipos: readonly string[], sujetos: readonly string[] | null): Promise<CandidatoRedaccion[]>;
  /** Lo que la nube declara de cada apunte redactado del cuaderno: la huella de su original y la
   * de lo que hay arriba. */
  declaraciones(cuaderno: string): Promise<Declaracion[]>;
  /** Esos apuntes, tal como están en la nube. */
  porId(cuaderno: string, ids: readonly string[]): Promise<SucesoSubible[]>;
  objetos(cuaderno: string): Promise<ObjetoRemoto[]>;
  /** Sube el archivo y devuelve lo que ha quedado en el cubo: lo mismo, o —si ya había uno de
   * una subida anterior que no llegó a anotarse— el que había. */
  subirArchivo(cuaderno: string, hash: string, clase: 'original' | 'mini', a: ArchivoPreparado): Promise<ArchivoPreparado>;
  /** Borra de la nube el archivo de un medio retirado. Solo la propietaria. */
  retirarArchivo(cuaderno: string, hash: string): Promise<void>;
  registrarObjeto(cuaderno: string, hash: string, clase: 'original' | 'mini', sha256: string, a: ArchivoPreparado): Promise<void>;
  anotarConflicto(cuaderno: string, c: Conflicto): Promise<void>;
}

export interface Local {
  cursor(dispositivo: string): Promise<number>;
  desde(dispositivo: string, seq: number, limite?: number): Promise<Suceso[]>;
  dispositivos(): Promise<string[]>;
  anadir(sucesos: readonly Suceso[], opciones?: { verificar?: boolean; procedencia?: Readonly<Record<string, string>> }): Promise<Informe>;
  filas(tabla: string): Promise<Fila[]>;
  /** De esas declaraciones, los apuntes que este aparato tiene en una versión que no es ni el
   * original que la nube declara ni lo que hay arriba. */
  porRevisar(declaraciones: readonly Declaracion[]): Promise<string[]>;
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

export interface Declaracion {
  readonly suceso_id: string;
  readonly original_sha256: string;
  readonly carga_sha256: string;
}

export interface CandidatoRedaccion {
  readonly suceso_id: string;
  readonly dispositivo_id: string;
  readonly sujeto_id: string;
  readonly seq: number;
  readonly carga: string;
  readonly carga_sha256: string;
  readonly redactado: boolean;
}

/** Los tipos que pueden llevar posición: los de ocurrencias y sitios del registro. */
const TIPOS_CON_POSICION = Object.entries(TIPOS_POR_CLAVE)
  .filter(([, t]) => t.clase === 'Occurrence' || t.clase === 'Sitio')
  .map(([clave]) => clave.split('@')[0]);

export interface Resultado {
  readonly bajados: number;
  readonly subidos: number;
  readonly redactados: number;
  readonly reredactados: number;
  readonly archivosSubidos: number;
  readonly archivosPendientes: number;
  readonly archivosOmitidos: { hash: string; motivo: string }[];
  readonly archivosRetirados: number;
  /** Aparatos cuyo registro no se ha podido incorporar (un apunte que este aparato no entiende,
   * por ejemplo de una versión más nueva). Los demás siguen su curso. */
  readonly atascados: { dispositivo: string; motivo: string }[];
  /** Redacciones tardías que el servidor no aceptó. No cortan el ciclo (revisión de Fable, I1):
   * se dicen, y se reintentan en el siguiente. */
  readonly redaccionesFallidas: { suceso_id: string; motivo: string }[];
  /** Aparatos con apuntes fechados más de un día en el futuro (revisión de Fable, I4). */
  readonly relojesAdelantados: string[];
  /** Apuntes que este aparato guarda en una versión que la nube no acredita y que no se han
   * podido poner de acuerdo con ella. */
  readonly sinAcreditar: { suceso_id: string; motivo: string }[];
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
    archivosRetirados: 0,
    atascados: [] as { dispositivo: string; motivo: string }[],
    redaccionesFallidas: [] as { suceso_id: string; motivo: string }[],
    relojesAdelantados: [] as string[],
    sinAcreditar: [] as { suceso_id: string; motivo: string }[],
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
    // El identificador de este aparato ya lo tiene otra cuenta en este cuaderno (dos personas en
    // el mismo navegador). Seguir sería no subir nunca nada y decir «al día»: se para y se dice.
    if (remotoDe(o.miDispositivo)?.propio === false) {
      throw new ErrorRemoto('permiso', 'este aparato está registrado en el cuaderno a nombre de otra cuenta');
    }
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
        if (llegan.some((s) => Reloj.adelantada(s.hlc, Date.now())) && !r.relojesAdelantados.includes(c.dispositivo_id)) {
          r.relojesAdelantados.push(c.dispositivo_id);
        }
        // Lo que llega se verifica contra su propio hash, redactado o no: el servidor guarda
        // sucesos coherentes consigo mismos (redaccion.ts).
        let conflictos: Conflicto[];
        let informe: Informe;
        try {
          conflictos = detectarConflictos(pendientesMios, llegan);
          // Con su procedencia: la huella del original de lo que baja redactado (hallazgo 1).
          const procedencia = Object.fromEntries(
            llegan.filter((s) => s.redactado && s.original_sha256).map((s) => [s.suceso_id, s.original_sha256 as string]),
          );
          informe = await local.anadir(llegan.map(sinExtras), { verificar: true, procedencia });
        } catch (error) {
          // Un apunte que este aparato no sabe incorporar (de una versión más nueva, o mal
          // hecho). El registro de ese aparato se queda donde estaba y se dice; lo de los demás
          // aparatos y lo que hay que subir de aquí no esperan por él.
          r.atascados.push({ dispositivo: c.dispositivo_id, motivo: error instanceof Error ? error.message : String(error) });
          break;
        }
        r.bajados += informe.nuevos;
        r.reconstruida ||= informe.reconstruida;
        for (const k of conflictos) {
          r.conflictos.push(k);
          if (puedeEscribir) await remoto.anotarConflicto(o.cuaderno, k).catch(() => undefined);
        }
        tengo += llegan.length;
      }
    }

    // --- Contrastar lo que ya se tenía -------------------------------------------------
    // Bajar solo trae lo que está por encima del cursor. Un apunte que este aparato ya tenía
    // (una copia restaurada antes de vincular) no vuelve a bajar, así que la huella que la nube
    // declara de su original no llegaba nunca y un «original» manipulado se quedaba vigente
    // (segunda revisión de Fable, N4). En cada ciclo se piden las declaraciones, que son pocas
    // (solo lo redactado), y lo que no cuadra se trae y se concilia como cualquier bajada: lo
    // compatible sin acreditar se desplaza. De paso, un aparato que bajó una redacción recibe
    // la más gruesa si después se endureció.
    if (seguir()) {
      const declaraciones = await remoto.declaraciones(o.cuaderno);
      const dudosos = declaraciones.length ? await local.porRevisar(declaraciones) : [];
      for (let i = 0; i < dudosos.length && seguir(); i += 100) {
        const arriba = await remoto.porId(o.cuaderno, dudosos.slice(i, i + 100));
        for (const s of arriba) {
          if (!s.redactado || !s.original_sha256) continue;
          try {
            const informe = await local.anadir([sinExtras(s)], { verificar: true, procedencia: { [s.suceso_id]: s.original_sha256 } });
            r.reconstruida ||= informe.reconstruida;
          } catch (error) {
            // Ni el original ni compatible con lo de la nube: no se toca y se dice.
            r.sinAcreditar.push({ suceso_id: s.suceso_id, motivo: error instanceof Error ? error.message : String(error) });
          }
        }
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
          // El almacén puede tener el registro de otro cuaderno (una copia ajena restaurada).
          // Eso no es de aquí: ni sube ni se le enseña a esta cuenta.
          if (trozo.some((s) => s.cuaderno_id !== o.cuaderno)) break;
          // El reloj de ese aparato (este u otro cuyo registro está aquí por una copia) va más
          // de un día por delante: el servidor no admite esos apuntes. Lo de ese aparato se
          // queda sin subir desde ahí, se dice por qué, y lo de los demás sigue (N1, N10).
          const adelantado = trozo.findIndex((s) => Reloj.adelantada(s.hlc, Date.now()));
          if (adelantado >= 0) {
            if (!r.relojesAdelantados.includes(d)) r.relojesAdelantados.push(d);
            trozo.length = adelantado;
            if (trozo.length === 0) break;
          }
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

          desde += trozo.length;
          if (adelantado >= 0) break;
        }
      }
    }

    // --- Redacción tardía ---------------------------------------------------------------
    // Una observación que pasa a ser sensible después de haber subido con su posición exacta:
    // lo que esta cuenta subió de ella se sustituye en el servidor. No depende de qué lote ni
    // de qué aparato trajo el cambio: en cada ciclo se pregunta al servidor qué queda sin
    // redactar y se compara con la política vigente aquí. Cortar y repetir da lo mismo.
    if (puedeEscribir && seguir()) {
      const politicas = new Map<string, Sensibilidad>();
      for (const f of await local.filas(TABLA_OCURRENCIA)) {
        politicas.set(String(f['dwc:occurrenceID']), (f['cdc:politicaSensibilidad'] as Sensibilidad) ?? 'publico');
      }
      const todos = o.alcance.posiciones === 'ninguna';
      const sensibles = [...politicas].filter(([, p]) => p !== 'publico').map(([id]) => id);
      if (todos || sensibles.length) {
        // Solo lo que hace falta mirar (revisión de Fable, I3), y también lo ya redactado, por si
        // la política se ha endurecido (A1).
        const candidatos = await remoto.paraRedactar(o.cuaderno, TIPOS_CON_POSICION, todos ? null : sensibles);
        for (const x of candidatos) {
          if (!seguir()) break;
          // Lo que ya está en la malla más gruesa no puede endurecerse más: ni consulta local ni
          // huella (N11).
          const mallaArriba = x.redactado ? rangoDeMalla(x.carga) : 0;
          if (mallaArriba === 3) continue;
          const [mio] = await local.desde(x.dispositivo_id, x.seq - 1, 1);
          if (!mio || mio.suceso_id !== x.suceso_id) continue;
          const nuevo = await redactar(mio, o.alcance, (id) => politicas.get(id));
          if (!nuevo.redactado || nuevo.carga_sha256 === x.carga_sha256) continue;
          // Lo que en la nube ya está igual o más grueso no se afina: relajar la política no
          // devuelve precisión a lo compartido.
          // Se mira la malla y no la incertidumbre: una precisión mala de origen (1.500 m) no es
          // una redacción (N3), y un parche sin incertidumbre también se endurece (N8).
          if (x.redactado && mallaArriba >= rangoDeMalla(nuevo.carga)) continue;
          try {
            await remoto.redactarSubido(o.cuaderno, nuevo);
            r.reredactados += 1;
          } catch (error) {
            // Sin red o sin permiso sí cortan; un rechazo de este apunte, no (I1).
            if (error instanceof ErrorRemoto && error.clase !== 'otro') throw error;
            r.redaccionesFallidas.push({ suceso_id: x.suceso_id, motivo: error instanceof Error ? error.message : String(error) });
          }
        }
      }
    }

    // --- Subir archivos ----------------------------------------------------------------
    if (puedeEscribir && o.alcance.archivos && seguir()) {
      const arriba = new Set((await remoto.objetos(o.cuaderno)).map((x) => `${x.clase}/${x.hash}`));
      const todosLosMedios = (await local.filas(TABLA_MEDIO)).filter((m) => m['cdc:cuadernoID'] === o.cuaderno);
      const medios = todosLosMedios.filter((m) => m['cdc:desadjuntado'] !== true);
      // Un medio retirado de su observación deja de estar en la nube, si ningún otro medio vivo
      // usa el mismo fichero. Borrar archivos es de la propietaria.
      if (o.rol === 'propietario') {
        const vivos = new Set(medios.map((m) => String(m['cdc:hashSha256'])));
        const retirados = new Set(todosLosMedios.filter((m) => m['cdc:desadjuntado'] === true).map((m) => String(m['cdc:hashSha256'])));
        for (const hash of retirados) {
          if (vivos.has(hash) || !(arriba.has(`original/${hash}`) || arriba.has(`mini/${hash}`))) continue;
          await remoto.retirarArchivo(o.cuaderno, hash);
          r.archivosRetirados += 1;
        }
      }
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
        // Solo sube el archivo quien adjuntó el medio: el servidor rechaza al resto. Un medio
        // adjuntado por otra cuenta cuyo fichero esté aquí no es un fallo, es de ella.
        try {
          if (faltaMini && listo.mini) {
            const quedo = await remoto.subirArchivo(o.cuaderno, hash, 'mini', listo.mini);
            await remoto.registrarObjeto(o.cuaderno, hash, 'mini', await sha256Bytes(quedo.bytes), quedo);
          }
          if (faltaOriginal) {
            const quedo = await remoto.subirArchivo(o.cuaderno, hash, 'original', listo.original);
            await remoto.registrarObjeto(o.cuaderno, hash, 'original', await sha256Bytes(quedo.bytes), quedo);
            r.archivosSubidos += 1;
          }
        } catch (error) {
          if (error instanceof ErrorRemoto && error.clase === 'ajeno') {
            r.archivosOmitidos.push({ hash, motivo: 'lo adjuntó otra cuenta; lo sube ella' });
            continue;
          }
          throw error;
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
  cuaderno?: string,
): Promise<{ sucesos: number; medios: number; bytes: number }> {
  let sucesos = 0;
  for (const d of await local.dispositivos()) {
    const suyo = cursores.find((c) => c.dispositivo_id === d);
    if (suyo && !suyo.propio) continue;
    const [primero] = await local.desde(d, 0, 1);
    if (cuaderno !== undefined && primero && primero.cuaderno_id !== cuaderno) continue;
    sucesos += Math.max(0, (await local.cursor(d)) - (suyo?.seq ?? 0));
  }
  const medios = (await local.filas(TABLA_MEDIO)).filter(
    (m) => m['cdc:desadjuntado'] !== true && (cuaderno === undefined || m['cdc:cuadernoID'] === cuaderno),
  );
  const unicos = new Map<string, number>();
  for (const m of medios) unicos.set(String(m['cdc:hashSha256']), Number(m['cdc:bytes'] ?? 0));
  let bytes = 0;
  for (const b of unicos.values()) bytes += b;
  return { sucesos, medios: unicos.size, bytes };
}

export { sha256Hex };
