// La mudanza entre dos direcciones, ensayada con dos almacenes: el de la dirección antigua y el
// de la nueva. Lo que el navegador añade (dos orígenes de verdad, OPFS) se ensaya aparte.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Almacen } from '../../nucleo/registro-ts/almacen.ts';
import { empaquetarCopia, leerCopia } from '../../nucleo/registro-ts/copia.ts';
import { abrirSqliteNode } from '../../nucleo/registro-ts/sqlite-node.ts';
import { comprobarCopia, describir } from './mudanza-logica.ts';

async function sha256(b: Uint8Array): Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(b).buffer))).map((x) => x.toString(16).padStart(2, '0')).join('');
}

async function origen() {
  const almacen = await Almacen.abrir(await abrirSqliteNode());
  const medios = new Map<string, Uint8Array>();
  return {
    almacen,
    medios,
    aparato: {
      sucesos: () => almacen.todos(),
      huellaDe: async (h: string) => (medios.has(h) ? sha256(medios.get(h)!) : null),
    },
  };
}

async function cuadernoAntiguo() {
  const viejo = await origen();
  const e = await viejo.almacen.escritor('c0000000-0000-4000-8000-000000000001', 'movil-aaaaaa');
  const escribir = async (tipo: string, sujeto: string, carga: Record<string, unknown>) => viejo.almacen.anadir([await e.escribir(tipo, sujeto, carga)], { verificar: false });
  await escribir('cuaderno.declarado', 'c0000000-0000-4000-8000-000000000001', { 'cdc:nombre': 'Antiguo', 'dwc:recordedBy': 'Ana' });
  await escribir('salida.iniciada', 'e1', { 'dwc:eventDate': '2026-12-20T09:00:00+01:00', 'cdc:zonaHoraria': 'Europe/Madrid' });
  await escribir('ocurrencia.registrada', 'o1', { 'dwc:eventID': 'e1', 'dwc:recordedBy': 'Ana', 'dwc:decimalLatitude': 43.2, 'dwc:decimalLongitude': -3.8, 'dwc:coordinateUncertaintyInMeters': 8 });
  const ficheros: [string, Uint8Array, string][] = [
    ['StillImage', new Uint8Array(4000).fill(1), 'image/jpeg'],
    ['StillImage', new Uint8Array(5000).fill(2), 'image/jpeg'],
    ['Sound', new Uint8Array(9000).fill(3), 'audio/wav'],
  ];
  for (const [i, [tipo, bytes, formato]] of ficheros.entries()) {
    const hash = await sha256(bytes);
    viejo.medios.set(hash, bytes);
    await escribir('medio.adjuntado', `m${i}`, { 'dwc:occurrenceID': 'o1', 'dc:type': tipo, 'dcterms:format': formato, 'cdc:hashSha256': hash, 'cdc:bytes': bytes.length });
  }
  await escribir('nota.escrita', 'n1', { 'dwc:eventID': 'e1', 'cdc:cuerpoMarkdown': 'Una nota' });
  await escribir('nota.escrita', 'n2', { 'dwc:eventID': 'e1', 'cdc:cuerpoMarkdown': 'Otra nota' });
  return viejo;
}

const exportar = async (o: Awaited<ReturnType<typeof origen>>) =>
  (await empaquetarCopia({ sucesos: await o.almacen.todos(), cuadernoId: null, dispositivoId: null, medio: async (h) => o.medios.get(h) ?? null })).blob;

async function importar(copia: Blob, o: Awaited<ReturnType<typeof origen>>) {
  const leida = await leerCopia(copia);
  await o.almacen.anadir(leida.sucesos, { verificar: true });
  for (const [hash, entrada] of leida.medios) {
    const datos = await entrada.leer();
    if ((await sha256(datos)) === hash && !o.medios.has(hash)) o.medios.set(hash, datos);
  }
  return leida;
}

test('mudanza completa: recuentos y huellas coinciden, y la dirección antigua queda intacta', async () => {
  const viejo = await cuadernoAntiguo();
  const antes = JSON.stringify(await viejo.almacen.todos());
  const copia = await exportar(viejo);
  const nuevo = await origen();

  // Antes de importar, la comprobación dice que falta todo: no da un «completa» por defecto.
  const vacia = await comprobarCopia(await leerCopia(copia), nuevo.aparato);
  assert.equal(vacia.completa, false);
  assert.equal(vacia.sucesos.presentes, 0);

  const leida = await importar(copia, nuevo);
  const c = await comprobarCopia(leida, nuevo.aparato);
  assert.equal(c.completa, true, describir(c));
  assert.deepEqual(c.sucesos, { enCopia: 8, presentes: 8, faltan: 0, distintos: 0 });
  assert.deepEqual(c.notas, { enCopia: 2, presentes: 2 });
  assert.deepEqual(c.observaciones, { enCopia: 1, presentes: 1 });
  assert.deepEqual(c.fotos, { enCopia: 2, presentes: 2, corruptas: 0 });
  assert.deepEqual(c.audios, { enCopia: 1, presentes: 1, corruptos: 0 });
  assert.deepEqual(await nuevo.almacen.proyeccion(), await viejo.almacen.proyeccion());
  // La vuelta atrás es no haber tocado nada: el origen antiguo sigue como estaba.
  assert.equal(JSON.stringify(await viejo.almacen.todos()), antes);
  assert.equal(viejo.medios.size, 3);
});

test('importar dos veces no duplica; importar a medias se nota y se completa repitiendo', async () => {
  const viejo = await cuadernoAntiguo();
  const copia = await exportar(viejo);
  const nuevo = await origen();
  const leida = await importar(copia, nuevo);
  await importar(copia, nuevo);
  assert.equal((await nuevo.almacen.todos()).length, 8);
  assert.equal(nuevo.medios.size, 3);

  // Un fichero que no llegó, y otro que llegó roto.
  const [h1, h2] = [...nuevo.medios.keys()];
  nuevo.medios.delete(h1);
  nuevo.medios.set(h2, new Uint8Array(10));
  const mal = await comprobarCopia(leida, nuevo.aparato);
  assert.equal(mal.completa, false);
  assert.equal(mal.fotos.presentes + mal.audios.presentes, 1);
  assert.equal(mal.fotos.corruptas + mal.audios.corruptos, 1);
  nuevo.medios.delete(h2);
  await importar(copia, nuevo);
  assert.equal((await comprobarCopia(leida, nuevo.aparato)).completa, true);
});

test('lo apuntado en la dirección antigua después de mudarse llega con una segunda copia', async () => {
  const viejo = await cuadernoAntiguo();
  const nuevo = await origen();
  await importar(await exportar(viejo), nuevo);
  const e = await viejo.almacen.escritor('c0000000-0000-4000-8000-000000000001', 'movil-aaaaaa');
  await viejo.almacen.anadir([await e.escribir('nota.escrita', 'n3', { 'dwc:eventID': 'e1', 'cdc:cuerpoMarkdown': 'Tardía' })], { verificar: false });
  const segunda = await exportar(viejo);
  assert.equal((await comprobarCopia(await leerCopia(segunda), nuevo.aparato)).sucesos.faltan, 1);
  const leida = await importar(segunda, nuevo);
  assert.equal((await comprobarCopia(leida, nuevo.aparato)).completa, true);
  assert.equal((await nuevo.almacen.todos()).length, 9);
});

test('una copia a la que ya le faltaba una foto lo dice, y no cuenta como incompleta la mudanza', async () => {
  const viejo = await cuadernoAntiguo();
  viejo.medios.delete([...viejo.medios.keys()][0]);
  const copia = await exportar(viejo);
  const nuevo = await origen();
  const c = await comprobarCopia(await importar(copia, nuevo), nuevo.aparato);
  assert.equal(c.sinFicheroEnCopia, 1);
  assert.equal(c.completa, true);
  assert.match(describir(c), /ya faltaban en la copia/);
});
