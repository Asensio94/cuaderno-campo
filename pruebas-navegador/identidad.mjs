// Regresión del cambio de identidad en un mismo navegador: Ana sincroniza su cuaderno, cierra la
// sesión y en el mismo perfil entra Berta. Pila local y cuentas ficticias `*@prueba.invalid`.
//
//   (pila local arrancada; servidor de desarrollo con VITE_SUPABASE_* de esa pila)
//   CDC_URL=http://127.0.0.1:5393/cuaderno-campo/ node pruebas-navegador/identidad.mjs [carpeta]
//
// Lo que tiene que cumplirse con la sesión de Berta:
//   - el servidor no le da ni un suceso ni un cuaderno de Ana;
//   - la aplicación no le ofrece sincronizar, compartir ni administrar el cuaderno vinculado a Ana;
//   - lo que Berta apunte en ese aparato no sube a la nube de Ana mientras la sesión sea de Berta;
//   - nada de Berta queda creado en el servidor sin que ella lo pida.
// Lo que NO se juzga aquí: que el cuaderno local siga a la vista en el aparato. Es un cuaderno
// sin contraseña en un aparato compartido; qué hacer con él al cambiar de cuenta es política
// reservada (no se borran datos de terceros por cuenta propia).
import { execSync } from 'node:child_process';
import path from 'node:path';

import { Acta, Navegador, dormir, URL_APP } from './banco.mjs';

const SALIDA = (process.argv[2] ?? '').replace(/\\/g, '/');
const RAIZ = path.resolve(import.meta.dirname, '..');
const PILA = JSON.parse(execSync('npx supabase status -o json', { cwd: RAIZ, stdio: ['ignore', 'pipe', 'ignore'] }).toString().replace(/^[^{]*/, ''));
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(PILA.API_URL)) throw new Error(`solo contra la pila local, no contra ${PILA.API_URL}`);
const SECRETA = PILA.SECRET_KEY ?? PILA.SERVICE_ROLE_KEY;
const PUBLICABLE = PILA.PUBLISHABLE_KEY ?? PILA.ANON_KEY;
const CORREO = PILA.MAILPIT_URL ?? PILA.INBUCKET_URL;
const admin = (ruta, opciones = {}) =>
  fetch(`${PILA.API_URL}${ruta}`, { ...opciones, headers: { 'Content-Type': 'application/json', apikey: SECRETA, Authorization: `Bearer ${SECRETA}`, ...(opciones.headers ?? {}) } });

async function alta(correo) {
  const r = await admin('/auth/v1/admin/users', { method: 'POST', body: JSON.stringify({ email: correo, email_confirm: true }) });
  if (!r.ok) throw new Error(`no se pudo dar de alta la cuenta ficticia: ${r.status}`);
  return (await r.json()).id;
}
async function codigoDe(correo) {
  for (let i = 0; i < 40; i++) {
    const lista = await (await fetch(`${CORREO}/api/v1/messages`)).json();
    const m = (lista.messages ?? []).find((x) => (x.To ?? []).some((t) => (t.Address ?? '').toLowerCase() === correo));
    if (m) {
      const entero = await (await fetch(`${CORREO}/api/v1/message/${m.ID}`)).json();
      const c = `${entero.Text ?? ''}\n${entero.HTML ?? ''}`.match(/\b(\d{8})\b/);
      if (c) return c[1];
    }
    await dormir(400);
  }
  throw new Error('no llegó el código de acceso');
}

const acta = new Acta();
const n = await new Navegador().abrir();
const foto = (nombre, opciones) => (SALIDA ? n.captura(`${SALIDA}/${nombre}.png`, opciones) : null);
async function entrar(correo) {
  await fetch(`${CORREO}/api/v1/messages`, { method: 'DELETE' }).catch(() => null);
  await n.escribir('Tu correo', correo);
  await n.pulsar('Pedir código de acceso');
  await n.esperar('código de ocho');
  await n.escribir('Código', await codigoDe(correo));
  await n.pulsar('Entrar', { exacto: true });
  await n.esperar('Has entrado como');
}
/** Lo que el servidor le da a quien tiene la sesión abierta en la página, con su propio permiso. */
const loQueVe = (tabla) =>
  n.evaluar(`(async () => {
    const k = 'cdc.sesion';
    const t = JSON.parse(localStorage.getItem(k) ?? 'null')?.access_token ?? null;
    if (!t) return -1;
    const r = await fetch(${JSON.stringify(PILA.API_URL)} + '/rest/v1/${tabla}?select=*', { headers: { apikey: ${JSON.stringify(PUBLICABLE)}, Authorization: 'Bearer ' + t } });
    return r.ok ? (await r.json()).length : -2;
  })()`);
const sucesosDe = async (cuaderno) => (await (await admin(`/rest/v1/suceso?select=suceso_id&cuaderno_id=eq.${cuaderno}`)).json()).length;

const marca = Date.now().toString(36);
const ana = `ana.${marca}@prueba.invalid`;
const berta = `berta.${marca}@prueba.invalid`;
let idAna = null;
let idBerta = null;
try {
  if (/:5391\//.test(URL_APP)) throw new Error('Esta prueba necesita el servidor con nube local: pon CDC_URL.');
  idAna = await alta(ana);
  idBerta = await alta(berta);
  await n.tema('light');
  await n.tamano(390, 844);
  await n.gps(null);
  await n.ir(URL_APP);
  await n.esperar('Abrir cuaderno');
  await n.escribir('Cuaderno del Pas', 'Cuaderno de Ana');
  await n.escribir('Tu nombre', 'Ana Ficticia');
  await n.pulsar('Abrir cuaderno');
  await n.esperar('Registrar observación');
  await n.pulsar('Registrar observación');
  await n.esperar('Nueva observación');
  await n.escribir('Lo que ves', 'TEXTO-DE-ANA bajo el haya');
  await n.esperar('Borrador guardado en este aparato');
  await n.pulsar('Guardar', { exacto: true });
  await n.esperar('Guardado en este aparato');
  await n.pulsar('Volver');
  await n.esperar('Cuenta y sincronización');

  // --- Ana entra y sube su cuaderno ---------------------------------------------------------------
  await n.pulsar('Verlo también en el ordenador');
  await n.esperar('Pedir código de acceso');
  await entrar(ana);
  await n.esperar('Activar la sincronización');
  // La aplicación no deja activar sin haber visto qué sale del aparato.
  await n.evaluar(`[...document.querySelectorAll('label')].find((l) => l.innerText.includes('He visto qué va a salir')).querySelector('input').click()`);
  await dormir(200);
  await n.pulsar('Activar la sincronización');
  await n.esperar('Sincronizar ahora', 30000);
  await dormir(2500);
  const cuadernos = await (await admin(`/rest/v1/cuaderno?select=cuaderno_id&propietario=eq.${idAna}`)).json();
  const cuaderno = cuadernos[0]?.cuaderno_id;
  const subidos = cuaderno ? await sucesosDe(cuaderno) : 0;
  acta.ok('Ana sube su cuaderno', cuadernos.length === 1 && subidos >= 3, `${cuadernos.length} cuaderno, ${subidos} sucesos`);
  acta.ok('y con su sesión los ve', (await loQueVe('suceso')) === subidos, String(await loQueVe('suceso')));

  // --- Ana sale; en el mismo navegador entra Berta ------------------------------------------------
  await n.pulsar('Cerrar sesión', { exacto: true });
  await n.esperar('Pedir código de acceso');
  acta.ok('al salir no queda sesión guardada', (await loQueVe('suceso')) === -1);
  await entrar(berta);
  await dormir(1500);
  acta.ok('el servidor no le da a Berta ni un suceso', (await loQueVe('suceso')) === 0, String(await loQueVe('suceso')));
  acta.ok('ni un cuaderno', (await loQueVe('cuaderno')) === 0, String(await loQueVe('cuaderno')));
  for (const tabla of ['objeto', 'miembro', 'dispositivo', 'invitacion']) {
    acta.ok(`ni una fila de «${tabla}»`, (await loQueVe(tabla)) === 0, String(await loQueVe(tabla)));
  }
  const hoja = await n.texto();
  acta.ok('la aplicación dice que el cuaderno es de otra cuenta y no se mezcla', /no se\s+sincroniza ni se mezcla/.test(hoja), hoja.slice(0, 300));
  for (const prohibido of ['Sincronizar ahora', 'Invitar', 'Retirar acceso', 'Activar la sincronización', 'Eliminar de la nube']) {
    acta.ok(`no se le ofrece «${prohibido}»`, !(await n.hay(prohibido)));
  }
  await foto('i01-otra-cuenta-390', { entera: true });

  // --- Berta apunta en ese aparato: no sube a la nube de Ana ---------------------------------------
  await n.pulsar('Cerrar');
  await n.esperar('Registrar observación');
  await n.pulsar('Registrar observación');
  await n.esperar('Nueva observación');
  await n.escribir('Lo que ves', 'TEXTO-DE-BERTA en el mismo aparato');
  await n.esperar('Borrador guardado en este aparato');
  await n.pulsar('Guardar', { exacto: true });
  await n.esperar('Guardado en este aparato');
  await n.recargar();
  await n.esperar('TEXTO-DE-BERTA', 20000);
  await dormir(6000);
  acta.ok('lo que apunta Berta no sube al cuaderno de Ana', (await sucesosDe(cuaderno)) === subidos, `${await sucesosDe(cuaderno)} frente a ${subidos}`);
  const deBerta = await (await admin(`/rest/v1/cuaderno?select=cuaderno_id&propietario=eq.${idBerta}`)).json();
  acta.ok('ni se crea nada a nombre de Berta sin pedirlo', deBerta.length === 0, String(deBerta.length));
  const texto = JSON.stringify(await (await admin(`/rest/v1/suceso?select=carga&cuaderno_id=eq.${cuaderno}`)).json());
  acta.ok('el texto de Berta no está en el servidor', !texto.includes('TEXTO-DE-BERTA'));
  acta.ok('sin errores de página', n.erroresPagina.length === 0, n.erroresPagina.join(' | ').slice(0, 300));
} catch (e) {
  acta.ok('el recorrido llegó al final', false, e.message.slice(0, 500));
  await foto('i99-donde-se-paro');
} finally {
  await n.cerrar();
  // Las cuentas ficticias y lo suyo se retiran: la pila queda como estaba.
  for (const id of [idAna, idBerta]) {
    if (!id) continue;
    // Como `despedir` en supabase/pruebas/apoyo.ts: el cuaderno arrastra lo suyo al borrarse.
    await admin(`/rest/v1/cuaderno?propietario=eq.${id}`, { method: 'DELETE' }).catch(() => null);
    await admin(`/rest/v1/suceso?autor=eq.${id}`, { method: 'DELETE' }).catch(() => null);
    await admin(`/auth/v1/admin/users/${id}`, { method: 'DELETE' }).catch(() => null);
  }
}
console.log(`\n${acta.lineas.length - acta.fallos} bien, ${acta.fallos} mal`);
process.exit(acta.fallos === 0 ? 0 : 1);
