// La observación sin posición, contra la pila local: lo que la versión 4 de la proyección abre
// (una Occurrence puede no tener coordenada) tiene que cruzar el servidor sin que nadie le
// invente una, y la posición que se pone después tiene que salir ya redactada si es sensible.

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, afterEach, before, test } from 'node:test';

import { sincronizar } from '../../cliente/src/sinc/motor.ts';
import type { Opciones } from '../../cliente/src/sinc/motor.ts';
import { ALCANCE_POR_DEFECTO } from '../../cliente/src/sinc/redaccion.ts';
import { administrador, aparato, despedir, id, persona, vaciarCuaderno } from './apoyo.ts';
import type { Aparato, Persona } from './apoyo.ts';

let ana: Persona;
before(async () => {
  ana = await persona('ana-sinpos');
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

const op = (a: Aparato): Opciones => ({ cuaderno: a.cuaderno, miDispositivo: a.dispositivo, rol: 'propietario', alcance: ALCANCE_POR_DEFECTO });

async function sinPosicion() {
  const cuaderno = id();
  const movil = await aparato(cuaderno, `movil-${randomUUID().slice(0, 6)}`);
  await movil.escribir('cuaderno.declarado', cuaderno, { 'cdc:nombre': 'Sin posición', 'dwc:recordedBy': 'Ana' });
  const salida = id();
  await movil.escribir('salida.iniciada', salida, { 'dwc:eventDate': '2026-12-21T09:00:00+01:00', 'cdc:zonaHoraria': 'Europe/Madrid' });
  const obs = id();
  await movil.escribir('ocurrencia.registrada', obs, { 'dwc:eventID': salida, 'dwc:recordedBy': 'Ana', 'dwc:occurrenceRemarks': 'Seta parda bajo un haya' });
  assert.equal((await ana.sb.rpc('crear_cuaderno', { p_cuaderno: cuaderno, p_nombre: 'Sin posición' })).error, null);
  return { cuaderno, movil, obs };
}

async function cargas(cuaderno: string, obs: string, tipo: string): Promise<Record<string, unknown>[]> {
  const { data } = await ana.sb.from('suceso').select('carga').eq('cuaderno_id', cuaderno).eq('tipo', tipo).eq('sujeto_id', obs).order('hlc');
  return (data ?? []).map((d) => JSON.parse(d.carga));
}

const fila = async (a: Aparato, obs: string) => (await a.almacen.filas('proy_ocurrencia')).find((f) => f['dwc:occurrenceID'] === obs)!;

test('una observación sin posición sube, baja a otro aparato y nadie le inventa coordenadas', async () => {
  const { cuaderno, movil, obs } = await sinPosicion();
  const r = await sincronizar(movil.local, ana.remoto, op(movil));
  assert.equal(r.corte, undefined);
  assert.deepEqual(r.redaccionesFallidas, []);
  const [alta] = await cargas(cuaderno, obs, 'ocurrencia.registrada');
  for (const t of ['dwc:decimalLatitude', 'dwc:decimalLongitude', 'dwc:coordinateUncertaintyInMeters']) {
    assert.equal(alta[t] ?? null, null, `${t} en el servidor`);
  }
  const portatil = await aparato(cuaderno, `portatil-${randomUUID().slice(0, 6)}`);
  const bajada = await sincronizar(portatil.local, ana.remoto, op(portatil));
  assert.equal(bajada.corte, undefined);
  assert.deepEqual(bajada.atascados, []);
  const f = await fila(portatil, obs);
  assert.equal(f['dwc:occurrenceRemarks'], 'Seta parda bajo un haya');
  assert.equal(f['dwc:decimalLatitude'] ?? null, null);
});

test('marcarla sensible sin posición no falla, y la posición puesta después sube ya redactada', async () => {
  const { cuaderno, movil, obs } = await sinPosicion();
  await movil.escribir('ocurrencia.sensibilidad.fijada', obs, { 'cdc:politicaSensibilidad': 'difuso_1km' });
  const r1 = await sincronizar(movil.local, ana.remoto, op(movil));
  assert.equal(r1.corte, undefined);
  assert.deepEqual(r1.redaccionesFallidas, []);
  await movil.escribir('ocurrencia.enmendada', obs, { 'dwc:decimalLatitude': 43.201234, 'dwc:decimalLongitude': -3.831234, 'dwc:coordinateUncertaintyInMeters': 8 });
  const r2 = await sincronizar(movil.local, ana.remoto, op(movil));
  assert.equal(r2.corte, undefined);
  assert.deepEqual(r2.redaccionesFallidas, []);
  const [parche] = await cargas(cuaderno, obs, 'ocurrencia.enmendada');
  // En el aparato, el punto exacto; en el servidor, el centro de la celda de 1 km y su incertidumbre.
  assert.equal((await fila(movil, obs))['dwc:decimalLatitude'], 43.201234);
  assert.equal(parche['dwc:decimalLatitude'], 43.205);
  assert.equal(parche['dwc:decimalLongitude'], -3.835);
  assert.ok(Number(parche['dwc:coordinateUncertaintyInMeters']) >= 1000, String(parche['dwc:coordinateUncertaintyInMeters']));
});

test('quitar la posición de una observación ya subida la quita también del servidor', async () => {
  const { cuaderno, movil, obs } = await sinPosicion();
  await movil.escribir('ocurrencia.enmendada', obs, { 'dwc:decimalLatitude': 43.201234, 'dwc:decimalLongitude': -3.831234, 'dwc:coordinateUncertaintyInMeters': 8 });
  await sincronizar(movil.local, ana.remoto, op(movil));
  await movil.escribir('ocurrencia.enmendada', obs, { 'dwc:decimalLatitude': null, 'dwc:decimalLongitude': null, 'dwc:coordinateUncertaintyInMeters': null });
  const r = await sincronizar(movil.local, ana.remoto, op(movil));
  assert.equal(r.corte, undefined);
  assert.deepEqual(r.redaccionesFallidas, []);
  const parches = await cargas(cuaderno, obs, 'ocurrencia.enmendada');
  assert.equal(parches.length, 2);
  assert.equal(parches[1]['dwc:decimalLatitude'], null);
  const portatil = await aparato(cuaderno, `portatil-${randomUUID().slice(0, 6)}`);
  await sincronizar(portatil.local, ana.remoto, op(portatil));
  assert.equal((await fila(portatil, obs))['dwc:decimalLatitude'] ?? null, null);
});
