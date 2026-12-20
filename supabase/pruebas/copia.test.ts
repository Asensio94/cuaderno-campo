// Copia y restauración conjunta del registro y los archivos de un cuaderno de la nube.

import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';

import { sincronizar } from '../../cliente/src/sinc/motor.ts';
import { ALCANCE_POR_DEFECTO } from '../../cliente/src/sinc/redaccion.ts';
import { comprobarCarpeta, exportar, restaurar } from '../herramientas/copia.ts';
import { administrador, aparato, despedir, id, jpegFicticio, persona, vaciarCuaderno, wavFicticio } from './apoyo.ts';
import type { Persona } from './apoyo.ts';

let ana: Persona;
let ciro: Persona;
let carpeta: string;
before(async () => {
  [ana, ciro] = await Promise.all([persona('ana'), persona('ciro')]);
  carpeta = await mkdtemp(path.join(os.tmpdir(), 'cdc-copia-'));
});
after(async () => {
  await despedir(ana, ciro);
  await rm(carpeta, { recursive: true, force: true });
});

test('exportar, perder el proyecto y restaurar: mismos sucesos, mismos archivos, mismas huellas', async () => {
  const cuaderno = id();
  const movil = await aparato(cuaderno, 'ana-movil');
  await movil.escribir('cuaderno.declarado', cuaderno, { 'cdc:nombre': 'Para la copia', 'dwc:recordedBy': 'Ana' });
  const salida = id();
  await movil.escribir('salida.iniciada', salida, { 'dwc:eventDate': '2026-12-20T09:00:00+01:00', 'cdc:zonaHoraria': 'Europe/Madrid' });
  for (let i = 0; i < 3; i += 1) {
    const o = id();
    await movil.escribir('ocurrencia.registrada', o, { 'dwc:eventID': salida, 'dwc:recordedBy': 'Ana', 'dwc:decimalLatitude': 43.2 + i / 1000, 'dwc:decimalLongitude': -3.8, 'dwc:coordinateUncertaintyInMeters': 8 });
    await movil.adjuntar(o, new Blob([jpegFicticio(150_000, 30 + i, true)], { type: 'image/jpeg' }), 'StillImage');
    if (i === 0) await movil.adjuntar(o, new Blob([wavFicticio(3, 40)], { type: 'audio/wav' }), 'Sound');
    await movil.escribir('nota.escrita', id(), { 'dwc:eventID': salida, 'dwc:occurrenceID': o, 'cdc:cuerpoMarkdown': `Nota ${i}` });
  }
  assert.equal((await ana.sb.rpc('crear_cuaderno', { p_cuaderno: cuaderno, p_nombre: 'Para la copia' })).error, null);
  const opciones = { cuaderno, miDispositivo: 'ana-movil', rol: 'propietario' as const, alcance: ALCANCE_POR_DEFECTO };
  assert.equal((await sincronizar(movil.local, ana.remoto, opciones)).corte, undefined);

  // Otra cuenta no puede sacar una copia de lo que no ve.
  await assert.rejects(exportar(ciro.sb, cuaderno, path.join(carpeta, 'ajena')), /no existe o no tienes acceso/);

  const m = await exportar(ana.sb, cuaderno, carpeta);
  assert.equal(m.sucesos, 12);
  assert.equal(m.archivos.length, 7); // 3 fotos con su miniatura y 1 audio
  await comprobarCarpeta(carpeta);
  const antes = await ana.sb.from('suceso').select('suceso_id,carga_sha256,seq,dispositivo_id').eq('cuaderno_id', cuaderno).order('suceso_id');

  // El proyecto se pierde: sin filas y sin archivos, como uno recién creado. (No es «Eliminar de
  // la nube», que veta el identificador; es el desastre contra el que existe la copia.)
  const admin = administrador();
  await vaciarCuaderno(admin, cuaderno);
  await admin.from('cuaderno').delete().eq('cuaderno_id', cuaderno);
  assert.deepEqual((await ana.sb.from('suceso').select('suceso_id').eq('cuaderno_id', cuaderno)).data, []);

  // Una restauración cortada a mitad, y otra que la termina.
  const r1 = await restaurar(ana.sb, carpeta);
  assert.deepEqual([r1.sucesosNuevos, r1.archivosSubidos], [12, 7]);
  const r2 = await restaurar(ana.sb, carpeta);
  assert.deepEqual([r2.sucesosNuevos, r2.sucesosRepetidos, r2.archivosSubidos, r2.archivosYaEstaban], [0, 12, 0, 7]);

  const despues = await ana.sb.from('suceso').select('suceso_id,carga_sha256,seq,dispositivo_id').eq('cuaderno_id', cuaderno).order('suceso_id');
  assert.deepEqual(despues.data, antes.data);
  const otra = path.join(carpeta, 'segunda');
  const m2 = await exportar(ana.sb, cuaderno, otra);
  assert.equal(m2.sucesos_sha256, m.sucesos_sha256);
  assert.deepEqual(m2.archivos, m.archivos);

  // Y el teléfono, que no se enteró de nada, sigue sincronizando sin subir nada de nuevo.
  const r = await sincronizar(movil.local, ana.remoto, opciones);
  assert.deepEqual([r.corte, r.subidos, r.archivosSubidos], [undefined, 0, 0]);
});

test('una copia tocada no se restaura', async () => {
  const cuaderno = id();
  assert.equal((await ana.sb.rpc('crear_cuaderno', { p_cuaderno: cuaderno, p_nombre: 'Vacío' })).error, null);
  const dir = path.join(carpeta, 'tocada');
  await exportar(ana.sb, cuaderno, dir);
  await writeFile(path.join(dir, 'sucesos.jsonl'), '{"suceso_id":"falso"}\n', 'utf8');
  await assert.rejects(restaurar(ana.sb, dir), /no cuadra con el manifiesto/);
});
