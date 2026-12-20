// Perder el teléfono y recuperarlo todo. De punta a punta contra la pila local.
//
// El caso que más importa a quien confía décadas de campo a la aplicación: el teléfono subió lo
// que pudo, apuntó más sin cobertura, la persona sacó una copia (o no) y el teléfono se perdió.
// Un teléfono nuevo baja el cuaderno de la nube —con las posiciones sensibles generalizadas— y
// después restaura la copia: recupera los originales y sube lo que la nube nunca vio, sin
// duplicar nada y sin que la nube reciba una posición sensible. Un tercer aparato lo ve todo.
//
// Antes de este cambio, el último paso paraba la restauración entera (docs/sincronizacion/diseno.md,
// «Límites conocidos»).

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { sincronizar } from '../../cliente/src/sinc/motor.ts';
import { ALCANCE_POR_DEFECTO } from '../../cliente/src/sinc/redaccion.ts';
import { empaquetarCopia, leerCopia } from '../../nucleo/registro-ts/copia.ts';
import { aparato, despedir, id, jpegFicticio, persona } from './apoyo.ts';
import type { Aparato, Persona } from './apoyo.ts';

let elisa: Persona;
before(async () => {
  elisa = await persona('elisa-recupera');
});
after(async () => {
  await despedir(elisa);
});

async function sacarCopia(a: Aparato): Promise<Blob> {
  return (await empaquetarCopia({
    sucesos: await a.almacen.todos(),
    cuadernoId: a.cuaderno,
    dispositivoId: a.dispositivo,
    medio: async (h) => (a.medios.has(h) ? new Uint8Array(await a.medios.get(h)!.arrayBuffer()) : null),
  })).blob;
}

/** Lo que hace `importarCopia` (cliente/src/copia.ts) con el almacén y los medios del aparato. */
async function restaurar(copia: Blob, a: Aparato) {
  const leida = await leerCopia(copia);
  const informe = await a.almacen.anadir(leida.sucesos, { verificar: true });
  let medios = 0;
  for (const [hash, entrada] of leida.medios) {
    if (a.medios.has(hash)) continue;
    a.medios.set(hash, new Blob([await entrada.leer()], { type: 'image/jpeg' }));
    medios += 1;
  }
  return { ...informe, medios };
}

test('teléfono perdido: el nuevo baja de la nube, restaura la copia, recupera originales y sube lo pendiente', async () => {
  const cuaderno = id();
  const op = (d: string) => ({ cuaderno, miDispositivo: d, rol: 'propietario' as const, alcance: ALCANCE_POR_DEFECTO });

  // --- El teléfono de siempre ---------------------------------------------------------------
  const viejo = await aparato(cuaderno, 'elisa-movil-1');
  await viejo.escribir('cuaderno.declarado', cuaderno, { 'cdc:nombre': 'Setas', 'dwc:recordedBy': 'Elisa' });
  const salida = id();
  await viejo.escribir('salida.iniciada', salida, { 'dwc:eventDate': '2026-10-04T09:00:00+02:00', 'cdc:zonaHoraria': 'Europe/Madrid' });
  const seta = id();
  await viejo.escribir('ocurrencia.registrada', seta, {
    'dwc:eventID': salida, 'dwc:recordedBy': 'Elisa', 'dwc:decimalLatitude': 43.20117, 'dwc:decimalLongitude': -3.83112,
    'dwc:coordinateUncertaintyInMeters': 7, 'cdc:altitudGpsElipsoidal': 512,
  });
  await viejo.escribir('ocurrencia.sensibilidad.fijada', seta, { 'cdc:politicaSensibilidad': 'difuso_1km' });
  await viejo.adjuntar(seta, new Blob([jpegFicticio(300_000, 11, true)], { type: 'image/jpeg' }), 'StillImage', { GPSLatitude: 43.20117 });
  assert.equal((await elisa.sb.rpc('crear_cuaderno', { p_cuaderno: cuaderno, p_nombre: 'Setas' })).error, null);
  const subida = await sincronizar(viejo.local, elisa.remoto, op('elisa-movil-1'));
  assert.equal(subida.corte, undefined);
  assert.equal(subida.subidos, 5);

  // Sin cobertura: dos notas y otra foto que la nube no verá nunca desde este teléfono.
  await viejo.escribir('nota.escrita', id(), { 'dwc:eventID': salida, 'dwc:occurrenceID': seta, 'cdc:cuerpoMarkdown': 'Láminas libres' });
  await viejo.escribir('nota.escrita', id(), { 'dwc:eventID': salida, 'dwc:occurrenceID': seta, 'cdc:cuerpoMarkdown': 'Olor anisado' });
  const fotoTardia = await viejo.adjuntar(seta, new Blob([jpegFicticio(250_000, 12, true)], { type: 'image/jpeg' }), 'StillImage');
  const copia = await sacarCopia(viejo);
  const registroDelPerdido = await viejo.almacen.todos();
  // … y el teléfono se pierde. `viejo` no se vuelve a usar.

  // --- Teléfono nuevo: primero la nube -------------------------------------------------------
  const nuevo = await aparato(cuaderno, 'elisa-movil-2');
  const baja = await sincronizar(nuevo.local, elisa.remoto, op('elisa-movil-2'));
  assert.equal(baja.corte, undefined);
  assert.equal(baja.bajados, 5);
  const generalizada = await nuevo.almacen.fila('proy_ocurrencia', seta);
  assert.equal(generalizada?.['dwc:decimalLatitude'], 43.205, 'de la nube llega la posición generalizada');

  // --- Después, la copia ---------------------------------------------------------------------
  const r = await restaurar(copia, nuevo);
  assert.equal(r.nuevos, 3, 'las dos notas y la foto que nunca subieron');
  assert.equal(r.sustituidos, 2, 'la observación sensible y la foto con EXIF recuperan su original');
  // Bajar el cuaderno trae el registro, no los ficheros (se piden al abrir la foto): los dos
  // originales, con su EXIF íntegro, llegan de la copia.
  assert.equal(r.medios, 2);
  assert.deepEqual(await nuevo.almacen.todos(), registroDelPerdido, 'el registro es el del teléfono perdido, apunte por apunte');
  const exacta = await nuevo.almacen.fila('proy_ocurrencia', seta);
  assert.equal(exacta?.['dwc:decimalLatitude'], 43.20117);

  // --- Sube lo que la nube no tenía, desde el teléfono nuevo ------------------------------
  const sube = await sincronizar(nuevo.local, elisa.remoto, op('elisa-movil-2'));
  assert.equal(sube.corte, undefined);
  assert.equal(sube.subidos, 3);
  assert.ok(sube.archivosSubidos >= 1);
  // Repetir no sube nada más.
  const otraVez = await sincronizar(nuevo.local, elisa.remoto, op('elisa-movil-2'));
  assert.deepEqual([otraVez.subidos, otraVez.bajados, otraVez.archivosSubidos], [0, 0, 0]);

  // La nube no ha recibido la posición exacta en ningún momento.
  const { data: arriba } = await elisa.sb.from('suceso').select('carga').eq('cuaderno_id', cuaderno);
  assert.equal(arriba?.length, 8);
  assert.ok(arriba!.every((f) => !JSON.stringify(f.carga).includes('43.20117')), 'ninguna posición exacta en el servidor');
  assert.ok(arriba!.every((f) => !JSON.stringify(f.carga).includes('GPSLatitude')), 'ningún EXIF en el servidor');
  const { data: objetos } = await elisa.sb.from('objeto').select('hash,clase').eq('cuaderno_id', cuaderno);
  assert.ok(objetos!.some((o) => o.hash === fotoTardia && o.clase === 'original'), 'la foto tardía está en la nube');

  // --- Un tercer aparato (el ordenador) lo ve todo ---------------------------------------
  const pc = await aparato(cuaderno, 'elisa-pc');
  const pcBaja = await sincronizar(pc.local, elisa.remoto, op('elisa-pc'));
  assert.equal(pcBaja.bajados, 8);
  const notas = (await pc.almacen.filas('proy_nota')).map((n) => n['cdc:cuerpoMarkdown']).sort();
  assert.deepEqual(notas, ['Láminas libres', 'Olor anisado']);
});

test('una copia más antigua que la nube no quita ni duplica nada', async () => {
  const cuaderno = id();
  const op = (d: string) => ({ cuaderno, miDispositivo: d, rol: 'propietario' as const, alcance: ALCANCE_POR_DEFECTO });
  const movil = await aparato(cuaderno, 'elisa-movil-a');
  await movil.escribir('cuaderno.declarado', cuaderno, { 'cdc:nombre': 'Aves', 'dwc:recordedBy': 'Elisa' });
  const salida = id();
  await movil.escribir('salida.iniciada', salida, { 'dwc:eventDate': '2026-10-05T08:00:00+02:00', 'cdc:zonaHoraria': 'Europe/Madrid' });
  const antigua = await sacarCopia(movil);
  for (let i = 0; i < 3; i += 1) await movil.escribir('nota.escrita', id(), { 'dwc:eventID': salida, 'cdc:cuerpoMarkdown': `Nota ${i}` });
  assert.equal((await elisa.sb.rpc('crear_cuaderno', { p_cuaderno: cuaderno, p_nombre: 'Aves' })).error, null);
  await sincronizar(movil.local, elisa.remoto, op('elisa-movil-a'));

  const otro = await aparato(cuaderno, 'elisa-movil-b');
  await sincronizar(otro.local, elisa.remoto, op('elisa-movil-b'));
  const antes = await otro.almacen.todos();
  const r = await restaurar(antigua, otro);
  assert.deepEqual([r.nuevos, r.repetidos, r.sustituidos ?? 0], [0, 2, 0]);
  assert.deepEqual(await otro.almacen.todos(), antes);
  const s = await sincronizar(otro.local, elisa.remoto, op('elisa-movil-b'));
  assert.deepEqual([s.subidos, s.bajados], [0, 0]);
});
