// La cuenta y el vínculo de este cuaderno con la nube.
//
// **Sin configuración no hay nube, y no pasa nada.** La dirección del proyecto y su clave
// publicable entran al construir (`VITE_SUPABASE_URL`, `VITE_SUPABASE_CLAVE_PUBLICABLE`). Si
// faltan, la aplicación es la de siempre: local, sin cuenta. Son las dos únicas cosas del
// servidor que van en el cliente, y las dos son públicas por diseño; lo que protege los datos
// son las reglas del servidor, no que nadie conozca esta clave.
//
// **El vínculo es una decisión explícita por cuaderno y por aparato.** Entrar con una cuenta no
// sube nada. Lo que sube es activar la sincronización de un cuaderno, después de ver qué va a
// salir. El vínculo guarda con qué cuenta se hizo: si en este aparato entra otra cuenta, ese
// cuaderno no se sincroniza con ella ni se le ofrece.
//
// El cliente de Supabase se carga solo cuando hace falta (`import()` dinámico): quien usa el
// cuaderno sin cuenta no baja ni ejecuta ese código.

import type { Session, SupabaseClient } from '@supabase/supabase-js';

import { clave } from '../perfil.ts';
import type { Rol } from './motor.ts';
import { ALCANCE_POR_DEFECTO } from './redaccion.ts';
import type { Alcance } from './redaccion.ts';

export interface Configuracion {
  readonly url: string;
  readonly clave: string;
}

/** La configuración de la nube, o `null` si esta edición no la trae. */
export function configuracion(): Configuracion | null {
  const url = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim();
  const publicable = (import.meta.env.VITE_SUPABASE_CLAVE_PUBLICABLE as string | undefined)?.trim();
  if (!url || !publicable) return null;
  // Una clave privilegiada aquí sería regalar la base entera. Si alguien la pone por error en
  // la variable equivocada, la aplicación se niega a usarla en vez de publicarla en silencio.
  if (/^sb_secret_/.test(publicable) || esClaveDeServicio(publicable)) {
    console.error('La clave de Supabase configurada es privilegiada. No se usa: pon la publicable.');
    return null;
  }
  return { url: url.replace(/\/+$/, ''), clave: publicable };
}

function esClaveDeServicio(jwt: string): boolean {
  const partes = jwt.split('.');
  if (partes.length !== 3) return false;
  try {
    const cuerpo = JSON.parse(atob(partes[1].replace(/-/g, '+').replace(/_/g, '/'))) as { role?: string };
    return cuerpo.role === 'service_role';
  } catch {
    return false;
  }
}

/** Lo que se espera a una petición. Holgado: una foto de 5 MB por una red mala tarda. */
export const PLAZO_PETICION_MS = 90_000;

let cliente: Promise<SupabaseClient> | null = null;

export function supabase(): Promise<SupabaseClient> {
  const c = configuracion();
  if (!c) return Promise.reject(new Error('esta edición no tiene nube configurada'));
  cliente ??= import('@supabase/supabase-js').then(({ createClient }) =>
    createClient(c.url, c.clave, {
      // Una conexión que ni responde ni falla —cobertura al límite, un portal cautivo— dejaría
      // la petición esperando para siempre y, con ella, el ciclo de sincronización entero. Toda
      // petición tiene un plazo; al vencer cuenta como «sin red» y se reintenta en otro ciclo.
      global: {
        fetch: (entrada: RequestInfo | URL, opciones?: RequestInit) =>
          fetch(entrada, { ...opciones, signal: opciones?.signal ?? AbortSignal.timeout(PLAZO_PETICION_MS) }),
      },
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        // La entrada preferida es el código tecleado. Pero el correo de serie de Supabase, en el
        // plan gratuito, no deja poner plantilla propia y manda un enlace: al abrirlo en este
        // mismo navegador vuelve aquí con la sesión en la dirección, y hay que leerla.
        detectSessionInUrl: true,
        storageKey: 'cdc.sesion',
      },
    }),
  );
  return cliente;
}

export async function sesion(): Promise<Session | null> {
  if (!configuracion()) return null;
  const sb = await supabase();
  return (await sb.auth.getSession()).data.session;
}

/** Pide el código al correo. No crea cuentas: quien no está dado de alta no recibe nada, y la
 * respuesta es la misma en los dos casos para no decir qué correos tienen cuenta. */
export async function pedirCodigo(correo: string): Promise<void> {
  const sb = await supabase();
  const { error } = await sb.auth.signInWithOtp({
    email: correo.trim().toLowerCase(),
    // A dónde vuelve el enlace del correo, si el correo trae enlace: a esta misma aplicación.
    options: { shouldCreateUser: false, emailRedirectTo: new URL(import.meta.env.BASE_URL, location.origin).href },
  });
  if (error && !/signups? not allowed|not found|invalid/i.test(error.message)) {
    throw new Error(/rate|seconds|security purposes/i.test(error.message) ? 'Espera medio minuto antes de pedir otro código.' : error.message);
  }
}

export async function canjearCodigo(correo: string, codigo: string): Promise<Session> {
  const sb = await supabase();
  const { data, error } = await sb.auth.verifyOtp({
    email: correo.trim().toLowerCase(),
    token: codigo.replace(/\s+/g, ''),
    type: 'email',
  });
  if (error || !data.session) throw new Error('El código no vale o ha caducado. Pide otro.');
  return data.session;
}

/** Cierra la sesión en este navegador (todas sus pestañas: comparten almacenamiento). No borra
 * el cuaderno del aparato ni lo desvincula: al volver a entrar con la misma cuenta, sigue. */
export async function salir(): Promise<void> {
  const sb = await supabase();
  await sb.auth.signOut({ scope: 'local' });
}

/** Cierra la sesión en **todos los demás** aparatos de esta cuenta y la deja abierta aquí. Es
 * lo que hay que hacer al perder un teléfono: su sesión deja de poder renovarse. El permiso que
 * ya tuviera en la mano dura lo que le quede de vida (como mucho `jwt_expiry`, una hora), y sus
 * apuntes sin subir se quedan en él; los ya subidos no los pierde nadie. */
export async function salirEnLosDemas(): Promise<void> {
  const sb = await supabase();
  const { error } = await sb.auth.signOut({ scope: 'others' });
  if (error) throw new Error(error.message);
}

/** Avisa cuando cambia la sesión, también si el cambio viene de otra pestaña. */
export async function alCambiarSesion(avisar: (s: Session | null) => void): Promise<() => void> {
  const sb = await supabase();
  const { data } = sb.auth.onAuthStateChange((_suceso, s) => avisar(s));
  return () => data.subscription.unsubscribe();
}

// --- El vínculo --------------------------------------------------------------------------

export interface Vinculo {
  /** La cuenta con la que se activó. Otra cuenta no hereda este vínculo. */
  readonly usuario: string;
  readonly correo: string;
  readonly cuaderno: string;
  readonly rol: Rol;
  readonly alcance: Alcance;
  readonly activadoEn: string;
  readonly ultimaVez?: string;
}

const CLAVE_VINCULO = () => clave('cdc.nube');

export function vinculo(): Vinculo | null {
  try {
    const v = JSON.parse(localStorage.getItem(CLAVE_VINCULO()) ?? 'null') as Vinculo | null;
    if (!v || typeof v.usuario !== 'string' || typeof v.cuaderno !== 'string') return null;
    return { ...v, alcance: { ...ALCANCE_POR_DEFECTO, ...v.alcance } };
  } catch {
    return null;
  }
}

export function guardarVinculo(v: Vinculo): void {
  localStorage.setItem(CLAVE_VINCULO(), JSON.stringify(v));
}

/** Deja de sincronizar este cuaderno en este aparato. No borra nada: ni aquí ni en la nube. */
export function desvincular(): void {
  localStorage.removeItem(CLAVE_VINCULO());
}
