// El servidor, visto desde el motor: Supabase detrás de la interfaz `Remoto`.
//
// Aquí está todo lo que sabe de PostgREST, de Storage y de sus errores. El cliente de Supabase
// entra hecho, para que las pruebas pasen el suyo (una sesión por usuario ficticio) y el
// navegador el de la aplicación.
//
// Los archivos de más de 5 MB —los audios— suben por TUS (el protocolo de subida reanudable
// que habla Storage): una subida cortada sigue donde se quedó en vez de volver a empezar. Los
// pequeños van en una petición.

import type { SupabaseClient } from '@supabase/supabase-js';
import * as tus from 'tus-js-client';

import { ErrorRemoto } from './motor.ts';
import type { ArchivoPreparado, CandidatoRedaccion, Conflicto, Cursor, Declaracion, ObjetoRemoto, Remoto } from './motor.ts';
import type { SucesoSubible } from './redaccion.ts';

export const CUBO = 'medios';
const UMBRAL_TUS = 5 * 1024 * 1024;
const TROZO_TUS = 6 * 1024 * 1024; // el que exige Storage

interface ErrorPg {
  code?: string;
  message?: string;
  hint?: string | null;
  status?: number;
  statusCode?: string | number;
  name?: string;
}

/** Traduce lo que devuelve Supabase a las cuatro clases que el motor entiende. */
export function clasificar(error: unknown): ErrorRemoto {
  if (error instanceof ErrorRemoto) return error;
  const e = (error ?? {}) as ErrorPg;
  const mensaje = e.message ?? String(error);
  const estado = Number(e.status ?? e.statusCode ?? 0);
  if (e.code === 'P0001' && (e.hint === 'cursor' || /hueco en el registro/.test(mensaje))) {
    return new ErrorRemoto('hueco', mensaje);
  }
  if (e.code === '53400') return new ErrorRemoto('cuota', mensaje);
  if (/no lo adjuntaste tú/.test(mensaje)) return new ErrorRemoto('ajeno', mensaje);
  if (e.code === '42501' || e.code === 'PGRST301' || estado === 401 || estado === 403) {
    return new ErrorRemoto('permiso', mensaje);
  }
  if (/row-level security|Unauthorized|not authorized|JWT/i.test(mensaje)) {
    return new ErrorRemoto('permiso', mensaje);
  }
  if (/Failed to fetch|fetch failed|NetworkError|ECONNREFUSED|network|timeout|timed out|aborted/i.test(mensaje) || e.name === 'TypeError' || e.name === 'TimeoutError' || e.name === 'AbortError') {
    return new ErrorRemoto('red', mensaje);
  }
  return new ErrorRemoto('otro', mensaje);
}

const ruta = (cuaderno: string, clase: string, hash: string) => `${cuaderno}/${clase}/${hash}`;

export interface OpcionesRemoto {
  /** Dónde guardar el punto de reanudación de las subidas TUS. En el navegador, localStorage
   * (por defecto de la biblioteca); en las pruebas, memoria. */
  readonly almacenTus?: tus.UrlStorage;
}

export function remotoSupabase(sb: SupabaseClient, urlProyecto: string, clave: string, opciones: OpcionesRemoto = {}): Remoto & {
  bajarArchivo(cuaderno: string, hash: string, clase: 'original' | 'mini'): Promise<Blob>;
} {
  async function rpc<T>(nombre: string, args: Record<string, unknown>): Promise<T> {
    let respuesta;
    try {
      respuesta = await sb.rpc(nombre, args);
    } catch (error) {
      throw clasificar(error);
    }
    if (respuesta.error) throw clasificar(respuesta.error);
    return respuesta.data as T;
  }

  /** Tras un «no» de Storage a una subida. La misma política dice que no por tres motivos y
   * hay que separarlos: ya no tengo papel para escribir, el medio lo adjuntó otra cuenta (solo
   * ella sube su archivo), o el cuaderno ha llegado a su tope. */
  async function porQueNo(cuaderno: string, hash: string, mensaje: string): Promise<ErrorRemoto> {
    try {
      const rol = await rpc<string | null>('rol_en', { p_cuaderno: cuaderno });
      if (rol !== 'propietario' && rol !== 'editor') return new ErrorRemoto('permiso', mensaje);
      const mio = await rpc<boolean>('adjunto_mio', { p_cuaderno: cuaderno, p_hash: hash });
      if (!mio) return new ErrorRemoto('ajeno', 'ese medio lo adjuntó otra cuenta');
      return new ErrorRemoto('cuota', 'el cuaderno ha llegado a su tope de almacenamiento en la nube');
    } catch {
      return new ErrorRemoto('permiso', mensaje);
    }
  }

  async function subirPorTus(nombre: string, a: ArchivoPreparado): Promise<void> {
    const { data } = await sb.auth.getSession();
    const token = data.session?.access_token;
    if (!token) throw new ErrorRemoto('permiso', 'no hay sesión');
    await new Promise<void>((ok, falla) => {
      // En Node (las pruebas) la biblioteca solo admite Buffer; en el navegador, Blob.
      const enNode = (globalThis as { Buffer?: { from(b: Uint8Array): unknown } }).Buffer;
      const fuente = (typeof window === 'undefined' && typeof self === 'undefined' && enNode
        ? enNode.from(a.bytes)
        : new Blob([new Uint8Array(a.bytes)], { type: a.formato })) as Blob;
      const subida = new tus.Upload(fuente, {
        endpoint: `${urlProyecto}/storage/v1/upload/resumable`,
        retryDelays: [0, 1500, 4000],
        headers: { authorization: `Bearer ${token}`, apikey: clave, 'x-upsert': 'false' },
        uploadDataDuringCreation: true,
        removeFingerprintOnSuccess: true,
        chunkSize: TROZO_TUS,
        metadata: { bucketName: CUBO, objectName: nombre, contentType: a.formato, cacheControl: '3600' },
        ...(opciones.almacenTus ? { urlStorage: opciones.almacenTus } : {}),
        // La huella es el nombre del objeto: el mismo medio reanuda su propia subida aunque la
        // aplicación se haya cerrado entre medias.
        fingerprint: async () => `cdc-tus-${nombre}`,
        onError: (error) => falla(error),
        onSuccess: () => ok(),
      });
      void subida.findPreviousUploads().then((previas) => {
        if (previas.length > 0) subida.resumeFromPreviousUpload(previas[0]);
        subida.start();
      }, falla);
    });
  }

  return {
    async cursores(cuaderno): Promise<Cursor[]> {
      const filas = await rpc<{ dispositivo_id: string; seq: number; propio: boolean }[]>('cursores', { p_cuaderno: cuaderno });
      return (filas ?? []).map((f) => ({ dispositivo_id: f.dispositivo_id, seq: Number(f.seq), propio: f.propio }));
    },

    async bajar(cuaderno, dispositivo, desdeSeq, limite): Promise<SucesoSubible[]> {
      const { data, error } = await sb
        .from('suceso')
        .select('suceso_id,cuaderno_id,dispositivo_id,hlc,seq,registrado_en,tipo,tipo_version,sujeto_tipo,sujeto_id,carga,carga_sha256,anterior_sha256,redactado,original_sha256')
        .eq('cuaderno_id', cuaderno)
        .eq('dispositivo_id', dispositivo)
        .gt('seq', desdeSeq)
        .order('seq', { ascending: true })
        .limit(limite);
      if (error) throw clasificar(error);
      return (data ?? []).map((f) => ({ ...f, seq: Number(f.seq), tipo_version: Number(f.tipo_version) })) as SucesoSubible[];
    },

    subir: (cuaderno, lote) => rpc('subir_sucesos', { p_cuaderno: cuaderno, p_lote: lote }),

    redactarSubido: (cuaderno, s) =>
      rpc('redactar_suceso', { p_cuaderno: cuaderno, p_suceso: s.suceso_id, p_carga: s.carga, p_sha256: s.carga_sha256 }),

    async objetos(cuaderno): Promise<ObjetoRemoto[]> {
      const salida: ObjetoRemoto[] = [];
      for (let desde = 0; ; desde += 1000) {
        const { data, error } = await sb
          .from('objeto')
          .select('hash,clase,sha256_subido,bytes,formato')
          .eq('cuaderno_id', cuaderno)
          .order('hash')
          .range(desde, desde + 999);
        if (error) throw clasificar(error);
        salida.push(...((data ?? []) as ObjetoRemoto[]).map((o) => ({ ...o, bytes: Number(o.bytes) })));
        if (!data || data.length < 1000) return salida;
      }
    },

    async subirArchivo(cuaderno, hash, clase, a): Promise<ArchivoPreparado> {
      const nombre = ruta(cuaderno, clase, hash);
      try {
        if (a.bytes.length >= UMBRAL_TUS) await subirPorTus(nombre, a);
        else {
          const { error } = await sb.storage
            .from(CUBO)
            .upload(nombre, new Blob([new Uint8Array(a.bytes)], { type: a.formato }), { contentType: a.formato, upsert: false });
          if (error) throw error;
        }
        return a;
      } catch (error) {
        const e = error as ErrorPg & { originalResponse?: { getStatus(): number } };
        const mensaje = e.message ?? String(error);
        const estado = Number(e.status ?? e.statusCode ?? e.originalResponse?.getStatus?.() ?? 0);
        if (estado === 409 || /already exists|Duplicate/i.test(mensaje)) {
          // Ya había un archivo con ese nombre: una subida anterior que llegó sin que nos
          // enterásemos. No se puede pisar, así que lo que se anota es lo que hay: se baja y se
          // devuelve, para que el tamaño y la huella que se registren sean los de verdad. Solo
          // puede haberlo puesto esta misma cuenta (el servidor no deja subir el archivo de un
          // medio a quien no lo adjuntó), aunque sus bytes no sean idénticos a los de ahora
          // —una miniatura hecha en otro navegador, por ejemplo.
          const { data, error: fallo } = await sb.storage.from(CUBO).download(nombre);
          if (fallo || !data) throw clasificar(fallo ?? new Error('el archivo existe y no se deja leer'));
          return { bytes: new Uint8Array(await data.arrayBuffer()), formato: a.formato, saneado: a.saneado };
        }
        if (estado === 413 || /exceeded the maximum|too large/i.test(mensaje)) {
          throw new ErrorRemoto('otro', 'el archivo pasa del tamaño que admite el cubo');
        }
        if (estado === 403 || /row-level security|Unauthorized/i.test(mensaje)) throw await porQueNo(cuaderno, hash, mensaje);
        throw clasificar(error);
      }
    },

    async paraRedactar(cuaderno, tipos, sujetos) {
      const salida: CandidatoRedaccion[] = [];
      // De 500 en 500 sujetos, y cada tanda por clave (para_redactar, migración 20261221000004).
      const tandas = sujetos === null ? [null] : Array.from({ length: Math.ceil(sujetos.length / 500) }, (_, i) => sujetos.slice(i * 500, i * 500 + 500));
      for (const tanda of tandas) {
        let despues: string | null = null;
        for (;;) {
          const filas: CandidatoRedaccion[] = await rpc('para_redactar', { p_cuaderno: cuaderno, p_tipos: tipos, p_sujetos: tanda, p_despues: despues, p_limite: 1000 });
          salida.push(...filas.map((f) => ({ ...f, seq: Number(f.seq) })));
          if (filas.length < 1000) break;
          despues = filas[filas.length - 1].suceso_id;
        }
      }
      return salida;
    },

    async declaraciones(cuaderno): Promise<Declaracion[]> {
      const salida: Declaracion[] = [];
      let despues: string | null = null;
      for (;;) {
        const filas: Declaracion[] = await rpc('declaraciones_redaccion', { p_cuaderno: cuaderno, p_despues: despues, p_limite: 1000 });
        salida.push(...filas);
        if (filas.length < 1000) break;
        despues = filas[filas.length - 1].suceso_id;
      }
      return salida;
    },

    async porId(cuaderno, ids): Promise<SucesoSubible[]> {
      if (!ids.length) return [];
      const { data, error } = await sb
        .from('suceso')
        .select('suceso_id,cuaderno_id,dispositivo_id,hlc,seq,registrado_en,tipo,tipo_version,sujeto_tipo,sujeto_id,carga,carga_sha256,anterior_sha256,redactado,original_sha256')
        .eq('cuaderno_id', cuaderno)
        .in('suceso_id', [...ids]);
      if (error) throw clasificar(error);
      return (data ?? []).map((f) => ({ ...f, seq: Number(f.seq), tipo_version: Number(f.tipo_version) })) as SucesoSubible[];
    },

    async retirarArchivo(cuaderno, hash): Promise<void> {
      const rutas = [ruta(cuaderno, 'original', hash), ruta(cuaderno, 'mini', hash)];
      const { error } = await sb.storage.from(CUBO).remove(rutas);
      if (error) throw clasificar(error);
      await rpc('olvidar_objeto', { p_cuaderno: cuaderno, p_hash: hash });
    },

    registrarObjeto: (cuaderno, hash, clase, sha256, a) =>
      rpc('registrar_objeto', {
        p_cuaderno: cuaderno,
        p_hash: hash,
        p_clase: clase,
        p_sha256_subido: sha256,
        p_bytes: a.bytes.length,
        p_formato: a.formato,
        p_saneado: a.saneado,
      }),

    anotarConflicto: (cuaderno, c: Conflicto) =>
      rpc('anotar_conflicto', {
        p_cuaderno: cuaderno,
        p_sujeto_tipo: c.sujeto_tipo,
        p_sujeto_id: c.sujeto_id,
        p_campo: c.campo,
        p_suceso_a: c.suceso_a,
        p_suceso_b: c.suceso_b,
      }),

    async bajarArchivo(cuaderno, hash, clase): Promise<Blob> {
      const { data, error } = await sb.storage.from(CUBO).download(ruta(cuaderno, clase, hash));
      if (error || !data) throw clasificar(error ?? new Error('sin datos'));
      return data;
    },
  };
}
