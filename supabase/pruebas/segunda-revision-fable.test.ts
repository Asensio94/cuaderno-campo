// Segunda revisión independiente (Fable) del 21-12-2026: lo que pide el servidor (migración
// 20261222000001_segunda_revision_fable.sql). Cada hallazgo con su caso y el vecino que sí vale.

import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';

import { createClient } from '@supabase/supabase-js';
import type { SupabaseClient } from '@supabase/supabase-js';

import { uuid7 } from '../../nucleo/registro-ts/suceso.ts';
import { administrador, despedir, entorno, id, persona } from './apoyo.ts';
import type { Persona } from './apoyo.ts';

const sha256 = (t: string) => createHash('sha256').update(t).digest('hex');
const DIA = 86_400_000;

let ana: Persona; // propietaria
let berta: Persona; // editora
let carla: Persona; // lectora
let dani: Persona; // fue lectora y la retiraron
let eva: Persona; // ajena
let cuaderno: string;
const dispAna = `ana-${randomUUID().slice(0, 6)}`;
let seqAna = 0;

interface Opc {
  suceso_id?: string;
  registrado_en?: string;
  hlcMs?: number | string;
  sujeto_tipo?: string;
  carga?: string;
  redactado?: boolean;
  original_sha256?: string | null;
}

/** Un suceso tal como lo manda `subir_sucesos`, del aparato de Ana. No consume `seq` hasta que
 * entra: `subir` lo confirma. */
function suceso(tipo: string, sujeto: string, carga: Record<string, unknown> | null, o: Opc = {}) {
  const texto = o.carga ?? JSON.stringify(carga);
  const ms = Date.now();
  const marca = typeof o.hlcMs === 'string' ? o.hlcMs : `${String(o.hlcMs ?? ms).padStart(13, '0')}-00000`;
  return {
    cuaderno_id: cuaderno, suceso_id: o.suceso_id ?? randomUUID(), dispositivo_id: dispAna,
    hlc: `${marca}-${dispAna}`, seq: seqAna + 1,
    registrado_en: o.registrado_en ?? '2026-12-21T10:00:00.000Z', tipo, tipo_version: 1,
    sujeto_tipo: o.sujeto_tipo ?? tipo.split('.')[0], sujeto_id: sujeto,
    carga: texto, carga_sha256: sha256(texto), anterior_sha256: null,
    redactado: o.redactado ?? false, original_sha256: o.original_sha256 ?? null,
  };
}

async function subir(s: ReturnType<typeof suceso>): Promise<string | null> {
  const r = await ana.sb.rpc('subir_sucesos', { p_cuaderno: cuaderno, p_lote: [s] });
  if (!r.error) seqAna += 1;
  return r.error?.message ?? null;
}

function redactar(s: { suceso_id: string }, carga: Record<string, unknown>) {
  const texto = JSON.stringify(carga);
  return ana.sb.rpc('redactar_suceso', { p_cuaderno: cuaderno, p_suceso: s.suceso_id, p_carga: texto, p_sha256: sha256(texto) });
}

async function invitar(quien: Persona, rol: 'lector' | 'editor') {
  const inv = await ana.sb.rpc('invitar', { p_cuaderno: cuaderno, p_correo: quien.correo, p_rol: rol, p_dias: 7 });
  assert.equal(inv.error, null);
  assert.equal((await quien.sb.rpc('aceptar_invitacion', { p_invitacion: inv.data })).error, null);
}

before(async () => {
  [ana, berta, carla, dani, eva] = [await persona('ana'), await persona('berta'), await persona('carla'), await persona('dani'), await persona('eva')];
  cuaderno = id();
  assert.equal((await ana.sb.rpc('crear_cuaderno', { p_cuaderno: cuaderno, p_nombre: 'Segunda revisión' })).error, null);
  await invitar(berta, 'editor');
  await invitar(carla, 'lector');
  await invitar(dani, 'lector');
  assert.equal((await ana.sb.rpc('retirar_miembro', { p_cuaderno: cuaderno, p_usuario: dani.id })).error, null);
});

after(async () => {
  await despedir(ana, berta, carla, dani, eva);
});

// --- N1 ----------------------------------------------------------------------------------------

test('N1: un reloj de más de un día en el futuro no entra; una hora por delante, sí', async () => {
  const nota = { 'cdc:cuerpoMarkdown': 'reloj' };
  assert.match((await subir(suceso('nota.escrita', id(), nota, { hlcMs: Date.now() + 2 * DIA }))) ?? '', /más de un día en el futuro/);
  assert.match((await subir(suceso('nota.escrita', id(), nota, { hlcMs: '9999999999999-99999' }))) ?? '', /más de un día en el futuro/);
  assert.equal(await subir(suceso('nota.escrita', id(), nota, { hlcMs: Date.now() + 3_600_000 })), null);
  assert.equal(await subir(suceso('nota.escrita', id(), nota)), null);
});

// --- N2 ----------------------------------------------------------------------------------------

/** Otra sesión de la misma cuenta, sin pedir código (como en dictamen-codex.test.ts). */
async function otraSesion(correo: string): Promise<string> {
  const { data, error } = await administrador().auth.admin.generateLink({ type: 'magiclink', email: correo });
  if (error) throw error;
  const sb = createClient(entorno().url, entorno().publicable, { auth: { persistSession: false, autoRefreshToken: false } });
  const canje = await sb.auth.verifyOtp({ token_hash: data.properties.hashed_token, type: 'magiclink' });
  if (canje.error) throw canje.error;
  return canje.data.session!.access_token;
}
const conToken = (token: string): SupabaseClient =>
  createClient(entorno().url, entorno().publicable, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });

async function comparar(sb: SupabaseClient, conocidos: string[], esperado: string[], quien: string) {
  const mis = await sb.rpc('mis_cuadernos');
  assert.equal(mis.error, null, quien);
  const mios = new Set((mis.data as string[]) ?? []);
  const segunRol: string[] = [];
  for (const c of conocidos) {
    const r = await sb.rpc('rol_en', { p_cuaderno: c });
    if (r.data !== null && r.data !== undefined) segunRol.push(c);
  }
  const vistos = conocidos.filter((c) => mios.has(c));
  assert.deepEqual(vistos.sort(), segunRol.sort(), `${quien}: mis_cuadernos y rol_en dicen lo mismo`);
  assert.deepEqual(vistos.sort(), [...esperado].sort(), quien);
}

test('N2: mis_cuadernos() es exactamente donde rol_en no es nulo', async () => {
  const deBerta = id();
  assert.equal((await berta.sb.rpc('crear_cuaderno', { p_cuaderno: deBerta, p_nombre: 'De Berta' })).error, null);
  const deEva = id();
  assert.equal((await eva.sb.rpc('crear_cuaderno', { p_cuaderno: deEva, p_nombre: 'De Eva' })).error, null);
  const conocidos = [cuaderno, deBerta, deEva];
  await comparar(ana.sb, conocidos, [cuaderno], 'propietaria');
  await comparar(berta.sb, conocidos, [cuaderno, deBerta], 'editora y propietaria de otro');
  await comparar(carla.sb, conocidos, [cuaderno], 'lectora');
  await comparar(dani.sb, conocidos, [], 'retirada');
  await comparar(eva.sb, conocidos, [deEva], 'ajena');

  // Sesión revocada: ni sus cuadernos.
  const token = await otraSesion(carla.correo);
  await comparar(conToken(token), conocidos, [cuaderno], 'lectora, sesión viva');
  assert.equal((await carla.sb.auth.signOut({ scope: 'others' })).error, null);
  const revocada = await conToken(token).rpc('mis_cuadernos');
  assert.deepEqual(revocada.data ?? [], [], 'sesión revocada');
  await comparar(carla.sb, conocidos, [cuaderno], 'la sesión que sigue dentro');
});

test('N2: leer tres apuntes propios no crece con los cuadernos ajenos (medición)', async () => {
  const propio = id();
  const viejo = cuaderno;
  cuaderno = propio;
  const seqAntes = seqAna;
  seqAna = 0;
  try {
    assert.equal((await ana.sb.rpc('crear_cuaderno', { p_cuaderno: propio, p_nombre: 'Medición' })).error, null);
    for (let i = 0; i < 3; i += 1) assert.equal(await subir(suceso('nota.escrita', id(), { 'cdc:cuerpoMarkdown': `n${i}` })), null);

    const medir = async () => {
      const tiempos: number[] = [];
      for (let i = 0; i < 7; i += 1) {
        const t0 = performance.now();
        const { data, error } = await ana.sb.from('suceso').select('suceso_id,carga').eq('cuaderno_id', propio);
        tiempos.push(performance.now() - t0);
        assert.equal(error, null);
        assert.equal(data!.length, 3);
      }
      return tiempos.sort((a, b) => a - b)[3];
    };
    const sinAjenos = await medir();
    const admin = administrador();
    const ajenos = Array.from({ length: 5000 }, (_, i) => ({ cuaderno_id: randomUUID(), propietario: eva.id, nombre: `ajeno ${i}` }));
    for (let i = 0; i < ajenos.length; i += 1000) assert.equal((await admin.from('cuaderno').insert(ajenos.slice(i, i + 1000))).error, null);
    const conAjenos = await medir();
    console.log(`MEDICION_N2 ${JSON.stringify({ ajenos: ajenos.length, msMedianaSinAjenos: Math.round(sinAjenos), msMedianaConAjenos: Math.round(conAjenos) })}`);
    // Fable midió 894 ms con 5.000 cuadernos ajenos y la función anterior.
    assert.ok(conAjenos < 200, `mediana con 5.000 cuadernos ajenos: ${conAjenos} ms`);
  } finally {
    await administrador().from('cuaderno').delete().eq('propietario', eva.id);
    cuaderno = viejo;
    seqAna = seqAntes;
  }
});

// --- N3 y N8 -----------------------------------------------------------------------------------

const POS = { 'dwc:eventID': 'e1', 'dwc:decimalLatitude': 43.2345, 'dwc:decimalLongitude': -3.8765 };

test('N3: sin redactar, cualquier malla vale aunque la incertidumbre original la supere', async () => {
  const obs = suceso('ocurrencia.registrada', id(), { ...POS, 'dwc:coordinateUncertaintyInMeters': 1500 });
  assert.equal(await subir(obs), null);
  // 1 km con 1.500 m de origen: la incertidumbre se queda en 1.500.
  assert.equal((await redactar(obs, { ...POS, 'dwc:decimalLatitude': 43.235, 'dwc:decimalLongitude': -3.875, 'dwc:coordinateUncertaintyInMeters': 1000 })).error?.message, 'la redacción no generaliza a una malla igual o más gruesa', 'la incertidumbre no baja');
  assert.equal((await redactar(obs, { ...POS, 'dwc:decimalLatitude': 43.235, 'dwc:decimalLongitude': -3.875, 'dwc:coordinateUncertaintyInMeters': 1500 })).error, null);

  // Con 150 km de origen, también a retenido.
  const lejos = suceso('ocurrencia.registrada', id(), { ...POS, 'dwc:coordinateUncertaintyInMeters': 150000 });
  assert.equal(await subir(lejos), null);
  assert.equal((await redactar(lejos, { ...POS, 'dwc:decimalLatitude': 43.5, 'dwc:decimalLongitude': -3.5, 'dwc:coordinateUncertaintyInMeters': 150000 })).error, null);
});

test('N3: lo ya redactado a 10 km no vuelve a 1 km; sí pasa a retenido', async () => {
  const obs = suceso('ocurrencia.registrada', id(), { ...POS, 'dwc:coordinateUncertaintyInMeters': 8 });
  assert.equal(await subir(obs), null);
  assert.equal((await redactar(obs, { ...POS, 'dwc:decimalLatitude': 43.25, 'dwc:decimalLongitude': -3.85, 'dwc:coordinateUncertaintyInMeters': 10000 })).error, null);
  // De 10 km a 1 km, en cualquiera de sus formas: el centro de 1 km del original o del guardado.
  assert.notEqual((await redactar(obs, { ...POS, 'dwc:decimalLatitude': 43.235, 'dwc:decimalLongitude': -3.875, 'dwc:coordinateUncertaintyInMeters': 10000 })).error, null);
  assert.notEqual((await redactar(obs, { ...POS, 'dwc:decimalLatitude': 43.255, 'dwc:decimalLongitude': -3.845, 'dwc:coordinateUncertaintyInMeters': 10000 })).error, null);
  // A retenido: el centro de 1° de la posición guardada es el del original.
  assert.equal((await redactar(obs, { ...POS, 'dwc:decimalLatitude': 43.5, 'dwc:decimalLongitude': -3.5, 'dwc:coordinateUncertaintyInMeters': 100000 })).error, null);
  const { data } = await ana.sb.from('suceso').select('carga,original_sha256').eq('cuaderno_id', cuaderno).eq('suceso_id', obs.suceso_id);
  assert.equal(JSON.parse(data![0].carga)['dwc:decimalLatitude'], 43.5);
  assert.equal(data![0].original_sha256, obs.carga_sha256, 'la huella declarada sigue siendo la del original');
});

test('N8 c: sin campo de incertidumbre, la redacción sigue siendo monótona', async () => {
  const obs = suceso('ocurrencia.registrada', id(), POS);
  assert.equal(await subir(obs), null);
  assert.equal((await redactar(obs, { ...POS, 'dwc:decimalLatitude': 43.235, 'dwc:decimalLongitude': -3.875 })).error, null, 'a 1 km');
  assert.equal((await redactar(obs, { ...POS, 'dwc:decimalLatitude': 43.25, 'dwc:decimalLongitude': -3.85 })).error, null, 'a 10 km');
  for (const [que, lat, lon] of [
    ['volver a 1 km', 43.235, -3.875],
    ['1 km dentro de lo guardado', 43.255, -3.845],
    ['otra celda de 10 km', 43.35, -3.85],
  ] as const) {
    assert.notEqual((await redactar(obs, { ...POS, 'dwc:decimalLatitude': lat, 'dwc:decimalLongitude': lon })).error, null, que);
  }
  assert.equal((await redactar(obs, { ...POS, 'dwc:decimalLatitude': 43.5, 'dwc:decimalLongitude': -3.5 })).error, null, 'a retenido');
  for (const [que, lat, lon] of [
    ['afinar lo retenido a 1 km (43.5 → 43.505)', 43.505, -3.495],
    ['afinar lo retenido a 10 km (43.5 → 43.55)', 43.55, -3.45],
  ] as const) {
    assert.notEqual((await redactar(obs, { ...POS, 'dwc:decimalLatitude': lat, 'dwc:decimalLongitude': lon })).error, null, que);
  }

  // La cadena del dictamen (43.5 → 43.505 → 43.55) desde una posición original 43.5: cada paso
  // engruesa, así que vale; volver atrás, no.
  const borde = { 'dwc:eventID': 'e1', 'dwc:decimalLatitude': 43.5, 'dwc:decimalLongitude': -3.5 };
  const otro = suceso('ocurrencia.registrada', id(), borde);
  assert.equal(await subir(otro), null);
  assert.equal((await redactar(otro, { ...borde, 'dwc:decimalLatitude': 43.505, 'dwc:decimalLongitude': -3.495 })).error, null);
  assert.equal((await redactar(otro, { ...borde, 'dwc:decimalLatitude': 43.55, 'dwc:decimalLongitude': -3.45 })).error, null);
  assert.notEqual((await redactar(otro, { ...borde, 'dwc:decimalLatitude': 43.555, 'dwc:decimalLongitude': -3.445 })).error, null, 'de 10 km a 1 km');
  assert.notEqual((await redactar(otro, { ...borde, 'dwc:decimalLatitude': 43.505, 'dwc:decimalLongitude': -3.495 })).error, null, 'de vuelta a 43.505');
});

test('N8 d: una redacción que no cambia nada se rechaza y no marca el apunte', async () => {
  const carga = { ...POS, 'dwc:coordinateUncertaintyInMeters': 8 };
  const obs = suceso('ocurrencia.registrada', id(), carga);
  assert.equal(await subir(obs), null);
  assert.equal((await redactar(obs, carga)).error?.message, 'la redacción no cambia nada');
  const { data } = await ana.sb.from('suceso').select('redactado').eq('cuaderno_id', cuaderno).eq('suceso_id', obs.suceso_id);
  assert.equal(data![0].redactado, false);
  // El vecino: cambiar algo de verdad sí marca.
  assert.equal((await redactar(obs, { ...carga, 'dwc:decimalLatitude': 43.235, 'dwc:decimalLongitude': -3.875, 'dwc:coordinateUncertaintyInMeters': 1000 })).error, null);
});

// --- N6 ----------------------------------------------------------------------------------------

test('N6: el sujeto lo fija el tipo y la carga es un objeto', async () => {
  assert.match((await subir(suceso('nota.escrita', id(), { 'cdc:cuerpoMarkdown': 'x' }, { sujeto_tipo: 'ocurrencia' }))) ?? '', /su sujeto tiene que ser nota, no ocurrencia/);
  assert.match((await subir(suceso('nota.escrita', id(), null, { carga: '[]' }))) ?? '', /no trae una carga que sea un objeto/);
  assert.match((await subir(suceso('nota.escrita', id(), null, { carga: '"x"' }))) ?? '', /no trae una carga que sea un objeto/);
  assert.equal(await subir(suceso('nota.escrita', id(), { 'cdc:cuerpoMarkdown': 'x' })), null);
  // Los dos tipos cuyo sujeto no es su prefijo.
  assert.equal(await subir(suceso('taxon.resuelto', id(), { 'cdc:x': 1 }, { sujeto_tipo: 'identificacion' })), null);
  assert.match((await subir(suceso('taxon.resuelto', id(), { 'cdc:x': 1 }, { sujeto_tipo: 'taxon' }))) ?? '', /su sujeto tiene que ser identificacion/);
  assert.equal(await subir(suceso('senal.detectada', id(), { 'cdc:x': 1 })), null);
});

// --- I5 ----------------------------------------------------------------------------------------

test('I5: un UUID v7 tiene que decir el mismo milisegundo que registrado_en; un v4 no se mira', async () => {
  const ms = Date.now();
  const nota = { 'cdc:cuerpoMarkdown': 'sobre' };
  assert.match((await subir(suceso('nota.escrita', id(), nota, { suceso_id: uuid7(ms), registrado_en: new Date(ms + 1).toISOString() }))) ?? '', /no se registró cuando dice/);
  assert.match((await subir(suceso('nota.escrita', id(), nota, { suceso_id: uuid7(ms), registrado_en: 'ayer' }))) ?? '', /no se registró cuando dice/);
  assert.equal(await subir(suceso('nota.escrita', id(), nota, { suceso_id: uuid7(ms), registrado_en: new Date(ms).toISOString() })), null);
  assert.equal(await subir(suceso('nota.escrita', id(), nota, { suceso_id: randomUUID(), registrado_en: '2020-01-01T00:00:00.000Z' })), null);
});

// --- N4 (función para el cliente) ---------------------------------------------------------------

test('N4: declaraciones_redaccion, para cualquiera del cuaderno, por páginas', async () => {
  const subidos: string[] = [];
  for (let i = 0; i < 3; i += 1) {
    const original = JSON.stringify({ ...POS, 'dwc:decimalLatitude': 43.2 + i / 1000 });
    const s = suceso('ocurrencia.registrada', id(), { ...POS, 'dwc:decimalLatitude': 43.205, 'dwc:decimalLongitude': -3.875 }, { redactado: true, original_sha256: sha256(original) });
    assert.equal(await subir(s), null);
    subidos.push(s.suceso_id);
  }
  // Uno sin redactar no sale.
  assert.equal(await subir(suceso('ocurrencia.registrada', id(), POS)), null);

  const todas = async (sb: SupabaseClient, limite: number) => {
    const filas: { suceso_id: string; original_sha256: string; carga_sha256: string }[] = [];
    let despues: string | null = null;
    for (let vuelta = 0; vuelta < 100; vuelta += 1) {
      const r = await sb.rpc('declaraciones_redaccion', { p_cuaderno: cuaderno, p_despues: despues, p_limite: limite });
      assert.equal(r.error, null);
      if (!r.data.length) break;
      assert.ok(r.data.length <= limite);
      filas.push(...r.data);
      despues = r.data[r.data.length - 1].suceso_id;
    }
    return filas;
  };
  const deCarla = await todas(carla.sb, 2);
  const ids = deCarla.map((f) => f.suceso_id);
  assert.deepEqual(ids, [...ids].sort(), 'ordenadas por clave');
  assert.equal(new Set(ids).size, ids.length, 'sin repetir entre páginas');
  for (const s of subidos) assert.ok(ids.includes(s), 'la lectora ve cada declaración');
  assert.ok(deCarla.every((f) => /^[0-9a-f]{64}$/.test(f.original_sha256) && f.original_sha256 !== f.carga_sha256));
  assert.deepEqual((await todas(ana.sb, 1000)).map((f) => f.suceso_id), ids, 'la propietaria ve lo mismo');

  for (const [quien, p] of [['ajena', eva], ['retirada', dani]] as const) {
    const r = await p.sb.rpc('declaraciones_redaccion', { p_cuaderno: cuaderno, p_despues: null, p_limite: 10 });
    assert.equal(r.error?.message, 'sin permiso sobre ese cuaderno', quien);
  }
});
