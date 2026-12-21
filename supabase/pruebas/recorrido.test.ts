// El recorrido que manda: una seta apuntada sin cobertura en el teléfono, vista y completada
// después en el ordenador. De punta a punta contra la pila local, con los dos aparatos de
// mentira (apoyo.ts). Lo que añade el navegador —OPFS, la pantalla— se ensaya aparte.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { ErrorRemoto, pendiente, sincronizar } from '../../cliente/src/sinc/motor.ts';
import { ALCANCE_POR_DEFECTO } from '../../cliente/src/sinc/redaccion.ts';
import { aparato, despedir, id, jpegFicticio, persona } from './apoyo.ts';
import type { Persona } from './apoyo.ts';

let elisa: Persona;
let pablo: Persona;
before(async () => {
  [elisa, pablo] = await Promise.all([persona('elisa-ficticia'), persona('pablo-ficticio')]);
});
after(async () => {
  await despedir(elisa, pablo);
});

test('seta sin cobertura en el teléfono, ficha y fotos después en el ordenador, nota completada', async () => {
  const cuaderno = id();
  const movil = await aparato(cuaderno, 'elisa-movil');
  const op = (dispositivo: string) => ({ cuaderno, miDispositivo: dispositivo, rol: 'propietario' as const, alcance: ALCANCE_POR_DEFECTO });

  // --- En el monte, sin cobertura y sin haber activado nada -------------------------------
  await movil.escribir('cuaderno.declarado', cuaderno, { 'cdc:nombre': 'Setas de Elisa', 'dwc:recordedBy': 'Elisa' });
  const salida = id();
  await movil.escribir('salida.iniciada', salida, { 'dwc:eventDate': '2026-12-20T10:00:00+01:00', 'cdc:zonaHoraria': 'Europe/Madrid', 'dwc:locality': 'Hayedo ficticio' });
  const seta = id();
  await movil.escribir('ocurrencia.registrada', seta, {
    'dwc:eventID': salida, 'dwc:recordedBy': 'Elisa', 'dwc:decimalLatitude': 43.2011, 'dwc:decimalLongitude': -3.8311, 'dwc:coordinateUncertaintyInMeters': 12,
    'dwc:occurrenceRemarks': 'Seta blanca en corro, en el prado',
    // La ficha manual de hongos: caracteres de campo, sin ningún modelo.
    'dwc:dynamicProperties': { hongo: { himenoforo: 'laminas', anillo: 'si', volva: 'no', olor: 'anisado' } },
  });
  const fotos = [];
  for (const k of [1, 2, 3]) fotos.push(await movil.adjuntar(seta, new Blob([jpegFicticio(400_000, 50 + k, true)], { type: 'image/jpeg' }), 'StillImage', { GPSLatitude: 43.2011 }));
  const nota = id();
  await movil.escribir('nota.escrita', nota, { 'dwc:eventID': salida, 'dwc:occurrenceID': seta, 'cdc:cuerpoMarkdown': 'Mirar en la guía: ¿Agaricus?' });

  // Nada ha salido: el servidor no sabe que este cuaderno existe.
  assert.deepEqual((await elisa.sb.from('cuaderno').select('cuaderno_id')).data, []);
  // Un ciclo antes de activar no sube nada: sin cuaderno en la nube, el servidor dice que no.
  const antes = await sincronizar(movil.local, elisa.remoto, op('elisa-movil'));
  assert.equal(antes.corte?.clase, 'permiso');
  assert.equal(antes.subidos, 0);
  // Lo que la pantalla enseña antes de activar: cuánto saldría.
  const saldria = await pendiente(movil.local, []);
  assert.deepEqual([saldria.sucesos, saldria.medios], [7, 3]);
  assert.equal(saldria.bytes, 1_200_000);

  // --- Vuelve la red; activa la sincronización --------------------------------------------
  assert.equal((await elisa.sb.rpc('crear_cuaderno', { p_cuaderno: cuaderno, p_nombre: 'Setas de Elisa' })).error, null);
  // La cobertura se va a mitad de la segunda foto.
  let subidas = 0;
  const flojo = new Proxy(elisa.remoto, {
    get(objetivo, propiedad) {
      const original = objetivo[propiedad as keyof typeof objetivo] as (...a: unknown[]) => unknown;
      if (propiedad !== 'subirArchivo') return original;
      return (...args: unknown[]) => {
        subidas += 1;
        return subidas === 4 ? Promise.reject(new ErrorRemoto('red', 'sin cobertura')) : original.apply(objetivo, args);
      };
    },
  });
  const cortado = await sincronizar(movil.local, flojo, op('elisa-movil'));
  assert.equal(cortado.corte?.clase, 'red');
  assert.equal(cortado.subidos, 7);
  const entero = await sincronizar(movil.local, elisa.remoto, op('elisa-movil'));
  assert.equal(entero.corte, undefined);
  assert.equal(cortado.archivosSubidos + entero.archivosSubidos, 3);

  // --- En el ordenador, con la guía al lado -----------------------------------------------
  const pc = await aparato(cuaderno, 'elisa-pc');
  const baja = await sincronizar(pc.local, elisa.remoto, op('elisa-pc'));
  assert.equal(baja.bajados, 7);
  const ficha = await pc.almacen.fila('proy_ocurrencia', seta);
  assert.deepEqual(ficha?.['dwc:dynamicProperties'], { hongo: { himenoforo: 'laminas', anillo: 'si', volva: 'no', olor: 'anisado' } });
  assert.equal(ficha?.['dwc:occurrenceRemarks'], 'Seta blanca en corro, en el prado');
  const medios = (await pc.almacen.filas('proy_medio')).filter((m) => m['dwc:occurrenceID'] === seta);
  assert.equal(medios.length, 3);
  // Las tres fotos, miniatura y entera, sin metadatos de ubicación.
  for (const h of fotos) {
    assert.ok((await elisa.remoto.bajarArchivo(cuaderno, h, 'mini')).size > 0);
    const entera = new TextDecoder('latin1').decode(new Uint8Array(await (await elisa.remoto.bajarArchivo(cuaderno, h, 'original')).arrayBuffer()));
    assert.ok(!entera.includes('GPS'));
  }
  assert.ok(!JSON.stringify(medios).includes('GPS'));

  // Completa la nota y añade otra. Ninguna identificación ni juicio lo pone la aplicación.
  await pc.escribir('nota.revisada', nota, { 'cdc:cuerpoMarkdown': 'Guía, p. 212: Agaricus arvensis, por el olor anisado y el anillo doble. Sin confirmar.' });
  await pc.escribir('nota.escrita', id(), { 'dwc:eventID': salida, 'dwc:occurrenceID': seta, 'cdc:cuerpoMarkdown': 'Volver en primavera.' });
  assert.equal((await sincronizar(pc.local, elisa.remoto, op('elisa-pc'))).subidos, 2);
  assert.deepEqual(await pc.almacen.filas('proy_identificacion'), []);

  // --- De vuelta en el teléfono ----------------------------------------------------------
  const vuelta = await sincronizar(movil.local, elisa.remoto, op('elisa-movil'));
  assert.equal(vuelta.bajados, 2);
  assert.match(String((await movil.almacen.fila('proy_nota', nota))?.['cdc:cuerpoMarkdown']), /Agaricus arvensis/);
  assert.equal((await movil.almacen.filas('proy_nota')).length, 2);
  // En el teléfono las fotos siguen siendo las suyas, con sus metadatos.
  assert.equal(movil.medios.size, 3);

  // Y Pablo, que tiene su cuenta y no ha sido invitado, no ve nada de esto.
  assert.deepEqual((await pablo.sb.from('suceso').select('suceso_id').eq('cuaderno_id', cuaderno)).data, []);
  assert.notEqual((await pablo.sb.storage.from('medios').download(`${cuaderno}/mini/${fotos[0]}`)).error, null);
});
