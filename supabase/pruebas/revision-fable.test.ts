// Revisión independiente (Fable) del 21-12-2026: lo que pide servidor. Cada prueba reproduce su
// hallazgo con el motor de verdad contra la pila local.

import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, afterEach, before, test } from 'node:test';

import { sincronizar } from '../../cliente/src/sinc/motor.ts';
import type { Opciones } from '../../cliente/src/sinc/motor.ts';
import { ALCANCE_POR_DEFECTO } from '../../cliente/src/sinc/redaccion.ts';
import { administrador, aparato, despedir, id, jpegFicticio, persona, vaciarCuaderno } from './apoyo.ts';
import type { Aparato, Persona } from './apoyo.ts';

let ana: Persona;
before(async () => {
  ana = await persona('ana');
});
after(async () => {
  await despedir(ana);
});
afterEach(async () => {
  const admin = administrador();
  const { data } = await admin.from('cuaderno').select('cuaderno_id').eq('propietario', ana.id);
  for (const c of data ?? []) {
    await vaciarCuaderno(admin, c.cuaderno_id);
    await admin.from('cuaderno').delete().eq('cuaderno_id', c.cuaderno_id);
  }
});

const op = (a: Aparato, alcance = ALCANCE_POR_DEFECTO): Opciones => ({ cuaderno: a.cuaderno, miDispositivo: a.dispositivo, rol: 'propietario', alcance });

async function conObservacion(lat: number, lon: number, extra: Record<string, unknown> = {}) {
  const cuaderno = id();
  const movil = await aparato(cuaderno, `movil-${randomUUID().slice(0, 6)}`);
  await movil.escribir('cuaderno.declarado', cuaderno, { 'cdc:nombre': 'Fable', 'dwc:recordedBy': 'Ana' });
  const salida = id();
  await movil.escribir('salida.iniciada', salida, { 'dwc:eventDate': '2026-12-21T09:00:00+01:00', 'cdc:zonaHoraria': 'Europe/Madrid' });
  const obs = id();
  await movil.escribir('ocurrencia.registrada', obs, { 'dwc:eventID': salida, 'dwc:recordedBy': 'Ana', 'dwc:decimalLatitude': lat, 'dwc:decimalLongitude': lon, 'dwc:coordinateUncertaintyInMeters': 8, ...extra });
  assert.equal((await ana.sb.rpc('crear_cuaderno', { p_cuaderno: cuaderno, p_nombre: 'Fable' })).error, null);
  return { cuaderno, movil, obs };
}

async function enServidor(cuaderno: string, obs: string): Promise<Record<string, unknown>> {
  const { data } = await ana.sb.from('suceso').select('carga').eq('cuaderno_id', cuaderno).eq('tipo', 'ocurrencia.registrada').eq('sujeto_id', obs);
  return JSON.parse(data![0].carga);
}

test('A1: endurecer de 1 km a retenido después de sincronizar llega a la nube', async () => {
  const { cuaderno, movil, obs } = await conObservacion(43.201234, -3.831234);
  await sincronizar(movil.local, ana.remoto, op(movil));
  await movil.escribir('ocurrencia.sensibilidad.fijada', obs, { 'cdc:politicaSensibilidad': 'difuso_1km' });
  assert.equal((await sincronizar(movil.local, ana.remoto, op(movil))).reredactados, 1);
  assert.equal((await enServidor(cuaderno, obs))['dwc:decimalLatitude'], 43.205);

  await movil.escribir('ocurrencia.sensibilidad.fijada', obs, { 'cdc:politicaSensibilidad': 'retenido' });
  const r = await sincronizar(movil.local, ana.remoto, op(movil));
  assert.equal(r.corte, undefined);
  assert.equal(r.reredactados, 1);
  const ahora = await enServidor(cuaderno, obs);
  assert.equal(ahora['dwc:decimalLatitude'], 43.5);
  assert.equal(ahora['dwc:decimalLongitude'], -3.5);
  assert.equal(ahora['dwc:coordinateUncertaintyInMeters'], 100000);
  // Y no se repite.
  assert.equal((await sincronizar(movil.local, ana.remoto, op(movil))).reredactados, 0);
  // Relajar la política no devuelve precisión a la nube.
  await movil.escribir('ocurrencia.sensibilidad.fijada', obs, { 'cdc:politicaSensibilidad': 'difuso_1km' });
  const relajada = await sincronizar(movil.local, ana.remoto, op(movil));
  assert.equal(relajada.reredactados, 0);
  assert.deepEqual(relajada.redaccionesFallidas, []);
  assert.equal((await enServidor(cuaderno, obs))['dwc:decimalLatitude'], 43.5);
});

test('A1: pasar el alcance a «ninguna posición» redacta también lo ya redactado a 1 km', async () => {
  const { cuaderno, movil, obs } = await conObservacion(43.201234, -3.831234);
  await movil.escribir('ocurrencia.sensibilidad.fijada', obs, { 'cdc:politicaSensibilidad': 'difuso_1km' });
  await sincronizar(movil.local, ana.remoto, op(movil));
  assert.equal((await enServidor(cuaderno, obs))['dwc:decimalLatitude'], 43.205);
  const r = await sincronizar(movil.local, ana.remoto, op(movil, { ...ALCANCE_POR_DEFECTO, posiciones: 'ninguna' }));
  assert.equal(r.reredactados, 1);
  assert.equal((await enServidor(cuaderno, obs))['dwc:decimalLatitude'], 43.5);
});

for (const [que, lat, lon, latEsperada, lonEsperada] of [
  ['en el borde de una celda (coma flotante frente a decimal)', 43.3, -4.98, 43.305, -4.975],
  ['ya en el centro de su celda', 43.235, -3.835, 43.235, -3.835],
] as const) {
  test(`I1: una posición ${que} se redacta sin cortar el ciclo, y la foto sube`, async () => {
    const { cuaderno, movil, obs } = await conObservacion(lat, lon);
    await sincronizar(movil.local, ana.remoto, op(movil));
    await movil.escribir('ocurrencia.sensibilidad.fijada', obs, { 'cdc:politicaSensibilidad': 'difuso_1km' });
    await movil.adjuntar(obs, new Blob([jpegFicticio(30_000, 3)], { type: 'image/jpeg' }), 'StillImage');
    const r = await sincronizar(movil.local, ana.remoto, op(movil));
    assert.equal(r.corte, undefined, r.corte?.mensaje);
    assert.deepEqual(r.redaccionesFallidas, []);
    assert.equal(r.archivosSubidos > 0, true, 'la foto sube');
    const s = await enServidor(cuaderno, obs);
    assert.equal(s['dwc:decimalLatitude'], latEsperada);
    assert.equal(s['dwc:decimalLongitude'], lonEsperada);
    assert.equal(s['dwc:coordinateUncertaintyInMeters'], 1000);
  });
}

test('M1: redactar no afina lo retenido ni quita altitudes sin generalizar', async () => {
  const { cuaderno, movil, obs } = await conObservacion(43.2345, -3.8765, { 'cdc:altitudGpsElipsoidal': 512 });
  await sincronizar(movil.local, ana.remoto, op(movil));
  const { data } = await ana.sb.from('suceso').select('suceso_id,carga').eq('cuaderno_id', cuaderno).eq('sujeto_id', obs).eq('tipo', 'ocurrencia.registrada');
  const sucesoId = data![0].suceso_id as string;
  const original = JSON.parse(data![0].carga as string);
  const redactar = (carga: Record<string, unknown>) => {
    const texto = JSON.stringify(carga);
    return ana.sb.rpc('redactar_suceso', { p_cuaderno: cuaderno, p_suceso: sucesoId, p_carga: texto, p_sha256: createHash('sha256').update(texto).digest('hex') });
  };
  const { 'cdc:altitudGpsElipsoidal': _a, ...sinAltitud } = original;
  assert.notEqual((await redactar(sinAltitud)).error, null, 'quitar la altitud sin generalizar');
  assert.equal((await redactar({ ...sinAltitud, 'dwc:decimalLatitude': 43.5, 'dwc:decimalLongitude': -3.5, 'dwc:coordinateUncertaintyInMeters': 100000 })).error, null);
  const retenida = { ...sinAltitud, 'dwc:decimalLatitude': 43.5, 'dwc:decimalLongitude': -3.5, 'dwc:coordinateUncertaintyInMeters': 100000 };
  assert.notEqual((await redactar({ ...retenida, 'dwc:decimalLatitude': 43.505, 'dwc:decimalLongitude': -3.495, 'dwc:coordinateUncertaintyInMeters': 100000 })).error, null, 'afinar dentro de lo retenido');
  assert.notEqual((await redactar({ ...retenida, 'dwc:decimalLatitude': 43.55, 'dwc:decimalLongitude': -3.45, 'dwc:coordinateUncertaintyInMeters': 10000 })).error, null, 'bajar a 10 km');
  assert.equal((await enServidor(cuaderno, obs))['dwc:decimalLatitude'], 43.5);
});

test('M6: el servidor no guarda un tipo de suceso que no existe', async () => {
  const cuaderno = id();
  assert.equal((await ana.sb.rpc('crear_cuaderno', { p_cuaderno: cuaderno, p_nombre: 'Tipos' })).error, null);
  const carga = JSON.stringify({ x: 1 });
  const disp = `ana-${randomUUID().slice(0, 6)}`;
  const raro = {
    cuaderno_id: cuaderno, suceso_id: randomUUID(), dispositivo_id: disp, hlc: `${String(Date.now()).padStart(13, '0')}-00000-${disp}`, seq: 1,
    registrado_en: '2026-12-21T10:00:00.000Z', tipo: 'cosa.inventada', tipo_version: 1, sujeto_tipo: 'cosa', sujeto_id: 'c1',
    carga, carga_sha256: createHash('sha256').update(carga).digest('hex'), anterior_sha256: null,
  };
  const r = await ana.sb.rpc('subir_sucesos', { p_cuaderno: cuaderno, p_lote: [raro] });
  assert.notEqual(r.error, null);
  assert.match(r.error!.message, /tipo de suceso desconocido/);
});

test('I3: la consulta de la redacción tardía no recorre el cuaderno entero (medición)', async () => {
  // 20.000 observaciones propias sin redactar, metidas por SQL para no tardar en prepararlas.
  const { cuaderno, movil, obs } = await conObservacion(43.2, -3.8);
  await sincronizar(movil.local, ana.remoto, op(movil));
  const admin = administrador();
  const filas = Array.from({ length: 20_000 }, (_, i) => {
    const carga = JSON.stringify({ 'dwc:decimalLatitude': 43 + i / 1e5, 'dwc:decimalLongitude': -3.8, 'dwc:coordinateUncertaintyInMeters': 8 });
    return {
      cuaderno_id: cuaderno, suceso_id: randomUUID(), dispositivo_id: 'relleno', hlc: `${String(1_700_000_000_000 + i).padStart(13, '0')}-00000-relleno`, seq: i + 1,
      registrado_en: '2026-12-21T10:00:00.000Z', tipo: 'ocurrencia.registrada', tipo_version: 1, sujeto_tipo: 'ocurrencia', sujeto_id: `o${i}`,
      carga, carga_sha256: createHash('sha256').update(carga).digest('hex'), anterior_sha256: null, autor: ana.id,
    };
  });
  await admin.from('dispositivo').insert({ cuaderno_id: cuaderno, dispositivo_id: 'relleno', usuario: ana.id });
  for (let i = 0; i < filas.length; i += 2000) assert.equal((await admin.from('suceso').insert(filas.slice(i, i + 2000))).error, null);

  const t0 = performance.now();
  const pocos = await ana.remoto.paraRedactar(cuaderno, ['ocurrencia.registrada', 'ocurrencia.enmendada'], [obs, 'o10', 'o19999']);
  const tPocos = performance.now() - t0;
  const t1 = performance.now();
  const todos = await ana.remoto.paraRedactar(cuaderno, ['ocurrencia.registrada', 'ocurrencia.enmendada'], null);
  const tTodos = performance.now() - t1;
  console.log(`MEDICION_I3 ${JSON.stringify({ filas: todos.length, msTres: Math.round(tPocos), msTodos: Math.round(tTodos) })}`);
  assert.equal(pocos.length, 3);
  assert.equal(todos.length, 20_001);
  // Fable midió 147 s con 60.000 por la consulta anterior. Con tres sujetos, menos de 2 s.
  assert.ok(tPocos < 2000, `tres sujetos en ${tPocos} ms`);
});
