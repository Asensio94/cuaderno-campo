// Diagnóstico previo de la sincronización: dice por nombre qué falta y dónde se configura.
//
//   node herramientas/diagnostico_nube.mjs            (lee cliente/.env.development.local y el entorno)
//
// No imprime el valor de ninguna clave, solo si está y de qué clase es. No necesita ninguna
// clave privilegiada: comprueba lo que comprobaría la aplicación, con la clave publicable.
// Sale con 0 si todo está, con 1 si falta algo.

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const entorno = { ...process.env };
for (const f of ['cliente/.env', 'cliente/.env.local', 'cliente/.env.development.local', 'cliente/.env.production', 'cliente/.env.production.local']) {
  const ruta = path.join(RAIZ, f);
  if (!existsSync(ruta)) continue;
  for (const linea of readFileSync(ruta, 'utf8').split('\n')) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(linea);
    if (m && !(m[1] in process.env)) entorno[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

const filas = [];
let faltas = 0;
const poner = (estado, nombre, detalle, donde) => {
  if (estado === 'FALTA') faltas += 1;
  filas.push({ estado, nombre, detalle, donde });
};

const url = entorno.VITE_SUPABASE_URL;
const clave = entorno.VITE_SUPABASE_CLAVE_PUBLICABLE;
const DONDE_ENV = 'cliente/.env.production.local (no se versiona) o variables del proceso de construcción';
const PANEL = 'panel de Supabase → Project Settings → API';

if (!url) poner('FALTA', 'VITE_SUPABASE_URL', 'la dirección del proyecto (https://<ref>.supabase.co)', `${DONDE_ENV}; el valor, en ${PANEL}`);
else if (!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(url) && !/^http:\/\/(127\.0\.0\.1|localhost):/.test(url)) poner('FALTA', 'VITE_SUPABASE_URL', 'no parece la dirección de un proyecto de Supabase', PANEL);
else poner('OK', 'VITE_SUPABASE_URL', /^http:/.test(url) ? 'pila local' : 'proyecto gestionado', '');

let privilegiada = false;
if (!clave) poner('FALTA', 'VITE_SUPABASE_CLAVE_PUBLICABLE', 'la clave publicable (sb_publishable_… o la «anon»)', `${DONDE_ENV}; el valor, en ${PANEL}`);
else {
  let rol = '';
  try { rol = JSON.parse(Buffer.from(clave.split('.')[1] ?? '', 'base64url').toString()).role ?? ''; } catch { /* no es un JWT */ }
  privilegiada = clave.startsWith('sb_secret_') || rol === 'service_role';
  if (privilegiada) poner('FALTA', 'VITE_SUPABASE_CLAVE_PUBLICABLE', 'ES UNA CLAVE PRIVILEGIADA: no puede ir en el cliente. Sustitúyela y rótala en el panel', PANEL);
  else poner('OK', 'VITE_SUPABASE_CLAVE_PUBLICABLE', clave.startsWith('sb_publishable_') ? 'publicable' : 'clave «anon»', '');
}
for (const nombre of Object.keys(entorno)) {
  if (/^VITE_.*(SECRET|SERVICE|PRIVAD|PASSWORD)/i.test(nombre)) poner('FALTA', nombre, 'una variable VITE_ acaba dentro del paquete público: quítala', DONDE_ENV);
}

if (url && clave && !privilegiada) {
  const cabeceras = { apikey: clave, authorization: `Bearer ${clave}`, 'content-type': 'application/json' };
  const pedir = async (ruta, opciones = {}) => {
    try {
      const r = await fetch(`${url.replace(/\/$/, '')}${ruta}`, { ...opciones, headers: { ...cabeceras, ...(opciones.headers ?? {}) } });
      return { estado: r.status, cuerpo: await r.text() };
    } catch (error) {
      return { estado: 0, cuerpo: String(error) };
    }
  };
  const MIGRACION = 'supabase/migrations/ → `npx supabase db push` (docs/sincronizacion/despliegue.md §2)';
  const AUTH = 'supabase/config.jsonc → `npx supabase config push`, o panel → Authentication';

  const salud = await pedir('/auth/v1/settings');
  if (salud.estado !== 200) poner('FALTA', 'proyecto accesible', `Auth responde ${salud.estado || 'sin conexión'}`, 'comprueba la dirección y que el proyecto no esté en pausa');
  else {
    poner('OK', 'proyecto accesible', '', '');
    const ajustes = JSON.parse(salud.cuerpo);
    if (ajustes.disable_signup === true) poner('OK', 'alta restringida a invitados', 'nadie se registra solo', '');
    else poner('FALTA', 'alta restringida a invitados', 'el registro libre está abierto', `${AUTH} → auth.enable_signup = false`);
    if (ajustes.external?.email === true) poner('OK', 'acceso por correo', '', '');
    else poner('FALTA', 'acceso por correo', 'el proveedor de correo está apagado', AUTH);
  }

  // Sin sesión, una función del esquema tiene que existir y negarse: 401/403, no 404.
  const funcion = await pedir('/rest/v1/rpc/cursores', { method: 'POST', body: JSON.stringify({ p_cuaderno: '00000000-0000-4000-8000-000000000000' }) });
  if (funcion.estado === 404) poner('FALTA', 'esquema de sincronización', 'las funciones no existen en este proyecto', MIGRACION);
  else if (funcion.estado === 401 || funcion.estado === 403) poner('OK', 'esquema de sincronización', 'presente, y cerrado a quien no tiene sesión', '');
  else poner('FALTA', 'esquema de sincronización', `respuesta inesperada (${funcion.estado}) sin sesión`, MIGRACION);

  const tabla = await pedir('/rest/v1/suceso?select=suceso_id&limit=1');
  if (tabla.estado === 200 && tabla.cuerpo.trim() !== '[]') poner('FALTA', 'filas cerradas a anónimos', '¡se leen sucesos sin sesión!', MIGRACION);
  else poner('OK', 'filas cerradas a anónimos', '', '');

  const cubo = await pedir('/storage/v1/object/list/medios', { method: 'POST', body: JSON.stringify({ prefix: '', limit: 1 }) });
  if (cubo.estado === 200 && cubo.cuerpo.trim() !== '[]') poner('FALTA', 'cubo «medios» privado', '¡se listan archivos sin sesión!', MIGRACION);
  else poner('OK', 'cubo «medios» privado', 'sin sesión no se lista nada', '');
  const publico = await pedir('/storage/v1/object/public/medios/x');
  if (publico.estado === 200) poner('FALTA', 'cubo «medios» privado', 'el cubo es público', MIGRACION);
}

poner('MANUAL', 'correo de envío (SMTP)', 'el correo de serie de Supabase es para pruebas y limita los envíos', 'panel → Authentication → SMTP Settings (despliegue.md §4)');
poner('MANUAL', 'direcciones de retorno', 'Site URL y Redirect URLs con el dominio de la aplicación', 'panel → Authentication → URL Configuration (despliegue.md §3)');
poner('MANUAL', 'límite de gasto', 'plan gratuito sin tarjeta, o «Spend cap» activado', 'panel → Organization → Billing (despliegue.md §6)');
poner('MANUAL', 'región', 'Unión Europea', 'se elige al crear el proyecto y no se cambia');

const ancho = Math.max(...filas.map((f) => f.nombre.length));
for (const f of filas) {
  console.log(`${f.estado.padEnd(6)} ${f.nombre.padEnd(ancho)}  ${f.detalle}`);
  if (f.donde && f.estado !== 'OK') console.log(`${' '.repeat(7)}${' '.repeat(ancho)}  → ${f.donde}`);
}
console.log(faltas === 0 ? '\nNada falta de lo comprobable desde aquí. Lo marcado MANUAL se revisa en el panel.' : `\nFaltan ${faltas} cosas.`);
process.exit(faltas === 0 ? 0 : 1);
