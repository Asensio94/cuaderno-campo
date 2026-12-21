// Regresiones del dictamen independiente de Codex del 21-12-2026 que piden servidor.
//
// Hallazgo 3: una sesión revocada aún veía su propia fila de miembro (la política la dejaba pasar
// por identidad, sin `sesion_viva`) y podía llamar a `adjunto_mio`.
// Hallazgo 5: `redactar_suceso` dejaba poner en la posición, la incertidumbre o el recorrido
// cualquier valor de esas claves, no solo uno que quite precisión.

import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';

import { createClient } from '@supabase/supabase-js';
import type { SupabaseClient } from '@supabase/supabase-js';

import { administrador, despedir, entorno, id, persona } from './apoyo.ts';
import type { Persona } from './apoyo.ts';

const sha256 = (t: string) => createHash('sha256').update(t, 'utf8').digest('hex');

let ana: Persona;
let berta: Persona;
let cuaderno: string;
let seqAna = 0;
let seqBerta = 0;
const dispAna = `ana-${randomUUID().slice(0, 6)}`;
const dispBerta = `berta-${randomUUID().slice(0, 6)}`;

function suceso(disp: string, seq: number, tipo: string, sujeto: string, carga: Record<string, unknown>) {
  const texto = JSON.stringify(carga);
  return {
    cuaderno_id: cuaderno, suceso_id: randomUUID(), dispositivo_id: disp,
    hlc: `${String(Date.now()).padStart(13, '0')}-${String(seq).padStart(5, '0')}-${disp}`, seq,
    registrado_en: '2026-12-21T10:00:00.000Z', tipo, tipo_version: 1, sujeto_tipo: tipo.split('.')[0], sujeto_id: sujeto,
    carga: texto, carga_sha256: sha256(texto), anterior_sha256: null,
  };
}

/** Otra sesión de la misma cuenta, sin pedir código (el código tiene freno de un minuto). */
async function otraSesion(correo: string): Promise<SupabaseClient> {
  const { data, error } = await administrador().auth.admin.generateLink({ type: 'magiclink', email: correo });
  if (error) throw error;
  const sb = createClient(entorno().url, entorno().publicable, { auth: { persistSession: false, autoRefreshToken: false } });
  const canje = await sb.auth.verifyOtp({ token_hash: data.properties.hashed_token, type: 'magiclink' });
  if (canje.error) throw canje.error;
  return sb;
}

const conToken = (token: string) =>
  createClient(entorno().url, entorno().publicable, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });

before(async () => {
  ana = await persona('ana');
  berta = await persona('berta');
  cuaderno = id();
  assert.equal((await ana.sb.rpc('crear_cuaderno', { p_cuaderno: cuaderno, p_nombre: 'Dictamen' })).error, null);
  const inv = await ana.sb.rpc('invitar', { p_cuaderno: cuaderno, p_correo: berta.correo, p_rol: 'editor', p_dias: 7 });
  assert.equal(inv.error, null);
  assert.equal((await berta.sb.rpc('aceptar_invitacion', { p_invitacion: inv.data })).error, null);
});

after(async () => {
  await despedir(ana, berta);
});

test('hallazgo 3: una editora con la sesión revocada no ve su fila de miembro ni usa adjunto_mio', async () => {
  const hash = sha256('foto-de-berta');
  const medio = suceso(dispBerta, ++seqBerta, 'medio.adjuntado', 'm-b', { 'dwc:occurrenceID': 'o-b', 'dc:type': 'StillImage', 'cdc:hashSha256': hash });
  assert.equal((await berta.sb.rpc('subir_sucesos', { p_cuaderno: cuaderno, p_lote: [medio] })).error, null);

  const movil = await otraSesion(berta.correo);
  const token = (await movil.auth.getSession()).data.session!.access_token;
  const viva = conToken(token);
  // Con la sesión viva, las dos cosas funcionan: es la premisa.
  assert.equal(((await viva.from('miembro').select('usuario').eq('cuaderno_id', cuaderno)).data ?? []).length, 1);
  assert.equal((await viva.rpc('adjunto_mio', { p_cuaderno: cuaderno, p_hash: hash })).data, true);

  // Berta cierra la sesión en los demás aparatos desde el suyo: la del móvil queda revocada.
  assert.equal((await berta.sb.auth.signOut({ scope: 'others' })).error, null);
  const revocada = conToken(token);
  assert.deepEqual((await revocada.from('miembro').select('usuario').eq('cuaderno_id', cuaderno)).data, [], 'ni su propia fila');
  const r = await revocada.rpc('adjunto_mio', { p_cuaderno: cuaderno, p_hash: hash });
  assert.ok(r.error !== null || r.data === false, 'adjunto_mio no responde a una sesión revocada');
  // La sesión de Berta que sigue dentro, sí.
  assert.equal(((await berta.sb.from('miembro').select('usuario').eq('cuaderno_id', cuaderno)).data ?? []).length, 1);
});

test('hallazgo 5: redactar solo puede quitar precisión, no poner valores cualesquiera', async () => {
  const original = { 'dwc:eventID': 'e1', 'dwc:decimalLatitude': 43.2345, 'dwc:decimalLongitude': -3.8765, 'dwc:coordinateUncertaintyInMeters': 6, 'cdc:altitudGpsElipsoidal': 512 };
  const obs = suceso(dispAna, ++seqAna, 'ocurrencia.registrada', 'o1', original);
  const traza = suceso(dispAna, ++seqAna, 'salida.recorrido.anexado', 'e1', { 'cdc:recorrido': [{ lat: 43.21, lon: -3.84 }] });
  const audio = suceso(dispAna, ++seqAna, 'medio.adjuntado', 'm1', { 'dwc:occurrenceID': 'o1', 'dc:type': 'Sound', 'cdc:hashSha256': sha256('wav'), 'cdc:exif': { sampleRate: 48000 } });
  for (const s of [obs, traza, audio]) {
    // Cada uno con su cadena: el anterior es el de antes.
    assert.equal((await ana.sb.rpc('subir_sucesos', { p_cuaderno: cuaderno, p_lote: [s] })).error?.message ?? null, null);
  }
  const redactar = (s: { suceso_id: string }, carga: Record<string, unknown>) => {
    const texto = JSON.stringify(carga);
    return ana.sb.rpc('redactar_suceso', { p_cuaderno: cuaderno, p_suceso: s.suceso_id, p_carga: texto, p_sha256: sha256(texto) });
  };
  const rechazos: [string, { suceso_id: string }, Record<string, unknown>][] = [
    ['más precisión', obs, { ...original, 'dwc:decimalLatitude': 43.23456 }],
    ['otro punto de la celda, no su centro', obs, { ...original, 'dwc:decimalLatitude': 43.2999 }],
    ['fuera de la celda', obs, { ...original, 'dwc:decimalLatitude': 44.05 }],
    ['latitud que no es número', obs, { ...original, 'dwc:decimalLatitude': 'cerca' }],
    ['incertidumbre menor', obs, { ...original, 'dwc:decimalLatitude': 43.25, 'dwc:decimalLongitude': -3.85, 'dwc:coordinateUncertaintyInMeters': 3 }],
    ['incertidumbre que no corresponde a ninguna malla', obs, { ...original, 'dwc:decimalLatitude': 43.25, 'dwc:decimalLongitude': -3.85, 'dwc:coordinateUncertaintyInMeters': 7 }],
    ['una coordenada a una malla y la otra a otra', obs, { ...original, 'dwc:decimalLatitude': 43.25, 'dwc:decimalLongitude': -3.875, 'dwc:coordinateUncertaintyInMeters': 10000 }],
    ['ampliar el recorrido', traza, { 'cdc:recorrido': [{ lat: 43.21, lon: -3.84 }, { lat: 43.3, lon: -3.9 }] }],
    ['cambiar el recorrido por otro', traza, { 'cdc:recorrido': [{ lat: 40.0, lon: -4.0 }] }],
    ['quitar los ajustes de un audio, que no son EXIF de foto', audio, { 'dwc:occurrenceID': 'o1', 'dc:type': 'Sound', 'cdc:hashSha256': sha256('wav') }],
  ];
  for (const [que, s, carga] of rechazos) {
    assert.notEqual((await redactar(s, carga)).error, null, que);
  }
  // Lo que sí: la celda de 10 km con su incertidumbre, sin altitud; el recorrido vacío.
  const { 'cdc:altitudGpsElipsoidal': _a, ...sinAltitud } = original;
  assert.equal((await redactar(obs, { ...sinAltitud, 'dwc:decimalLatitude': 43.25, 'dwc:decimalLongitude': -3.85, 'dwc:coordinateUncertaintyInMeters': 10000 })).error, null);
  assert.equal((await redactar(traza, { 'cdc:recorrido': [] })).error, null);
});
