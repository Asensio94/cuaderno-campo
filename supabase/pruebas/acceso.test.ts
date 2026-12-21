// Entrar, caducar, volver a entrar, revocar. Contra la pila local, con cuentas ficticias.
//
// El correo de serie del proyecto gestionado manda un enlace; con correo propio se mandará el
// código. La aplicación acepta las dos cosas y aquí se prueban las dos:
//
//   - el código, por el camino real: se pide, llega al buzón local, se teclea;
//   - el enlace, con `generateLink` del administrador, que da el mismo enlace que llevaría el
//     correo (`/auth/v1/verify?token=…&type=magiclink&redirect_to=…`). Es una simulación del
//     correo, no del servidor: la verificación y la redirección son las de verdad.
//
// La caducidad se simula retrasando en la base la hora de envío: esperar diez minutos no
// prueba nada más.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';

import { createClient } from '@supabase/supabase-js';
import type { SupabaseClient } from '@supabase/supabase-js';

import { administrador, codigoDelCorreo, entorno, id } from './apoyo.ts';

const VUELTA = 'http://localhost:5173/cuaderno-campo/';
const nuevoCliente = () =>
  createClient(entorno().url, entorno().publicable, { auth: { persistSession: false, autoRefreshToken: false } });

let correo = '';
let usuario = '';
before(async () => {
  correo = `acceso-${id().slice(0, 8)}@prueba.invalid`;
  const alta = await administrador().auth.admin.createUser({ email: correo, email_confirm: true });
  if (alta.error || !alta.data.user) throw alta.error ?? new Error('sin usuario');
  usuario = alta.data.user.id;
});
after(async () => {
  await administrador().auth.admin.deleteUser(usuario);
});

/** SQL en la base de la pila local de este directorio (el contenedor sale de `project_id`). */
function sql(orden: string): void {
  const proyecto = /"project_id"\s*:\s*"([^"]+)"/.exec(readFileSync('supabase/config.jsonc', 'utf8'))?.[1];
  execFileSync('docker', ['exec', `supabase_db_${proyecto}`, 'psql', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-c', orden], { stdio: 'ignore' });
}

/** Abrir el enlace como lo abriría el navegador: seguir la redirección y leer la sesión de la
 * dirección de vuelta. Devuelve esa dirección. */
async function abrirEnlace(enlace: string): Promise<URL> {
  const r = await fetch(enlace, { redirect: 'manual' });
  assert.ok([302, 303].includes(r.status), `el enlace redirige (${r.status})`);
  return new URL(r.headers.get('location')!);
}

async function enlace(redirectTo = VUELTA): Promise<string> {
  const { data, error } = await administrador().auth.admin.generateLink({ type: 'magiclink', email: correo, options: { redirectTo } });
  if (error) throw error;
  return data.properties.action_link;
}

async function sesionDeEnlace(): Promise<SupabaseClient> {
  const vuelta = await abrirEnlace(await enlace());
  const f = new URLSearchParams(vuelta.hash.slice(1));
  const sb = nuevoCliente();
  const { error } = await sb.auth.setSession({ access_token: f.get('access_token')!, refresh_token: f.get('refresh_token')! });
  assert.equal(error, null);
  return sb;
}

test('código: entra una vez; el mismo código no vuelve a valer; uno equivocado no entra', async () => {
  const sb = nuevoCliente();
  assert.equal((await sb.auth.signInWithOtp({ email: correo, options: { shouldCreateUser: false } })).error, null);
  const codigo = await codigoDelCorreo(correo);
  assert.match(codigo, /^\d{8}$/);
  const equivocado = String((Number(codigo) + 1) % 1e8).padStart(8, '0');
  assert.notEqual((await sb.auth.verifyOtp({ email: correo, token: equivocado, type: 'email' })).error, null);
  const bien = await sb.auth.verifyOtp({ email: correo, token: codigo, type: 'email' });
  assert.equal(bien.error, null);
  assert.equal(bien.data.user?.id, usuario);
  assert.notEqual((await nuevoCliente().auth.verifyOtp({ email: correo, token: codigo, type: 'email' })).error, null, 'un código no sirve dos veces');
});

test('código: pedir otro antes de un minuto se frena con un mensaje que la aplicación traduce', async () => {
  const otro = `freno-${id().slice(0, 8)}@prueba.invalid`;
  const alta = await administrador().auth.admin.createUser({ email: otro, email_confirm: true });
  try {
    const sb = nuevoCliente();
    assert.equal((await sb.auth.signInWithOtp({ email: otro, options: { shouldCreateUser: false } })).error, null);
    const segundo = await sb.auth.signInWithOtp({ email: otro, options: { shouldCreateUser: false } });
    assert.notEqual(segundo.error, null);
    // La expresión de cliente/src/sinc/sesion.ts que lo convierte en «Espera medio minuto…».
    assert.match(segundo.error!.message, /rate|seconds|security purposes/i);
  } finally {
    await administrador().auth.admin.deleteUser(alta.data.user!.id);
  }
});

test('código caducado (envío retrasado once minutos en la base): no entra', async () => {
  const otro = `caduca-${id().slice(0, 8)}@prueba.invalid`;
  const alta = await administrador().auth.admin.createUser({ email: otro, email_confirm: true });
  try {
    const sb = nuevoCliente();
    assert.equal((await sb.auth.signInWithOtp({ email: otro, options: { shouldCreateUser: false } })).error, null);
    const codigo = await codigoDelCorreo(otro);
    sql(`update auth.users set recovery_sent_at = recovery_sent_at - interval '11 minutes', confirmation_sent_at = confirmation_sent_at - interval '11 minutes' where id = '${alta.data.user!.id}'`);
    sql(`update auth.one_time_tokens set created_at = created_at - interval '11 minutes' where user_id = '${alta.data.user!.id}'`);
    const r = await sb.auth.verifyOtp({ email: otro, token: codigo, type: 'email' });
    assert.notEqual(r.error, null);
    assert.match(r.error!.message, /expired|invalid/i);
  } finally {
    await administrador().auth.admin.deleteUser(alta.data.user!.id);
  }
});

test('enlace: vuelve a la aplicación con la sesión; abierto otra vez ya no vale', async () => {
  const e = await enlace();
  const vuelta = await abrirEnlace(e);
  assert.equal(`${vuelta.origin}${vuelta.pathname}`, VUELTA);
  const f = new URLSearchParams(vuelta.hash.slice(1));
  assert.ok(f.get('access_token') && f.get('refresh_token'), 'la sesión viaja en el fragmento, que no llega a ningún servidor');
  const sb = nuevoCliente();
  assert.equal((await sb.auth.setSession({ access_token: f.get('access_token')!, refresh_token: f.get('refresh_token')! })).error, null);
  assert.equal((await sb.auth.getUser()).data.user?.id, usuario);

  const otraVez = await abrirEnlace(e);
  assert.equal(new URLSearchParams(otraVez.hash.slice(1)).get('access_token'), null);
  assert.match(otraVez.hash + otraVez.search, /error/);
});

test('enlace con vuelta a una dirección no autorizada: vuelve a la dirección del proyecto, no a la ajena', async () => {
  const vuelta = await abrirEnlace(await enlace('https://ajeno.example/robar'));
  assert.notEqual(vuelta.host, 'ajeno.example');
});

test('dos aparatos a la vez; cerrar en uno no cierra el otro; «los demás» revoca y la cuenta vuelve a entrar', async () => {
  const movil = await sesionDeEnlace();
  const pc = await sesionDeEnlace();
  const leer = (sb: SupabaseClient) => sb.from('cuaderno').select('cuaderno_id');
  assert.equal((await leer(movil)).error, null);
  assert.equal((await leer(pc)).error, null);

  // Cerrar en este navegador (lo que hace «Cerrar sesión»): el otro sigue.
  const tercero = await sesionDeEnlace();
  assert.equal((await tercero.auth.signOut({ scope: 'local' })).error, null);
  assert.equal((await pc.auth.refreshSession()).error, null);

  // El teléfono se pierde: desde el ordenador, «Cerrar la sesión en los demás aparatos».
  assert.equal((await pc.auth.signOut({ scope: 'others' })).error, null);
  const renovar = await movil.auth.refreshSession();
  assert.notEqual(renovar.error, null, 'el teléfono perdido ya no renueva su sesión');
  // El ordenador sigue dentro y renueva.
  assert.equal((await pc.auth.refreshSession()).error, null);
  assert.equal((await leer(pc)).error, null);
  // Y la cuenta vuelve a entrar en un aparato nuevo sin más.
  assert.equal((await leer(await sesionDeEnlace())).error, null);
});

test('el permiso que el aparato revocado ya tenía en la mano deja de valer en el acto (migración sesion_viva)', async () => {
  const movil = await sesionDeEnlace();
  const pc = await sesionDeEnlace();
  const { data } = await movil.auth.getSession();
  const token = data.session!.access_token;
  await pc.auth.signOut({ scope: 'others' });
  // Con el permiso viejo y sin renovar: ¿lee la base? ¿y el servicio de cuentas?
  const crudo = createClient(entorno().url, entorno().publicable, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const base = await crudo.from('cuaderno').select('cuaderno_id');
  const cuentas = await fetch(`${entorno().url}/auth/v1/user`, { headers: { apikey: entorno().publicable, Authorization: `Bearer ${token}` } });
  // Antes de la migración 20261221000001 la base lo aceptaba hasta una hora más.
  assert.equal(cuentas.status, 403);
  assert.deepEqual(base.data, [], 'la base ya no le enseña ni una fila');
  const rpc = await crudo.rpc('crear_cuaderno', { p_cuaderno: id(), p_nombre: 'Robado' });
  assert.notEqual(rpc.error, null, 'ni escribe');
  // Y el que sigue dentro, sigue leyendo.
  assert.equal((await pc.from('cuaderno').select('cuaderno_id')).error, null);
});

test('sesion_viva no se puede llamar desde fuera', async () => {
  const sb = await sesionDeEnlace();
  assert.notEqual((await sb.rpc('sesion_viva')).error, null);
});
