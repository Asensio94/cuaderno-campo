// La sincronización, del lado del navegador: junta el motor (motor.ts) con el almacén del
// cuaderno, los ficheros de OPFS y la sesión, y decide cuándo correr.
//
// Corre sola al arrancar, al volver la red y cada pocos minutos con la aplicación a la vista; y
// cuando se le pide. Nunca a la vez dos veces, y nunca si el cuaderno no está vinculado o la
// sesión es de otra cuenta que la del vínculo.
//
// **Los archivos que bajan.** Lo que hay en la nube de una foto no son los bytes que capturó el
// teléfono: va sin metadatos (metadatos.ts). Por eso no se guardan en `medios/`, donde cada
// fichero se llama como su hash y la copia de seguridad lo comprueba; van a una caché aparte
// (`nube/`), que se puede borrar y volver a traer. Las miniaturas bajan siempre; el original,
// cuando se abre la observación.

import { almacen, cuadernoId, dispositivoId } from '../campo.ts';
import { carpeta } from '../ficheros.ts';
import { leer } from '../medios.ts';
import { directorio } from '../perfil.ts';
import { miniaturaEnLienzo, prepararArchivo } from './archivos.ts';
import { sincronizar } from './motor.ts';
import type { Local, Resultado, Rol } from './motor.ts';
import { remotoSupabase } from './remoto.ts';
import { configuracion, guardarVinculo, sesion, supabase, vinculo } from './sesion.ts';

export type Estado =
  | { readonly fase: 'sin_nube' }
  | { readonly fase: 'sin_sesion' }
  | { readonly fase: 'sin_vinculo' }
  | { readonly fase: 'otra_cuenta'; readonly correo: string }
  | { readonly fase: 'sin_red' }
  | { readonly fase: 'en_curso'; readonly paso: string }
  | { readonly fase: 'al_dia'; readonly cuando: string; readonly resultado: Resultado }
  | { readonly fase: 'cortada'; readonly motivo: string; readonly clase: string; readonly resultado?: Resultado };

let estadoActual: Estado = { fase: 'sin_vinculo' };
const oyentes = new Set<(e: Estado) => void>();
const alBajar = new Set<() => void>();

function poner(e: Estado): void {
  estadoActual = e;
  for (const o of oyentes) o(e);
}

export const estado = (): Estado => estadoActual;

export function escuchar(o: (e: Estado) => void): () => void {
  oyentes.add(o);
  return () => oyentes.delete(o);
}

/** Avisa cuando un ciclo ha traído algo: la pantalla recarga lo que enseña. */
export function alRecibir(o: () => void): () => void {
  alBajar.add(o);
  return () => alBajar.delete(o);
}

const local: Local = {
  cursor: (d) => almacen.cursor(d),
  desde: (d, s, l) => almacen.desde(d, s, l),
  dispositivos: () => almacen.dispositivos(),
  anadir: (s, o) => almacen.anadir(s, o),
  filas: (t) => almacen.filas(t),
  medio: (h) => leer(h),
  preparar: (b, t, f) => prepararArchivo(b, t, f, miniaturaEnLienzo),
};

export const almacenLocal = (): Local => local;

async function remoto() {
  const c = configuracion();
  if (!c) throw new Error('esta edición no tiene nube configurada');
  return remotoSupabase(await supabase(), c.url, c.clave);
}

let enCurso: Promise<Estado> | null = null;

const MENSAJES: Record<string, string> = {
  permiso: 'La nube ha dicho que no: tu acceso a este cuaderno ha cambiado o la sesión ha caducado.',
  ajeno: 'Hay un archivo que adjuntó otra cuenta; lo sube ella.',
  cuota: 'El cuaderno ha llegado a su tope de almacenamiento en la nube. Lo apuntado sigue en este aparato.',
  red: 'Sin conexión con la nube. Se reintentará sola.',
  hueco: 'La nube y este aparato no cuadran; se reintentará.',
  otro: 'La nube ha devuelto un error.',
};

/** Si un ciclo lleva este tiempo sin dar un paso, se da por colgado: se deja de esperar y el
 * siguiente puede empezar. Es la segunda red, por debajo del plazo de cada petición: cubre lo
 * que no pasa por él, como un trozo de una subida reanudable que no llega nunca. */
const SIN_AVANCE_MS = 150_000;
let ultimoPaso = 0;

/** Un ciclo. Devuelve el estado en que queda; no lanza por fallos de red o de permiso. */
export function sincronizarAhora(): Promise<Estado> {
  if (enCurso) return enCurso;
  ultimoPaso = Date.now();
  const este: Promise<Estado> = new Promise<Estado>((resolver) => {
    const vigia = setInterval(() => {
      if (Date.now() - ultimoPaso < SIN_AVANCE_MS) return;
      clearInterval(vigia);
      if (enCurso === este) enCurso = null;
      const e: Estado = { fase: 'cortada', clase: 'red', motivo: MENSAJES.red };
      poner(e);
      resolver(e);
    }, 5000);
    void ciclo().then(
      (e) => {
        clearInterval(vigia);
        if (enCurso === este) enCurso = null;
        resolver(e);
      },
      (error: unknown) => {
        clearInterval(vigia);
        if (enCurso === este) enCurso = null;
        const e: Estado = { fase: 'cortada', clase: 'otro', motivo: error instanceof Error ? error.message : String(error) };
        poner(e);
        resolver(e);
      },
    );
  });
  enCurso = este;
  return este;
}

async function ciclo(): Promise<Estado> {
  const fin = (e: Estado) => {
    poner(e);
    return e;
  };
  if (!configuracion()) return fin({ fase: 'sin_nube' });
  const v = vinculo();
  const s = await sesion().catch(() => null);
  if (!s) return fin({ fase: 'sin_sesion' });
  if (!v) return fin({ fase: 'sin_vinculo' });
  // El cuaderno se vinculó con otra cuenta: con esta no se toca.
  if (v.usuario !== s.user.id) return fin({ fase: 'otra_cuenta', correo: v.correo });
  const cuaderno = cuadernoId();
  const dispositivo = dispositivoId();
  if (!cuaderno || !dispositivo || cuaderno !== v.cuaderno) return fin({ fase: 'sin_vinculo' });
  if (!navigator.onLine) return fin({ fase: 'sin_red' });

  poner({ fase: 'en_curso', paso: 'empezando' });
  try {
    const r = await remoto();
    // El papel se pregunta en cada ciclo: es lo que hace que una revocación o un cambio de
    // lectora a editora se note sin tocar nada aquí.
    const sb = await supabase();
    const { data: rol, error } = await sb.rpc('rol_en', { p_cuaderno: cuaderno });
    if (error) throw error;
    if (!rol) {
      return fin({ fase: 'cortada', clase: 'permiso', motivo: 'Ya no tienes acceso a este cuaderno en la nube. Lo que hay en este aparato se queda.' });
    }
    if (rol !== v.rol) guardarVinculo({ ...v, rol: rol as Rol });

    const usuario = s.user.id;
    // Un ciclo lanzado antes de que `arrancar` termine: la sesión vigente es esta.
    sesionVigente ??= usuario;
    const resultado = await sincronizar(local, r, {
      cuaderno,
      miDispositivo: dispositivo,
      rol: rol as Rol,
      alcance: v.alcance,
      avance: (paso) => {
        ultimoPaso = Date.now();
        poner({ fase: 'en_curso', paso });
      },
      // Si a mitad de ciclo la sesión cambia (se cerró en otra pestaña, entró otra cuenta), se para.
      seguir: () => sesionVigente === usuario,
    });
    if (resultado.bajados > 0 || resultado.reconstruida) for (const o of alBajar) o();
    await bajarMiniaturas(cuaderno).catch(() => undefined);
    if (resultado.corte) {
      return fin({ fase: 'cortada', clase: resultado.corte.clase, motivo: MENSAJES[resultado.corte.clase] ?? resultado.corte.mensaje, resultado });
    }
    const cuando = new Date().toISOString();
    const vigente = vinculo();
    if (vigente) guardarVinculo({ ...vigente, ultimaVez: cuando });
    return fin({ fase: 'al_dia', cuando, resultado });
  } catch (error) {
    // Los errores de Supabase son objetos con `message`, no siempre instancias de Error.
    const mensaje = error instanceof Error ? error.message : String((error as { message?: unknown })?.message ?? error);
    const sinRed = /Failed to fetch|NetworkError|fetch failed|timed out|timeout|aborted/i.test(mensaje);
    return fin({ fase: 'cortada', clase: sinRed ? 'red' : 'otro', motivo: sinRed ? MENSAJES.red : mensaje });
  }
}

// --- Cuándo corre ------------------------------------------------------------------------

let sesionVigente: string | null = null;
let arrancado = false;
const CADA_MS = 5 * 60 * 1000;

/** Pone la sincronización a correr sola. Se llama una vez, al arrancar la aplicación. Sin nube
 * configurada no hace nada. */
export function arrancar(): void {
  if (arrancado || !configuracion()) {
    if (!configuracion()) poner({ fase: 'sin_nube' });
    return;
  }
  arrancado = true;
  void (async () => {
    const sb = await supabase();
    sesionVigente = (await sb.auth.getSession()).data.session?.user.id ?? null;
    sb.auth.onAuthStateChange((_s, s) => {
      const antes = sesionVigente;
      sesionVigente = s?.user.id ?? null;
      // Al cerrar sesión (aquí o en otra pestaña) el estado lo dice en el acto.
      if (!sesionVigente) poner({ fase: 'sin_sesion' });
      else if (antes !== sesionVigente) void sincronizarAhora();
    });
    void sincronizarAhora();
  })();
  window.addEventListener('online', () => void sincronizarAhora());
  window.addEventListener('offline', () => {
    if (vinculo()) poner({ fase: 'sin_red' });
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void sincronizarAhora();
  });
  setInterval(() => {
    if (document.visibilityState === 'visible' && navigator.onLine) void sincronizarAhora();
  }, CADA_MS);
}

/** Tras apuntar algo: un ciclo dentro de unos segundos, para no subir a cada toque. */
let aplazada: ReturnType<typeof setTimeout> | null = null;
export function avisarDeCambio(): void {
  if (!vinculo() || !configuracion()) return;
  if (aplazada) clearTimeout(aplazada);
  aplazada = setTimeout(() => {
    aplazada = null;
    void sincronizarAhora();
  }, 8000);
}

// --- La caché de archivos de la nube -----------------------------------------------------

const dirNube = (clase: 'mini' | 'original') => carpeta(directorio(`nube-${clase}`));

async function sha256(b: ArrayBuffer): Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', b))).map((x) => x.toString(16).padStart(2, '0')).join('');
}

async function enCache(clase: 'mini' | 'original', hash: string): Promise<File | null> {
  try {
    return await (await (await dirNube(clase)).getFileHandle(hash)).getFile();
  } catch {
    return null;
  }
}

async function guardarEnCache(clase: 'mini' | 'original', hash: string, datos: ArrayBuffer): Promise<void> {
  const dir = await dirNube(clase);
  const manejador = await dir.getFileHandle(hash, { create: true });
  const flujo = await manejador.createWritable();
  await flujo.write(datos);
  await flujo.close();
}

/** Trae un archivo de la nube y lo comprueba contra el hash que el servidor anotó al subirlo.
 * Si no cuadra, no se guarda ni se enseña. */
async function traer(cuaderno: string, hash: string, clase: 'mini' | 'original', esperado: string): Promise<File | null> {
  const r = await remoto();
  const blob = await r.bajarArchivo(cuaderno, hash, clase);
  const datos = await blob.arrayBuffer();
  if ((await sha256(datos)) !== esperado) return null;
  await guardarEnCache(clase, hash, datos).catch(() => undefined);
  return new File([datos], hash, { type: blob.type });
}

async function bajarMiniaturas(cuaderno: string): Promise<void> {
  const r = await remoto();
  // Solo las de medios que siguen adjuntos: la de una foto retirada no se trae.
  const vivos = new Set(
    (await almacen.filas('proy_medio')).filter((m) => m['cdc:desadjuntado'] !== true).map((m) => String(m['cdc:hashSha256'])),
  );
  const minis = (await r.objetos(cuaderno)).filter((o) => o.clase === 'mini' && vivos.has(o.hash));
  for (const o of minis) {
    if ((await leer(o.hash)) !== null || (await enCache('mini', o.hash)) !== null) continue;
    await traer(cuaderno, o.hash, 'mini', o.sha256_subido).catch(() => null);
  }
}

export interface MedioVisible {
  readonly fichero: File;
  /** `local`: el fichero de este aparato. `nube`: el original bajado. `mini`: la miniatura. */
  readonly origen: 'local' | 'nube' | 'mini';
}

/** Lo mejor que hay en este aparato de un medio, sin red: el suyo, el original bajado o la
 * miniatura. */
export async function medioVisible(hash: string): Promise<MedioVisible | null> {
  const propio = await leer(hash);
  if (propio) return { fichero: propio, origen: 'local' };
  const original = await enCache('original', hash);
  if (original) return { fichero: original, origen: 'nube' };
  const mini = await enCache('mini', hash);
  return mini ? { fichero: mini, origen: 'mini' } : null;
}

/** Baja el original de un medio (al abrir la observación en el ordenador). */
export async function traerOriginal(hash: string): Promise<File | null> {
  const v = vinculo();
  if (!v || !navigator.onLine) return null;
  const r = await remoto();
  const o = (await r.objetos(v.cuaderno)).find((x) => x.hash === hash && x.clase === 'original');
  if (!o) return null;
  return traer(v.cuaderno, hash, 'original', o.sha256_subido);
}

/** Vacía la caché de archivos de la nube de este perfil. No toca `medios/`. */
export async function vaciarCache(): Promise<void> {
  const raiz = await navigator.storage.getDirectory();
  for (const clase of ['mini', 'original'] as const) {
    await raiz.removeEntry(directorio(`nube-${clase}`), { recursive: true }).catch(() => undefined);
  }
}
