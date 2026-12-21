// Apoyo de las pruebas contra la pila local de Supabase (`npm run prueba:sinc`).
//
// Todo ficticio: las cuentas son `*@prueba.invalid`, creadas y borradas aquí. Las claves salen de
// `supabase status` en el momento —son las de la pila local, no hay otras— y no se escriben en
// ningún fichero. La clave privilegiada solo se usa para lo que en un proyecto de verdad hace el
// titular desde el panel: invitar una cuenta y, en dos pruebas, mover un tope o una fecha.

import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';

import { createClient } from '@supabase/supabase-js';
import type { SupabaseClient } from '@supabase/supabase-js';

import { prepararArchivo } from '../../cliente/src/sinc/archivos.ts';
import { conciliarRedaccion } from '../../cliente/src/sinc/redaccion.ts';
import { remotoSupabase } from '../../cliente/src/sinc/remoto.ts';
import type { Local, Remoto } from '../../cliente/src/sinc/motor.ts';
import { Almacen } from '../../nucleo/registro-ts/almacen.ts';
import type { Escritor } from '../../nucleo/registro-ts/escritor.ts';
import { Reloj } from '../../nucleo/registro-ts/hlc.ts';
import { abrirSqliteNode } from '../../nucleo/registro-ts/sqlite-node.ts';
import type { Suceso } from '../../nucleo/registro-ts/suceso.ts';

export interface Entorno {
  readonly url: string;
  readonly publicable: string;
  readonly privilegiada: string;
  readonly correo: string;
}

let entornoCache: Entorno | null = null;

export function entorno(): Entorno {
  if (entornoCache) return entornoCache;
  let bruto: string;
  try {
    bruto = execFileSync('npx', ['--no-install', 'supabase', 'status', '-o', 'json'], {
      encoding: 'utf8',
      shell: process.platform === 'win32',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    throw new Error('la pila local de Supabase no está arrancada: `npx supabase start` (docs/sincronizacion/desarrollo.md)');
  }
  const e = JSON.parse(bruto.slice(bruto.indexOf('{'))) as Record<string, string>;
  if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(e.API_URL)) {
    // Estas pruebas crean y borran cuentas: nunca contra algo que no sea la pila local.
    throw new Error(`las pruebas solo corren contra la pila local, no contra ${e.API_URL}`);
  }
  entornoCache = {
    url: e.API_URL,
    publicable: e.PUBLISHABLE_KEY ?? e.ANON_KEY,
    privilegiada: e.SECRET_KEY ?? e.SERVICE_ROLE_KEY,
    correo: e.MAILPIT_URL,
  };
  return entornoCache;
}

export function administrador(): SupabaseClient {
  const e = entorno();
  return createClient(e.url, e.privilegiada, { auth: { persistSession: false, autoRefreshToken: false } });
}

export async function codigoDelCorreo(correo: string): Promise<string> {
  const e = entorno();
  for (let intento = 0; intento < 40; intento += 1) {
    const lista = (await (await fetch(`${e.correo}/api/v1/search?query=${encodeURIComponent(`to:${correo}`)}`)).json()) as {
      messages: { ID: string }[];
    };
    if (lista.messages?.length) {
      const mensaje = (await (await fetch(`${e.correo}/api/v1/message/${lista.messages[0].ID}`)).json()) as { Text: string };
      const codigo = /\b(\d{8})\b/.exec(mensaje.Text);
      if (codigo) {
        await fetch(`${e.correo}/api/v1/messages`, { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ IDs: lista.messages.map((m) => m.ID) }) });
        return codigo[1];
      }
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`no llegó el código de acceso de ${correo}`);
}

export interface Persona {
  readonly correo: string;
  readonly id: string;
  readonly sb: SupabaseClient;
  readonly remoto: ReturnType<typeof remotoSupabase>;
}

/** Una sesión nueva por el camino de verdad: pedir el código, leerlo del correo, canjearlo. */
export async function entrar(correo: string): Promise<SupabaseClient> {
  const e = entorno();
  const sb = createClient(e.url, e.publicable, { auth: { persistSession: false, autoRefreshToken: false } });
  const pedido = await sb.auth.signInWithOtp({ email: correo, options: { shouldCreateUser: false } });
  if (pedido.error) throw pedido.error;
  const canje = await sb.auth.verifyOtp({ email: correo, token: await codigoDelCorreo(correo), type: 'email' });
  if (canje.error) throw canje.error;
  return sb;
}

const tusEnMemoria = () => {
  const guardado = new Map<string, unknown>();
  return {
    findAllUploads: async () => [...guardado.values()] as never[],
    findUploadsByFingerprint: async (huella: string) => [...guardado.entries()].filter(([k]) => k.startsWith(huella)).map(([, v]) => v) as never[],
    removeUpload: async (clave: string) => void guardado.delete(clave),
    addUpload: async (huella: string, subida: unknown) => {
      const clave = `${huella}::${guardado.size}`;
      guardado.set(clave, { ...(subida as object), urlStorageKey: clave });
      return clave;
    },
  };
};

/** Una cuenta ficticia invitada por el titular, con la sesión abierta. */
export async function persona(nombre: string): Promise<Persona> {
  const correo = `${nombre}-${randomUUID().slice(0, 8)}@prueba.invalid`;
  const alta = await administrador().auth.admin.createUser({ email: correo, email_confirm: true });
  if (alta.error || !alta.data.user) throw alta.error ?? new Error('sin usuario');
  const sb = await entrar(correo);
  const e = entorno();
  return { correo, id: alta.data.user.id, sb, remoto: remotoSupabase(sb, e.url, e.publicable, { almacenTus: tusEnMemoria() }) };
}

export async function despedir(...personas: Persona[]): Promise<void> {
  const admin = administrador();
  for (const p of personas) {
    // Sus cuadernos y archivos primero: la cuenta no se borra con cosas a su nombre.
    const { data: suyos } = await admin.from('cuaderno').select('cuaderno_id').eq('propietario', p.id);
    for (const c of suyos ?? []) await vaciarCuaderno(admin, c.cuaderno_id);
    await admin.from('cuaderno').delete().eq('propietario', p.id);
    await admin.from('suceso').delete().eq('autor', p.id);
    await admin.from('objeto').delete().eq('subido_por', p.id);
    await admin.auth.admin.deleteUser(p.id);
  }
}

export async function vaciarCuaderno(sb: SupabaseClient, cuaderno: string): Promise<number> {
  let borrados = 0;
  for (const clase of ['original', 'mini']) {
    for (;;) {
      const { data } = await sb.storage.from('medios').list(`${cuaderno}/${clase}`, { limit: 100 });
      if (!data?.length) break;
      const { data: quitados, error } = await sb.storage.from('medios').remove(data.map((o) => `${cuaderno}/${clase}/${o.name}`));
      if (error) throw error;
      if (!quitados?.length) throw new Error('no se dejan borrar los archivos');
      borrados += quitados.length;
    }
  }
  return borrados;
}

// --- Un aparato de mentira ------------------------------------------------------------------

export interface Aparato {
  readonly cuaderno: string;
  readonly dispositivo: string;
  readonly almacen: Almacen;
  readonly medios: Map<string, Blob>;
  readonly local: Local;
  escribir(tipo: string, sujeto: string, carga: Record<string, unknown>): Promise<Suceso>;
  adjuntar(ocurrencia: string, blob: Blob, tipo: 'StillImage' | 'Sound', exif?: Record<string, unknown>): Promise<string>;
}

async function sha256(b: ArrayBuffer): Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', b))).map((x) => x.toString(16).padStart(2, '0')).join('');
}

/** Un almacén en memoria con su escritor: lo mismo que hay en el teléfono, sin teléfono. */
export async function aparato(cuaderno: string, dispositivo: string): Promise<Aparato> {
  // Como el del teléfono (cliente/src/almacen/worker.ts), con el mismo conciliador.
  const almacen = await Almacen.abrir(await abrirSqliteNode(), { conciliador: conciliarRedaccion });
  const medios = new Map<string, Blob>();
  let escritor: Escritor | null = null;
  const local: Local = {
    cursor: (d) => almacen.cursor(d),
    desde: (d, s, l) => almacen.desde(d, s, l),
    dispositivos: () => almacen.dispositivos(),
    porRevisar: (d) => almacen.porRevisar(d),
    // Como el trabajador del teléfono: lo que baja adelanta el reloj del escritor (Fable, I4).
    anadir: async (s, o) => {
      const informe = await almacen.anadir(s, o);
      const ahora = Date.now();
      const maximo = s.reduce<string | null>(
        (m, x) => (Reloj.adelantada(x.hlc, ahora) || (m !== null && x.hlc <= m) ? m : x.hlc),
        null,
      );
      if (escritor && maximo) escritor.reloj.recibir(maximo, ahora);
      return informe;
    },
    filas: (t) => almacen.filas(t),
    medio: async (h) => medios.get(h) ?? null,
    // Sin lienzo en Node: la miniatura es un JPEG mínimo de mentira, del tamaño de una de verdad.
    preparar: (b, t, f) => prepararArchivo(b, t, f, async () => jpegFicticio(40_000, 7)),
  };
  const aparatoNuevo: Aparato = {
    cuaderno,
    dispositivo,
    almacen,
    medios,
    local,
    async escribir(tipo, sujeto, carga) {
      escritor ??= await almacen.escritor(cuaderno, dispositivo);
      const s = await escritor.escribir(tipo, sujeto, carga);
      await almacen.anadir([s], { verificar: false });
      return s;
    },
    async adjuntar(ocurrencia, blob, tipo, exif) {
      const hash = await sha256(await blob.arrayBuffer());
      medios.set(hash, blob);
      await aparatoNuevo.escribir('medio.adjuntado', randomUUID(), {
        'dwc:occurrenceID': ocurrencia,
        'dc:type': tipo,
        'dcterms:format': blob.type,
        'cdc:hashSha256': hash,
        'cdc:bytes': blob.size,
        'dcterms:created': '2026-12-20T10:00:00.000Z',
        ...(exif ? { 'cdc:exif': exif } : {}),
      });
      return hash;
    },
  };
  return aparatoNuevo;
}

/** Un JPEG con estructura de verdad —cabecera JFIF, un bloque EXIF con «GPS» dentro, datos— y
 * del tamaño que se pida. No es una imagen que se pueda ver; es un fichero que el saneado
 * recorre como recorrería una foto, que es lo que aquí se prueba. */
export function jpegFicticio(bytes: number, semilla: number, conExif = false): Uint8Array {
  const jfif = [0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00];
  const textoExif = new TextEncoder().encode('Exif\0\0GPSLatitude=43.2012;GPSLongitude=-3.8312;Make=TelefonoFicticio');
  const exif = conExif ? [0xff, 0xe1, ((textoExif.length + 2) >> 8) & 0xff, (textoExif.length + 2) & 0xff, ...textoExif] : [];
  const cabecera = [0xff, 0xd8, ...jfif, ...exif, 0xff, 0xda, 0x00, 0x02];
  const salida = new Uint8Array(Math.max(bytes, cabecera.length + 2));
  salida.set(cabecera, 0);
  let x = semilla * 2654435761;
  for (let i = cabecera.length; i < salida.length - 2; i += 1) {
    x = (x * 1103515245 + 12345) >>> 0;
    const b = (x >>> 16) & 0xff;
    salida[i] = b === 0xff ? 0xfe : b;
  }
  salida[salida.length - 2] = 0xff;
  salida[salida.length - 1] = 0xd9;
  return salida;
}

/** Un WAV de `segundos` a 48 kHz, mono, 16 bits: lo que graba `audio.ts`. */
export function wavFicticio(segundos: number, semilla: number): Uint8Array {
  const muestras = Math.round(segundos * 48000);
  const salida = new Uint8Array(44 + muestras * 2);
  const v = new DataView(salida.buffer);
  const poner = (i: number, t: string) => [...t].forEach((c, k) => v.setUint8(i + k, c.charCodeAt(0)));
  poner(0, 'RIFF');
  v.setUint32(4, 36 + muestras * 2, true);
  poner(8, 'WAVE');
  poner(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, 48000, true);
  v.setUint32(28, 96000, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  poner(36, 'data');
  v.setUint32(40, muestras * 2, true);
  let x = semilla;
  for (let i = 0; i < muestras; i += 1) {
    x = (x * 1103515245 + 12345) >>> 0;
    v.setInt16(44 + i * 2, ((x >>> 16) & 0x3fff) - 0x2000, true);
  }
  return salida;
}

export const id = () => randomUUID();

/** Un remoto que falla a propósito, para ensayar cortes. */
export function conFallo(remoto: Remoto, metodo: keyof Remoto, veces: number, error: Error): Remoto {
  let quedan = veces;
  return new Proxy(remoto, {
    get(objetivo, propiedad) {
      const original = objetivo[propiedad as keyof Remoto] as (...a: unknown[]) => unknown;
      if (propiedad !== metodo) return original;
      return (...args: unknown[]) => {
        if (quedan > 0) {
          quedan -= 1;
          return Promise.reject(error);
        }
        return original.apply(objetivo, args);
      };
    },
  });
}
