// Segunda revisión independiente (Fable) del 21-12-2026: lo que solo se ve con el motor de verdad
// contra la pila local. Cada prueba trae su caso vecino. Lo que es solo de servidor está en
// segunda-revision-fable.test.ts.

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, afterEach, before, test } from 'node:test';

import { sincronizar } from '../../cliente/src/sinc/motor.ts';
import type { Opciones } from '../../cliente/src/sinc/motor.ts';
import { ALCANCE_POR_DEFECTO } from '../../cliente/src/sinc/redaccion.ts';
import { canonico, sha256Hex } from '../../nucleo/registro-ts/suceso.ts';
import { administrador, aparato, despedir, id, persona, vaciarCuaderno } from './apoyo.ts';
import type { Aparato, Persona } from './apoyo.ts';

let ana: Persona;
before(async () => {
  ana = await persona('ana2');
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
  await movil.escribir('cuaderno.declarado', cuaderno, { 'cdc:nombre': 'Fable 2', 'dwc:recordedBy': 'Ana' });
  const salida = id();
  await movil.escribir('salida.iniciada', salida, { 'dwc:eventDate': '2026-12-21T09:00:00+01:00', 'cdc:zonaHoraria': 'Europe/Madrid' });
  const obs = id();
  await movil.escribir('ocurrencia.registrada', obs, { 'dwc:eventID': salida, 'dwc:recordedBy': 'Ana', 'dwc:decimalLatitude': lat, 'dwc:decimalLongitude': lon, 'dwc:coordinateUncertaintyInMeters': 8, ...extra });
  assert.equal((await ana.sb.rpc('crear_cuaderno', { p_cuaderno: cuaderno, p_nombre: 'Fable 2' })).error, null);
  return { cuaderno, movil, obs };
}

async function enServidor(cuaderno: string, obs: string, tipo = 'ocurrencia.registrada'): Promise<Record<string, unknown>> {
  const { data } = await ana.sb.from('suceso').select('carga').eq('cuaderno_id', cuaderno).eq('tipo', tipo).eq('sujeto_id', obs);
  return JSON.parse(data![0].carga);
}

const latitudDe = async (a: Aparato, obs: string) =>
  (await a.almacen.filas('proy_ocurrencia')).find((f) => f['dwc:occurrenceID'] === obs)!['dwc:decimalLatitude'];

// --- N3 --------------------------------------------------------------------------------------

for (const [incertidumbre, politica, lat, lon, metros] of [
  [1500, 'difuso_1km', 43.205, -3.835, 1500],
  [12000, 'difuso_10km', 43.25, -3.85, 12000],
  [150000, 'retenido', 43.5, -3.5, 150000],
  // El vecino que ya funcionaba: por debajo del lado de la malla.
  [999, 'difuso_1km', 43.205, -3.835, 1000],
] as const) {
  test(`N3: una observación con ${incertidumbre} m de incertidumbre de origen se redacta a ${politica} después de subida`, async () => {
    const { cuaderno, movil, obs } = await conObservacion(43.201234, -3.831234, { 'dwc:coordinateUncertaintyInMeters': incertidumbre });
    await sincronizar(movil.local, ana.remoto, op(movil));
    assert.equal((await enServidor(cuaderno, obs))['dwc:decimalLatitude'], 43.201234);
    await movil.escribir('ocurrencia.sensibilidad.fijada', obs, { 'cdc:politicaSensibilidad': politica });
    const r = await sincronizar(movil.local, ana.remoto, op(movil));
    assert.deepEqual(r.redaccionesFallidas, []);
    assert.equal(r.reredactados, 1);
    const arriba = await enServidor(cuaderno, obs);
    assert.equal(arriba['dwc:decimalLatitude'], lat);
    assert.equal(arriba['dwc:decimalLongitude'], lon);
    assert.equal(arriba['dwc:coordinateUncertaintyInMeters'], metros);
    // Y no se repite ni se queja en el ciclo siguiente.
    const otra = await sincronizar(movil.local, ana.remoto, op(movil));
    assert.equal(otra.reredactados, 0);
    assert.deepEqual(otra.redaccionesFallidas, []);
  });
}

test('N3: con incertidumbre grande de origen, endurecer sigue llegando y relajar sigue sin afinar', async () => {
  const { cuaderno, movil, obs } = await conObservacion(43.201234, -3.831234, { 'dwc:coordinateUncertaintyInMeters': 12000 });
  await movil.escribir('ocurrencia.sensibilidad.fijada', obs, { 'cdc:politicaSensibilidad': 'difuso_1km' });
  await sincronizar(movil.local, ana.remoto, op(movil));
  assert.equal((await enServidor(cuaderno, obs))['dwc:decimalLatitude'], 43.205);
  await movil.escribir('ocurrencia.sensibilidad.fijada', obs, { 'cdc:politicaSensibilidad': 'retenido' });
  const dura = await sincronizar(movil.local, ana.remoto, op(movil));
  assert.equal(dura.reredactados, 1);
  assert.equal((await enServidor(cuaderno, obs))['dwc:decimalLatitude'], 43.5);
  await movil.escribir('ocurrencia.sensibilidad.fijada', obs, { 'cdc:politicaSensibilidad': 'difuso_1km' });
  const relajada = await sincronizar(movil.local, ana.remoto, op(movil));
  assert.equal(relajada.reredactados, 0);
  assert.deepEqual(relajada.redaccionesFallidas, []);
  assert.equal((await enServidor(cuaderno, obs))['dwc:decimalLatitude'], 43.5);
});

// --- N8 --------------------------------------------------------------------------------------

test('N8: un apunte que lleva su propia política se endurece cuando se fija otra más estricta', async () => {
  const { cuaderno, movil, obs } = await conObservacion(43.201234, -3.831234, { 'cdc:politicaSensibilidad': 'difuso_1km' });
  await sincronizar(movil.local, ana.remoto, op(movil));
  assert.equal((await enServidor(cuaderno, obs))['dwc:decimalLatitude'], 43.205);
  await movil.escribir('ocurrencia.sensibilidad.fijada', obs, { 'cdc:politicaSensibilidad': 'difuso_10km' });
  const r = await sincronizar(movil.local, ana.remoto, op(movil));
  assert.equal(r.reredactados, 1);
  assert.equal((await enServidor(cuaderno, obs))['dwc:decimalLatitude'], 43.25);
});

test('N8: un parche de posición sin incertidumbre también se endurece', async () => {
  const { cuaderno, movil, obs } = await conObservacion(43.201234, -3.831234);
  await movil.escribir('ocurrencia.sensibilidad.fijada', obs, { 'cdc:politicaSensibilidad': 'difuso_1km' });
  await movil.escribir('ocurrencia.enmendada', obs, { 'dwc:decimalLatitude': 43.207777, 'dwc:decimalLongitude': -3.838888 });
  await sincronizar(movil.local, ana.remoto, op(movil));
  assert.equal((await enServidor(cuaderno, obs, 'ocurrencia.enmendada'))['dwc:decimalLatitude'], 43.205);
  await movil.escribir('ocurrencia.sensibilidad.fijada', obs, { 'cdc:politicaSensibilidad': 'retenido' });
  const r = await sincronizar(movil.local, ana.remoto, op(movil));
  assert.deepEqual(r.redaccionesFallidas, []);
  assert.equal(r.reredactados, 2, 'el alta y el parche');
  assert.equal((await enServidor(cuaderno, obs, 'ocurrencia.enmendada'))['dwc:decimalLatitude'], 43.5);
  assert.equal((await sincronizar(movil.local, ana.remoto, op(movil))).reredactados, 0);
});

// --- N4 --------------------------------------------------------------------------------------

test('N4: una copia manipulada restaurada antes de vincular se contrasta con la nube al sincronizar', async () => {
  const { cuaderno, movil, obs } = await conObservacion(43.2345, -3.8765);
  await movil.escribir('ocurrencia.sensibilidad.fijada', obs, { 'cdc:politicaSensibilidad': 'difuso_10km' });
  await sincronizar(movil.local, ana.remoto, op(movil));
  assert.equal((await enServidor(cuaderno, obs))['dwc:decimalLatitude'], 43.25);

  // Un aparato vacío restaura una copia con la latitud cambiada (misma celda) y después vincula.
  const verdaderos = await movil.almacen.todos();
  const falsos = await Promise.all(verdaderos.map(async (s) => {
    if (s.tipo !== 'ocurrencia.registrada') return s;
    const carga = canonico({ ...JSON.parse(s.carga), 'dwc:decimalLatitude': 43.2346 });
    return { ...s, carga, carga_sha256: await sha256Hex(carga) };
  }));
  const ordenador = await aparato(cuaderno, `orden-${randomUUID().slice(0, 6)}`);
  await ordenador.almacen.anadir(falsos, { verificar: true });
  assert.equal(await latitudDe(ordenador, obs), 43.2346);

  const r = await sincronizar(ordenador.local, ana.remoto, op(ordenador));
  assert.equal(r.corte, undefined);
  assert.deepEqual(r.sinAcreditar, []);
  // Lo falso deja de ser lo vigente: manda lo que la nube tiene, y lo falso queda apartado.
  assert.equal(await latitudDe(ordenador, obs), 43.25);
  assert.equal((await ordenador.almacen.apartados()).length, 1);
  // El aparato no sube nada de eso: en la nube sigue lo del teléfono.
  assert.equal((await enServidor(cuaderno, obs))['dwc:decimalLatitude'], 43.25);
  // Restaurar ahora la copia verdadera sí recupera el original.
  await ordenador.almacen.anadir(verdaderos, { verificar: true });
  assert.equal(await latitudDe(ordenador, obs), 43.2345);
  // Y un ciclo más no cambia nada.
  const otra = await sincronizar(ordenador.local, ana.remoto, op(ordenador));
  assert.deepEqual(otra.sinAcreditar, []);
  assert.equal(await latitudDe(ordenador, obs), 43.2345);
});

test('N4: los vecinos. El teléfono de origen y un aparato que bajó de la nube no cambian', async () => {
  const { cuaderno, movil, obs } = await conObservacion(43.2345, -3.8765);
  await movil.escribir('ocurrencia.sensibilidad.fijada', obs, { 'cdc:politicaSensibilidad': 'difuso_10km' });
  await sincronizar(movil.local, ana.remoto, op(movil));
  const antes = await movil.almacen.todos();
  const r = await sincronizar(movil.local, ana.remoto, op(movil));
  assert.deepEqual(r.sinAcreditar, []);
  assert.deepEqual(await movil.almacen.todos(), antes, 'el teléfono conserva sus originales');
  assert.equal((await movil.almacen.apartados()).length, 0);

  const ordenador = await aparato(cuaderno, `orden-${randomUUID().slice(0, 6)}`);
  await sincronizar(ordenador.local, ana.remoto, op(ordenador));
  assert.equal(await latitudDe(ordenador, obs), 43.25);
  // Una restauración verdadera hecha ANTES de vincular también se queda como está.
  const otro = await aparato(cuaderno, `otro-${randomUUID().slice(0, 6)}`);
  await otro.almacen.anadir(antes, { verificar: true });
  const r2 = await sincronizar(otro.local, ana.remoto, op(otro));
  assert.deepEqual(r2.sinAcreditar, []);
  assert.equal(await latitudDe(otro, obs), 43.2345);
  assert.equal((await otro.almacen.apartados()).length, 0);
});

test('N4: un aparato que bajó una redacción recibe la más gruesa cuando se endurece después', async () => {
  const { cuaderno, movil, obs } = await conObservacion(43.2345, -3.8765);
  await movil.escribir('ocurrencia.sensibilidad.fijada', obs, { 'cdc:politicaSensibilidad': 'difuso_1km' });
  await sincronizar(movil.local, ana.remoto, op(movil));
  const ordenador = await aparato(cuaderno, `orden-${randomUUID().slice(0, 6)}`);
  await sincronizar(ordenador.local, ana.remoto, op(ordenador));
  assert.equal(await latitudDe(ordenador, obs), 43.235);
  await movil.escribir('ocurrencia.sensibilidad.fijada', obs, { 'cdc:politicaSensibilidad': 'retenido' });
  await sincronizar(movil.local, ana.remoto, op(movil));
  const r = await sincronizar(ordenador.local, ana.remoto, op(ordenador));
  assert.deepEqual(r.sinAcreditar, []);
  assert.equal(await latitudDe(ordenador, obs), 43.5);
});

// --- N1 --------------------------------------------------------------------------------------

test('N1: un apunte con un reloj imposible no entra en la nube y nadie se queda sin escribir', async () => {
  const { cuaderno, movil } = await conObservacion(43.2, -3.8);
  await sincronizar(movil.local, ana.remoto, op(movil));
  const ultimo = (await movil.almacen.todos()).at(-1)!;
  const cargaNota = canonico({ 'cdc:cuerpoMarkdown': 'del futuro' });
  const veneno = {
    ...ultimo,
    suceso_id: id(),
    dispositivo_id: 'roto-aaaaaa',
    hlc: '9999999999999-99999-roto-aaaaaa',
    seq: 1,
    tipo: 'nota.escrita',
    sujeto_tipo: 'nota',
    sujeto_id: id(),
    carga: cargaNota,
    carga_sha256: await sha256Hex(cargaNota),
    anterior_sha256: null,
    redactado: false,
    original_sha256: null,
  };
  const { error } = await ana.sb.rpc('subir_sucesos', { p_cuaderno: cuaderno, p_lote: [veneno] });
  assert.ok(error, 'el servidor lo rechaza');
  // Y si un aparato lo tuviera ya (una copia restaurada), sigue escribiendo y sincronizando lo suyo.
  const { redactado: _r, original_sha256: _o, ...local } = veneno;
  await movil.local.anadir([local], { verificar: true });
  const nota = await movil.escribir('nota.escrita', id(), { 'cdc:cuerpoMarkdown': 'después del veneno' });
  assert.ok(Number(nota.hlc.slice(0, 13)) < Date.now() + 60_000);
  const r = await sincronizar(movil.local, ana.remoto, op(movil));
  assert.ok(r.relojesAdelantados.includes('roto-aaaaaa'), 'se avisa del aparato con la hora adelantada');
  const { data } = await ana.sb.from('suceso').select('suceso_id').eq('cuaderno_id', cuaderno).eq('suceso_id', nota.suceso_id);
  assert.equal(data!.length, 1, 'lo propio sí sube');
});
