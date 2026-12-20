// Sincronización contra la pila local: permisos en servidor, el ciclo del motor y sus cortes.
//
//   npx supabase start      (una vez)
//   npm run prueba:sinc
//
// Tres cuentas ficticias: Ana (propietaria), Berta (invitada) y Ciro (ajeno, nadie le invita).
// Cada bloque crea su cuaderno y no depende de los demás.

import assert from 'node:assert/strict';
import { after, afterEach, before, describe, test } from 'node:test';

import { ErrorRemoto, sincronizar } from '../../cliente/src/sinc/motor.ts';
import type { Opciones } from '../../cliente/src/sinc/motor.ts';
import { ALCANCE_POR_DEFECTO } from '../../cliente/src/sinc/redaccion.ts';
import { datosDe } from '../../nucleo/registro-ts/suceso.ts';
import {
  administrador,
  aparato,
  conFallo,
  despedir,
  id,
  jpegFicticio,
  persona,
  vaciarCuaderno,
  wavFicticio,
} from './apoyo.ts';
import type { Aparato, Persona } from './apoyo.ts';

let ana: Persona;
let berta: Persona;
let ciro: Persona;

before(async () => {
  [ana, berta, ciro] = await Promise.all([persona('ana'), persona('berta'), persona('ciro')]);
});
after(async () => {
  await despedir(ana, berta, ciro);
});
// Cada prueba deja la cuenta de Ana sin cuadernos: hay un tope por cuenta y es parte de lo probado.
afterEach(async () => {
  const admin = administrador();
  const { data } = await admin.from('cuaderno').select('cuaderno_id').eq('propietario', ana.id);
  for (const c of data ?? []) {
    await vaciarCuaderno(admin, c.cuaderno_id);
    await admin.from('cuaderno').delete().eq('cuaderno_id', c.cuaderno_id);
  }
});

const opciones = (a: Aparato, rol: Opciones['rol'], extra: Partial<Opciones> = {}): Opciones => ({
  cuaderno: a.cuaderno,
  miDispositivo: a.dispositivo,
  rol,
  alcance: ALCANCE_POR_DEFECTO,
  ...extra,
});

/** Un cuaderno de Ana con una salida, una seta con foto y audio, y una nota. */
async function cuadernoDeAna(dispositivo = 'ana-movil') {
  const cuaderno = id();
  const movil = await aparato(cuaderno, dispositivo);
  await movil.escribir('cuaderno.declarado', cuaderno, { 'cdc:nombre': 'Setas del Pas', 'dwc:recordedBy': 'Ana' });
  const salida = id();
  await movil.escribir('salida.iniciada', salida, { 'dwc:eventDate': '2026-12-20T09:00:00+01:00', 'cdc:zonaHoraria': 'Europe/Madrid', 'dwc:locality': 'Hayedo ficticio' });
  const seta = id();
  await movil.escribir('ocurrencia.registrada', seta, {
    'dwc:eventID': salida,
    'dwc:recordedBy': 'Ana',
    'dwc:decimalLatitude': 43.201234,
    'dwc:decimalLongitude': -3.831234,
    'dwc:coordinateUncertaintyInMeters': 8,
    'cdc:altitudGpsElipsoidal': 512.3,
    'dwc:occurrenceRemarks': 'Seta parda bajo haya',
    'dwc:dynamicProperties': { hongo: { himenoforo: 'laminas', anillo: 'si' } },
    'cdc:capturadoEn': '2026-12-20T08:05:00.000Z',
  });
  const foto = await movil.adjuntar(seta, new Blob([jpegFicticio(300_000, 1, true)], { type: 'image/jpeg' }), 'StillImage', { GPSLatitude: 43.201234, Make: 'TelefonoFicticio' });
  const nota = id();
  await movil.escribir('nota.escrita', nota, { 'dwc:eventID': salida, 'dwc:occurrenceID': seta, 'cdc:cuerpoMarkdown': 'Olor harinoso. Mirar en la guía.' });
  const { error } = await ana.sb.rpc('crear_cuaderno', { p_cuaderno: cuaderno, p_nombre: 'Setas del Pas' });
  assert.equal(error, null);
  return { cuaderno, movil, salida, seta, foto, nota };
}

async function invitarYAceptar(cuaderno: string, a: Persona, rol: 'lector' | 'editor'): Promise<string> {
  const inv = await ana.sb.rpc('invitar', { p_cuaderno: cuaderno, p_correo: a.correo, p_rol: rol });
  assert.equal(inv.error, null);
  const acepta = await a.sb.rpc('aceptar_invitacion', { p_invitacion: inv.data });
  assert.equal(acepta.error, null);
  return inv.data as string;
}

describe('un cuaderno es privado al crearse', () => {
  test('solo su propietaria lo ve; los demás no ven ni filas ni archivos', async () => {
    const { cuaderno, movil, foto } = await cuadernoDeAna();
    const r = await sincronizar(movil.local, ana.remoto, opciones(movil, 'propietario'));
    assert.equal(r.corte, undefined);
    assert.equal(r.subidos, 5);
    assert.equal(r.archivosSubidos, 1);

    for (const otro of [berta, ciro]) {
      for (const tabla of ['cuaderno', 'suceso', 'objeto', 'dispositivo', 'miembro', 'invitacion', 'conflicto']) {
        const { data, error } = await otro.sb.from(tabla).select('*').eq('cuaderno_id', cuaderno);
        assert.equal(error, null);
        assert.deepEqual(data, [], `${tabla} no debe verse`);
      }
      const baja = await otro.sb.storage.from('medios').download(`${cuaderno}/original/${foto}`);
      assert.notEqual(baja.error, null);
      const lista = await otro.sb.storage.from('medios').list(`${cuaderno}/original`);
      assert.deepEqual(lista.data ?? [], []);
    }
  });

  test('conocer el identificador no sirve: las funciones responden lo mismo exista o no', async () => {
    const { cuaderno } = await cuadernoDeAna();
    const inexistente = id();
    for (const c of [cuaderno, inexistente]) {
      const cursores = await ciro.sb.rpc('cursores', { p_cuaderno: c });
      assert.equal(cursores.error?.code, '42501');
      assert.equal(cursores.error?.message, 'sin permiso sobre ese cuaderno');
      const subir = await ciro.sb.rpc('subir_sucesos', { p_cuaderno: c, p_lote: [] });
      assert.equal(subir.error?.message, 'sin permiso sobre ese cuaderno');
      const borrar = await ciro.sb.rpc('eliminar_cuaderno', { p_cuaderno: c });
      assert.equal(borrar.error?.message, 'sin permiso sobre ese cuaderno');
      const invitar = await ciro.sb.rpc('invitar', { p_cuaderno: c, p_correo: ciro.correo, p_rol: 'editor' });
      assert.equal(invitar.error?.message, 'sin permiso sobre ese cuaderno');
    }
    // Tampoco puede quedarse con el identificador de un cuaderno que ya existe.
    const crear = await ciro.sb.rpc('crear_cuaderno', { p_cuaderno: cuaderno, p_nombre: 'mío' });
    assert.equal(crear.error?.message, 'sin permiso sobre ese cuaderno');
  });

  test('no se escribe por la tabla: ni insertar, ni modificar, ni borrar', async () => {
    const { cuaderno, movil } = await cuadernoDeAna();
    await sincronizar(movil.local, ana.remoto, opciones(movil, 'propietario'));
    for (const quien of [ana, ciro]) {
      const ins = await quien.sb.from('suceso').insert({ cuaderno_id: cuaderno, suceso_id: 'x', dispositivo_id: 'd', hlc: 'h', seq: 99, registrado_en: 'r', tipo: 't', sujeto_tipo: 's', sujeto_id: 'i', carga: '{}', carga_sha256: 'a'.repeat(64), autor: quien.id });
      assert.notEqual(ins.error, null);
      const upd = await quien.sb.from('suceso').update({ carga: '{}' }).eq('cuaderno_id', cuaderno).select();
      assert.ok(upd.error !== null || upd.data?.length === 0);
      const del = await quien.sb.from('suceso').delete().eq('cuaderno_id', cuaderno).select();
      assert.ok(del.error !== null || del.data?.length === 0);
      const miembro = await quien.sb.from('miembro').insert({ cuaderno_id: cuaderno, usuario: ciro.id, rol: 'editor', correo: ciro.correo });
      assert.notEqual(miembro.error, null);
    }
    const { count } = await ana.sb.from('suceso').select('*', { count: 'exact', head: true }).eq('cuaderno_id', cuaderno);
    assert.equal(count, 5);
  });

  test('sin sesión no hay nada', async () => {
    const { cuaderno, movil } = await cuadernoDeAna();
    await sincronizar(movil.local, ana.remoto, opciones(movil, 'propietario'));
    const { createClient } = await import('@supabase/supabase-js');
    const { entorno } = await import('./apoyo.ts');
    const anonimo = createClient(entorno().url, entorno().publicable, { auth: { persistSession: false } });
    const filas = await anonimo.from('suceso').select('*').eq('cuaderno_id', cuaderno);
    assert.ok(filas.error !== null || filas.data?.length === 0);
    const llamada = await anonimo.rpc('cursores', { p_cuaderno: cuaderno });
    assert.notEqual(llamada.error, null);
  });
});

describe('invitaciones', () => {
  test('solo la propietaria invita, y la invitación es de su destinataria', async () => {
    const { cuaderno } = await cuadernoDeAna();
    const inv = await ana.sb.rpc('invitar', { p_cuaderno: cuaderno, p_correo: berta.correo.toUpperCase(), p_rol: 'lector' });
    assert.equal(inv.error, null);

    // Ciro tiene el identificador de la invitación y no le vale.
    const ajeno = await ciro.sb.rpc('aceptar_invitacion', { p_invitacion: inv.data });
    assert.equal(ajeno.error?.message, 'la invitación no es válida');
    const veCiro = await ciro.sb.from('invitacion').select('*').eq('invitacion_id', inv.data);
    assert.deepEqual(veCiro.data, []);

    // Berta la ve y la acepta; una segunda vez ya no vale.
    const veBerta = await berta.sb.from('invitacion').select('rol').eq('invitacion_id', inv.data);
    assert.deepEqual(veBerta.data, [{ rol: 'lector' }]);
    assert.equal((await berta.sb.rpc('aceptar_invitacion', { p_invitacion: inv.data })).error, null);
    assert.equal((await berta.sb.rpc('aceptar_invitacion', { p_invitacion: inv.data })).error?.message, 'la invitación no es válida');
    assert.equal((await berta.sb.rpc('rol_en', { p_cuaderno: cuaderno })).data, 'lector');

    // Una lectora no invita, ni cambia papeles, ni revoca, ni elimina.
    for (const [fn, args] of [
      ['invitar', { p_cuaderno: cuaderno, p_correo: ciro.correo, p_rol: 'editor' }],
      ['cambiar_rol', { p_cuaderno: cuaderno, p_usuario: berta.id, p_rol: 'editor' }],
      ['retirar_miembro', { p_cuaderno: cuaderno, p_usuario: berta.id }],
      ['eliminar_cuaderno', { p_cuaderno: cuaderno }],
    ] as const) {
      const r = await berta.sb.rpc(fn, args);
      assert.equal(r.error?.code, '42501', fn);
    }
    assert.equal((await berta.sb.rpc('rol_en', { p_cuaderno: cuaderno })).data, 'lector');
  });

  test('caducan y se revocan', async () => {
    const { cuaderno } = await cuadernoDeAna();
    const revocada = await ana.sb.rpc('invitar', { p_cuaderno: cuaderno, p_correo: berta.correo, p_rol: 'editor' });
    assert.equal((await ana.sb.rpc('revocar_invitacion', { p_invitacion: revocada.data })).error, null);
    assert.equal((await berta.sb.rpc('aceptar_invitacion', { p_invitacion: revocada.data })).error?.message, 'la invitación no es válida');

    const caducada = await ana.sb.rpc('invitar', { p_cuaderno: cuaderno, p_correo: berta.correo, p_rol: 'editor', p_dias: 1 });
    // El reloj no se puede adelantar desde fuera: se atrasa la fecha, como titular del proyecto.
    // Una hora, no un segundo: el reloj del contenedor y el de esta máquina no van a la par.
    await administrador().from('invitacion').update({ caduca_en: new Date(Date.now() - 3600_000).toISOString() }).eq('invitacion_id', caducada.data);
    assert.equal((await berta.sb.rpc('aceptar_invitacion', { p_invitacion: caducada.data })).error?.message, 'la invitación no es válida');
    assert.equal((await berta.sb.rpc('rol_en', { p_cuaderno: cuaderno })).data, null);

    // Y nadie revoca la invitación de un cuaderno que no es suyo.
    const viva = await ana.sb.rpc('invitar', { p_cuaderno: cuaderno, p_correo: berta.correo, p_rol: 'lector' });
    assert.equal((await ciro.sb.rpc('revocar_invitacion', { p_invitacion: viva.data })).error?.code, '42501');
    assert.equal((await berta.sb.rpc('aceptar_invitacion', { p_invitacion: viva.data })).error, null);
  });
});

describe('lectora, editora y revocación', () => {
  test('la lectora baja el cuaderno y no puede subir nada', async () => {
    const { cuaderno, movil, foto, seta } = await cuadernoDeAna();
    await sincronizar(movil.local, ana.remoto, opciones(movil, 'propietario'));
    await invitarYAceptar(cuaderno, berta, 'lector');

    const deBerta = await aparato(cuaderno, 'berta-pc');
    const r = await sincronizar(deBerta.local, berta.remoto, opciones(deBerta, 'lector'));
    assert.equal(r.bajados, 5);
    assert.equal((await deBerta.almacen.fila('proy_ocurrencia', seta))?.['dwc:occurrenceRemarks'], 'Seta parda bajo haya');
    const bajada = await berta.remoto.bajarArchivo(cuaderno, foto, 'original');
    assert.ok(bajada.size > 0);

    // Aunque su aplicación lo intentase (un cliente modificado), el servidor dice que no.
    await deBerta.escribir('nota.escrita', id(), { 'cdc:cuerpoMarkdown': 'no debería llegar' });
    const forzado = await sincronizar(deBerta.local, berta.remoto, opciones(deBerta, 'editor'));
    assert.equal(forzado.corte?.clase, 'permiso');
    const sube = await berta.sb.storage.from('medios').upload(`${cuaderno}/original/${'b'.repeat(64)}`, new Blob([jpegFicticio(2000, 3)], { type: 'image/jpeg' }));
    assert.notEqual(sube.error, null);
    const { count } = await ana.sb.from('suceso').select('*', { count: 'exact', head: true }).eq('cuaderno_id', cuaderno);
    assert.equal(count, 5);
  });

  test('la editora escribe con su propio aparato; la propietaria lo recibe', async () => {
    const { cuaderno, movil, seta, salida } = await cuadernoDeAna();
    await sincronizar(movil.local, ana.remoto, opciones(movil, 'propietario'));
    await invitarYAceptar(cuaderno, berta, 'editor');

    const deBerta = await aparato(cuaderno, 'berta-pc');
    await sincronizar(deBerta.local, berta.remoto, opciones(deBerta, 'editor'));
    await deBerta.escribir('nota.escrita', id(), { 'dwc:eventID': salida, 'dwc:occurrenceID': seta, 'cdc:cuerpoMarkdown': 'En la guía: género Clitocybe, sin confirmar.' });
    const hash = await deBerta.adjuntar(seta, new Blob([jpegFicticio(120_000, 9)], { type: 'image/jpeg' }), 'StillImage');
    const sube = await sincronizar(deBerta.local, berta.remoto, opciones(deBerta, 'editor'));
    assert.equal(sube.corte, undefined);
    assert.equal(sube.subidos, 2);
    assert.equal(sube.archivosSubidos, 1);

    const baja = await sincronizar(movil.local, ana.remoto, opciones(movil, 'propietario'));
    assert.equal(baja.bajados, 2);
    assert.equal((await movil.almacen.filas('proy_nota')).length, 2);
    assert.ok((await ana.remoto.bajarArchivo(cuaderno, hash, 'original')).size > 0);

    // La editora no usa el aparato de otra cuenta: una cadena de `seq`, una cuenta.
    const suplanta = await aparato(cuaderno, 'ana-movil');
    await suplanta.escribir('nota.escrita', id(), { 'cdc:cuerpoMarkdown': 'con el aparato de Ana' });
    // El `seq` que tocaría en la cadena de Ana: así lo único que puede pararlo es la cuenta.
    const lote = (await suplanta.almacen.desde('ana-movil', 0)).map((s) => ({ ...s, seq: 6, redactado: false, original_sha256: null }));
    const r = await berta.sb.rpc('subir_sucesos', { p_cuaderno: cuaderno, p_lote: lote });
    assert.match(r.error?.message ?? '', /es de otra cuenta/);

    // Ni borra archivos, que es cosa de la propietaria.
    await berta.sb.storage.from('medios').remove([`${cuaderno}/original/${hash}`]);
    assert.ok((await ana.remoto.bajarArchivo(cuaderno, hash, 'original')).size > 0);
  });

  test('revocar corta el acceso en la siguiente petición; lo ya bajado se queda en su aparato', async () => {
    const { cuaderno, movil, foto } = await cuadernoDeAna();
    await sincronizar(movil.local, ana.remoto, opciones(movil, 'propietario'));
    await invitarYAceptar(cuaderno, berta, 'editor');
    const deBerta = await aparato(cuaderno, 'berta-pc');
    await sincronizar(deBerta.local, berta.remoto, opciones(deBerta, 'editor'));
    const copiaLocal = (await deBerta.almacen.todos()).length;

    assert.equal((await ana.sb.rpc('retirar_miembro', { p_cuaderno: cuaderno, p_usuario: berta.id })).error, null);

    // Con la misma sesión, sin volver a entrar.
    assert.deepEqual((await berta.sb.from('suceso').select('suceso_id').eq('cuaderno_id', cuaderno)).data, []);
    assert.deepEqual((await berta.sb.from('cuaderno').select('*').eq('cuaderno_id', cuaderno)).data, []);
    assert.notEqual((await berta.sb.storage.from('medios').download(`${cuaderno}/original/${foto}`)).error, null);
    await assert.rejects(berta.remoto.bajarArchivo(cuaderno, foto, 'mini'));
    await deBerta.escribir('nota.escrita', id(), { 'cdc:cuerpoMarkdown': 'después de revocar' });
    const r = await sincronizar(deBerta.local, berta.remoto, opciones(deBerta, 'editor'));
    assert.equal(r.corte?.clase, 'permiso');
    const { count } = await ana.sb.from('suceso').select('*', { count: 'exact', head: true }).eq('cuaderno_id', cuaderno);
    assert.equal(count, 5);

    // Lo que bajó antes sigue en su aparato: el servidor no puede borrar un disco ajeno.
    assert.equal((await deBerta.almacen.todos()).length, copiaLocal + 1);
  });
});

describe('archivos', () => {
  test('la ruta es el permiso, no se sobrescribe y el cubo tiene límite de peso y de tipo', async () => {
    const { cuaderno, movil, foto } = await cuadernoDeAna();
    await sincronizar(movil.local, ana.remoto, opciones(movil, 'propietario'));

    // Fuera de `<cuaderno>/<clase>/<hash>` no entra nada, ni siendo la propietaria.
    for (const ruta of [`${cuaderno}/otra/${'c'.repeat(64)}`, `${cuaderno}/${'c'.repeat(64)}`, `${id()}/original/${'c'.repeat(64)}`, `suelto.jpg`]) {
      const r = await ana.sb.storage.from('medios').upload(ruta, new Blob([jpegFicticio(2000, 4)], { type: 'image/jpeg' }));
      assert.notEqual(r.error, null, ruta);
    }
    // Sobrescribir un archivo que ya está: no.
    const pisa = await ana.sb.storage.from('medios').upload(`${cuaderno}/original/${foto}`, new Blob([jpegFicticio(5000, 5)], { type: 'image/jpeg' }), { upsert: true });
    assert.notEqual(pisa.error, null);
    // Tipo que el cubo no admite, y más peso del que admite.
    const tipo = await ana.sb.storage.from('medios').upload(`${cuaderno}/original/${'d'.repeat(64)}`, new Blob(['<html>'], { type: 'text/html' }));
    assert.notEqual(tipo.error, null);
    const gordo = await ana.sb.storage.from('medios').upload(`${cuaderno}/original/${'e'.repeat(64)}`, new Blob([new Uint8Array(26 * 1024 * 1024)], { type: 'audio/wav' }));
    assert.notEqual(gordo.error, null);
    // Declarar un tamaño que no es el real tampoco cuela.
    const mentira = await ana.sb.rpc('registrar_objeto', { p_cuaderno: cuaderno, p_hash: foto, p_clase: 'mini', p_sha256_subido: 'f'.repeat(64), p_bytes: 1, p_formato: 'image/jpeg', p_saneado: true });
    assert.notEqual(mentira.error, null);
  });

  test('la foto sube sin metadatos de ubicación y el suceso sin su EXIF', async () => {
    const { cuaderno, movil, foto } = await cuadernoDeAna();
    const local = new Uint8Array(await movil.medios.get(foto)!.arrayBuffer());
    assert.ok(new TextDecoder('latin1').decode(local).includes('GPSLatitude'));
    await sincronizar(movil.local, ana.remoto, opciones(movil, 'propietario'));

    const subida = new Uint8Array(await (await ana.remoto.bajarArchivo(cuaderno, foto, 'original')).arrayBuffer());
    const texto = new TextDecoder('latin1').decode(subida);
    assert.ok(!texto.includes('GPS') && !texto.includes('Exif') && !texto.includes('TelefonoFicticio'));
    assert.ok(subida.length < local.length);
    // El local no se ha tocado.
    assert.ok(new TextDecoder('latin1').decode(new Uint8Array(await movil.medios.get(foto)!.arrayBuffer())).includes('GPSLatitude'));

    const { data } = await ana.sb.from('suceso').select('carga,redactado,carga_sha256,original_sha256').eq('cuaderno_id', cuaderno).eq('tipo', 'medio.adjuntado');
    assert.equal(data?.length, 1);
    assert.equal(data![0].redactado, true);
    assert.ok(!data![0].carga.includes('exif') && !data![0].carga.includes('GPS'));
    const { data: objetos } = await ana.sb.from('objeto').select('clase,saneado,sha256_subido').eq('cuaderno_id', cuaderno).order('clase');
    assert.deepEqual(objetos?.map((o) => [o.clase, o.saneado]), [['mini', true], ['original', true]]);
  });

  test('cuota llena: las subidas se cortan, el registro sigue y nada se pierde', async () => {
    const { cuaderno, movil, seta } = await cuadernoDeAna();
    await administrador().from('cuaderno').update({ tope_bytes: 350_000 }).eq('cuaderno_id', cuaderno);
    const segunda = await movil.adjuntar(seta, new Blob([jpegFicticio(200_000, 21)], { type: 'image/jpeg' }), 'StillImage');
    const r = await sincronizar(movil.local, ana.remoto, opciones(movil, 'propietario'));
    assert.equal(r.subidos, 6, 'el registro sube entero aunque no quepan los archivos');
    assert.equal(r.corte?.clase, 'cuota');
    assert.equal(r.archivosSubidos, 1);
    assert.ok(movil.medios.has(segunda), 'la foto sigue en el aparato');

    // Con sitio, el mismo ciclo termina lo que faltaba, sin repetir lo hecho.
    await administrador().from('cuaderno').update({ tope_bytes: 50_000_000 }).eq('cuaderno_id', cuaderno);
    const otra = await sincronizar(movil.local, ana.remoto, opciones(movil, 'propietario'));
    assert.equal(otra.corte, undefined);
    assert.equal(otra.subidos, 0);
    assert.equal(otra.archivosSubidos, 1);
  });

  test('un corte a media foto no deja nada a medias ni duplica al reanudar', async () => {
    const { cuaderno, movil, foto } = await cuadernoDeAna();
    const cortado = conFallo(ana.remoto, 'subirArchivo', 1, new ErrorRemoto('red', 'se fue la cobertura'));
    const r1 = await sincronizar(movil.local, cortado, opciones(movil, 'propietario'));
    assert.equal(r1.corte?.clase, 'red');
    assert.equal(r1.subidos, 5);
    assert.deepEqual((await ana.sb.from('objeto').select('hash').eq('cuaderno_id', cuaderno)).data, []);

    // El caso malo de verdad: el archivo llegó pero la anotación no.
    const sinAnotar = conFallo(ana.remoto, 'registrarObjeto', 1, new ErrorRemoto('red', 'se fue la cobertura'));
    const r2 = await sincronizar(movil.local, sinAnotar, opciones(movil, 'propietario'));
    assert.equal(r2.corte?.clase, 'red');

    const r3 = await sincronizar(movil.local, ana.remoto, opciones(movil, 'propietario'));
    assert.equal(r3.corte, undefined);
    assert.equal(r3.subidos, 0);
    const { data } = await ana.sb.from('objeto').select('hash,clase').eq('cuaderno_id', cuaderno).order('clase');
    assert.deepEqual(data, [{ hash: foto, clase: 'mini' }, { hash: foto, clase: 'original' }]);
    const r4 = await sincronizar(movil.local, ana.remoto, opciones(movil, 'propietario'));
    assert.deepEqual([r4.subidos, r4.bajados, r4.archivosSubidos], [0, 0, 0]);
  });

  test('audio: un WAV de 7 MB sube por la vía reanudable y llega íntegro', async () => {
    const { cuaderno, movil, seta } = await cuadernoDeAna();
    const wav = wavFicticio(75, 5);
    assert.ok(wav.length > 5 * 1024 * 1024);
    const hash = await movil.adjuntar(seta, new Blob([wav], { type: 'audio/wav' }), 'Sound', { sampleRate: 48000 });
    const r = await sincronizar(movil.local, ana.remoto, opciones(movil, 'propietario'));
    assert.equal(r.corte, undefined);
    assert.equal(r.archivosSubidos, 2);
    const bajado = new Uint8Array(await (await ana.remoto.bajarArchivo(cuaderno, hash, 'original')).arrayBuffer());
    assert.equal(bajado.length, wav.length);
    assert.deepEqual(bajado.subarray(0, 4096), wav.subarray(0, 4096));
    assert.deepEqual(bajado.subarray(-4096), wav.subarray(-4096));
    const { data } = await ana.sb.from('objeto').select('bytes,clase').eq('cuaderno_id', cuaderno).eq('hash', hash);
    assert.deepEqual(data, [{ bytes: wav.length, clase: 'original' }]);
  });

  test('lo que no se sabe sanear no sube, y se dice', async () => {
    const { movil, seta } = await cuadernoDeAna();
    const heic = new Uint8Array(5000).fill(7);
    const hash = await movil.adjuntar(seta, new Blob([heic], { type: 'image/heic' }), 'StillImage');
    const r = await sincronizar(movil.local, ana.remoto, opciones(movil, 'propietario'));
    assert.equal(r.corte, undefined);
    assert.deepEqual(r.archivosOmitidos.map((o) => o.hash), [hash]);
  });
});

describe('coordenadas', () => {
  test('una observación sensible no sube con su posición; la pública, sí', async () => {
    const { cuaderno, movil, salida, seta } = await cuadernoDeAna();
    const nido = id();
    await movil.escribir('ocurrencia.registrada', nido, {
      'dwc:eventID': salida, 'dwc:recordedBy': 'Ana', 'dwc:decimalLatitude': 43.204321, 'dwc:decimalLongitude': -3.837654,
      'dwc:coordinateUncertaintyInMeters': 5, 'cdc:altitudGpsElipsoidal': 600, 'cdc:politicaSensibilidad': 'retenido',
    });
    await sincronizar(movil.local, ana.remoto, opciones(movil, 'propietario'));
    const { data } = await ana.sb.from('suceso').select('sujeto_id,carga,redactado').eq('cuaderno_id', cuaderno).eq('tipo', 'ocurrencia.registrada');
    const publica = JSON.parse(data!.find((s) => s.sujeto_id === seta)!.carga);
    const sensible = JSON.parse(data!.find((s) => s.sujeto_id === nido)!.carga);
    assert.equal(publica['dwc:decimalLatitude'], 43.201234);
    assert.equal(sensible['dwc:decimalLatitude'], 43.5);
    assert.equal(sensible['dwc:decimalLongitude'], -3.5);
    assert.equal(sensible['dwc:coordinateUncertaintyInMeters'], 100000);
    assert.ok(!('cdc:altitudGpsElipsoidal' in sensible));
    // En el aparato sigue la exacta.
    assert.equal((await movil.almacen.fila('proy_ocurrencia', nido))?.['dwc:decimalLatitude'], 43.204321);

    // Otro aparato de la misma cuenta la recibe ya generalizada, y su registro es coherente.
    const pc = await aparato(cuaderno, 'ana-pc');
    const r = await sincronizar(pc.local, ana.remoto, opciones(pc, 'propietario'));
    assert.equal(r.corte, undefined);
    assert.equal((await pc.almacen.fila('proy_ocurrencia', nido))?.['dwc:decimalLatitude'], 43.5);
    assert.equal((await pc.almacen.fila('proy_ocurrencia', seta))?.['dwc:decimalLatitude'], 43.201234);
  });

  test('marcarla sensible después redacta lo que ya había subido', async () => {
    const { cuaderno, movil, seta } = await cuadernoDeAna();
    await sincronizar(movil.local, ana.remoto, opciones(movil, 'propietario'));
    await movil.escribir('ocurrencia.sensibilidad.fijada', seta, { 'cdc:politicaSensibilidad': 'difuso_10km' });
    const r = await sincronizar(movil.local, ana.remoto, opciones(movil, 'propietario'));
    assert.equal(r.reredactados, 1);
    const { data } = await ana.sb.from('suceso').select('carga,redactado,original_sha256').eq('cuaderno_id', cuaderno).eq('tipo', 'ocurrencia.registrada');
    const carga = JSON.parse(data![0].carga);
    assert.equal(carga['dwc:decimalLatitude'], 43.25);
    assert.equal(carga['dwc:decimalLongitude'], -3.85);
    assert.equal(data![0].redactado, true);
    // Y no se puede redactar el suceso de otra persona.
    const ajeno = await ciro.sb.rpc('redactar_suceso', { p_cuaderno: cuaderno, p_suceso: 'x', p_carga: '{}', p_sha256: 'a'.repeat(64) });
    assert.equal(ajeno.error?.code, '42501');

    // Redactar no es reescribir: ni la propia autora cambia otra cosa que la posición, ni añade campos.
    const { sha256Hex } = await import('../../cliente/src/sinc/motor.ts');
    const fila = (await ana.sb.from('suceso').select('suceso_id,carga').eq('cuaderno_id', cuaderno).eq('tipo', 'ocurrencia.registrada')).data![0];
    for (const cambio of [{ 'dwc:occurrenceRemarks': 'otra cosa' }, { 'cdc:inventado': 1 }, { 'dwc:recordedBy': 'Otra' }]) {
      const falsa = JSON.stringify({ ...JSON.parse(fila.carga), ...cambio });
      const r = await ana.sb.rpc('redactar_suceso', { p_cuaderno: cuaderno, p_suceso: fila.suceso_id, p_carga: falsa, p_sha256: await sha256Hex(falsa) });
      assert.match(r.error?.message ?? '', /redactar (solo quita|no añade)/, JSON.stringify(cambio));
    }
    assert.equal(JSON.parse((await ana.sb.from('suceso').select('carga').eq('cuaderno_id', cuaderno).eq('suceso_id', fila.suceso_id)).data![0].carga)['dwc:occurrenceRemarks'], 'Seta parda bajo haya');
  });

  test('con el alcance «sin posiciones» ninguna sale con más detalle que un grado', async () => {
    const { cuaderno, movil } = await cuadernoDeAna();
    await sincronizar(movil.local, ana.remoto, opciones(movil, 'propietario', { alcance: { ...ALCANCE_POR_DEFECTO, posiciones: 'ninguna' } }));
    const { data } = await ana.sb.from('suceso').select('carga').eq('cuaderno_id', cuaderno);
    for (const s of data!) assert.ok(!/43\.20|3\.83/.test(s.carga), s.carga);
  });
});

describe('dos aparatos', () => {
  test('cambios simultáneos: las dos versiones quedan en los dos registros y se avisa', async () => {
    const { cuaderno, movil, nota } = await cuadernoDeAna();
    await sincronizar(movil.local, ana.remoto, opciones(movil, 'propietario'));
    const pc = await aparato(cuaderno, 'ana-pc');
    await sincronizar(pc.local, ana.remoto, opciones(pc, 'propietario'));

    // Sin red, cada una revisa la misma nota.
    await movil.escribir('nota.revisada', nota, { 'cdc:cuerpoMarkdown': 'Versión del móvil: olor a harina.' });
    await new Promise((r) => setTimeout(r, 5));
    await pc.escribir('nota.revisada', nota, { 'cdc:cuerpoMarkdown': 'Versión del ordenador: Clitopilus prunulus?' });

    const r1 = await sincronizar(pc.local, ana.remoto, opciones(pc, 'propietario'));
    assert.deepEqual(r1.conflictos, []);
    const r2 = await sincronizar(movil.local, ana.remoto, opciones(movil, 'propietario'));
    assert.equal(r2.conflictos.length, 1);
    assert.equal(r2.conflictos[0].campo, 'cdc:cuerpoMarkdown');
    await sincronizar(pc.local, ana.remoto, opciones(pc, 'propietario'));

    for (const a of [movil, pc]) {
      const revisiones = (await a.almacen.todos()).filter((s) => s.tipo === 'nota.revisada').map((s) => datosDe(s)['cdc:cuerpoMarkdown']);
      assert.deepEqual(revisiones.sort(), ['Versión del móvil: olor a harina.', 'Versión del ordenador: Clitopilus prunulus?']);
    }
    // Las dos proyecciones coinciden (gana la de reloj más alto) y el aviso está para las dos.
    assert.deepEqual((await movil.almacen.proyeccion()).proy_nota, (await pc.almacen.proyeccion()).proy_nota);
    const { data } = await ana.sb.from('conflicto').select('campo,sujeto_id,resuelto_en').eq('cuaderno_id', cuaderno);
    assert.deepEqual(data, [{ campo: 'cdc:cuerpoMarkdown', sujeto_id: nota, resuelto_en: null }]);
  });

  test('lo retractado no resucita aunque el otro aparato lo edite sin saberlo', async () => {
    const { cuaderno, movil, nota, seta } = await cuadernoDeAna();
    await sincronizar(movil.local, ana.remoto, opciones(movil, 'propietario'));
    const pc = await aparato(cuaderno, 'ana-pc');
    await sincronizar(pc.local, ana.remoto, opciones(pc, 'propietario'));

    await movil.escribir('nota.retractada', nota, {});
    await movil.escribir('ocurrencia.retractada', seta, { 'cdc:motivoRetractacion': 'era una hoja' });
    await new Promise((r) => setTimeout(r, 5));
    // El ordenador, sin haberlo visto, edita las dos cosas después (reloj más alto).
    await pc.escribir('nota.revisada', nota, { 'cdc:cuerpoMarkdown': 'edición tardía' });
    await pc.escribir('ocurrencia.enmendada', seta, { 'dwc:occurrenceRemarks': 'edición tardía' });

    await sincronizar(movil.local, ana.remoto, opciones(movil, 'propietario'));
    await sincronizar(pc.local, ana.remoto, opciones(pc, 'propietario'));
    await sincronizar(movil.local, ana.remoto, opciones(movil, 'propietario'));
    for (const a of [movil, pc]) {
      assert.equal((await a.almacen.fila('proy_nota', nota))?.['cdc:retractada'], true);
      assert.equal((await a.almacen.fila('proy_ocurrencia', seta))?.['cdc:retractada'], true);
    }
  });

  test('subir dos veces lo mismo, o a la vez desde dos sesiones, no duplica ni rompe la cadena', async () => {
    const { cuaderno, movil } = await cuadernoDeAna();
    // Otra pestaña de la misma cuenta: la misma sesión en otro cliente.
    const { createClient } = await import('@supabase/supabase-js');
    const { entorno } = await import('./apoyo.ts');
    const { remotoSupabase } = await import('../../cliente/src/sinc/remoto.ts');
    const sb2 = createClient(entorno().url, entorno().publicable, { auth: { persistSession: false, autoRefreshToken: false } });
    const sesion = (await ana.sb.auth.getSession()).data.session!;
    await sb2.auth.setSession({ access_token: sesion.access_token, refresh_token: sesion.refresh_token });
    const otraSesion = { remoto: remotoSupabase(sb2, entorno().url, entorno().publicable) };
    const [a, b] = await Promise.all([
      sincronizar(movil.local, ana.remoto, opciones(movil, 'propietario', { alcance: { ...ALCANCE_POR_DEFECTO, archivos: false } })),
      sincronizar(movil.local, otraSesion.remoto, opciones(movil, 'propietario', { alcance: { ...ALCANCE_POR_DEFECTO, archivos: false } })),
    ]);
    assert.equal(a.corte, undefined);
    assert.equal(b.corte, undefined);
    assert.equal(a.subidos + b.subidos, 5);
    const { data } = await ana.sb.from('suceso').select('seq').eq('cuaderno_id', cuaderno).order('seq');
    assert.deepEqual(data?.map((s) => Number(s.seq)), [1, 2, 3, 4, 5]);

    // Un hueco o un suceso cambiado se rechazan enteros.
    const todos = (await movil.almacen.todos()).map((s) => ({ ...s, redactado: false, original_sha256: null }));
    const hueco = await ana.sb.rpc('subir_sucesos', { p_cuaderno: cuaderno, p_lote: [{ ...todos[4], suceso_id: id(), seq: 9 }] });
    assert.equal(hueco.error?.code, 'P0001');
    const falso = await ana.sb.rpc('subir_sucesos', { p_cuaderno: cuaderno, p_lote: [{ ...todos[0], carga: '{"cdc:nombre":"otro"}' }] });
    assert.match(falso.error?.message ?? '', /no cuadra con su hash/);
    // Un suceso cuyo reloj dice otro aparato que su sobre: fuera.
    const otroReloj = await ana.sb.rpc('subir_sucesos', { p_cuaderno: cuaderno, p_lote: [{ ...todos[4], suceso_id: id(), seq: 6, hlc: todos[4].hlc.replace('ana-movil', 'otro-aparato') }] });
    assert.match(otroReloj.error?.message ?? '', /reloj que no es de su aparato/);
    const { count } = await ana.sb.from('suceso').select('*', { count: 'exact', head: true }).eq('cuaderno_id', cuaderno);
    assert.equal(count, 5);
  });
});

describe('eliminar', () => {
  test('un cuaderno eliminado no resucita: ni se recrea ni admite sucesos de un aparato rezagado', async () => {
    const { cuaderno, movil } = await cuadernoDeAna();
    await sincronizar(movil.local, ana.remoto, opciones(movil, 'propietario'));
    await invitarYAceptar(cuaderno, berta, 'editor');

    // Con archivos dentro no se elimina: primero se borran, por la vía que libera el espacio.
    const pronto = await ana.sb.rpc('eliminar_cuaderno', { p_cuaderno: cuaderno });
    assert.match(pronto.error?.message ?? '', /quedan 2 archivos/);
    assert.equal(await vaciarCuaderno(ana.sb, cuaderno), 2);
    assert.equal((await ana.sb.rpc('eliminar_cuaderno', { p_cuaderno: cuaderno })).error, null);

    for (const quien of [ana, berta]) {
      assert.deepEqual((await quien.sb.from('suceso').select('suceso_id').eq('cuaderno_id', cuaderno)).data, []);
    }
    await movil.escribir('nota.escrita', id(), { 'cdc:cuerpoMarkdown': 'el móvil no se enteró' });
    const r = await sincronizar(movil.local, ana.remoto, opciones(movil, 'propietario'));
    assert.equal(r.corte?.clase, 'permiso');
    const recrear = await ana.sb.rpc('crear_cuaderno', { p_cuaderno: cuaderno, p_nombre: 'otra vez' });
    // El mismo mensaje que para un cuaderno ajeno: no se distingue «eliminado» de «de otro».
    assert.equal(recrear.error?.message, 'sin permiso sobre ese cuaderno');
    // En el móvil sigue todo: eliminar en la nube no borra el aparato.
    assert.equal((await movil.almacen.todos()).length, 6);
  });

  test('borrar la cuenta exige haber eliminado antes lo propio', async () => {
    const dora = await persona('dora');
    const cuaderno = id();
    assert.equal((await dora.sb.rpc('crear_cuaderno', { p_cuaderno: cuaderno, p_nombre: 'de Dora' })).error, null);
    assert.match((await dora.sb.rpc('eliminar_mi_cuenta')).error?.message ?? '', /elimina antes tus cuadernos/);
    assert.equal((await dora.sb.rpc('eliminar_cuaderno', { p_cuaderno: cuaderno })).error, null);
    assert.equal((await dora.sb.rpc('eliminar_mi_cuenta')).error, null);
    const { data } = await administrador().auth.admin.getUserById(dora.id);
    assert.equal(data.user, null);
    // Y con la sesión que le quedaba ya no entra a nada.
    assert.notEqual((await dora.sb.rpc('crear_cuaderno', { p_cuaderno: id(), p_nombre: 'fantasma' })).error, null);
  });
});

describe('cuentas', () => {
  test('quien no está invitado al proyecto pide un código y no obtiene cuenta', async () => {
    const { createClient } = await import('@supabase/supabase-js');
    const { entorno } = await import('./apoyo.ts');
    const sb = createClient(entorno().url, entorno().publicable, { auth: { persistSession: false } });
    const correo = `intruso-${id().slice(0, 8)}@prueba.invalid`;
    const pedido = await sb.auth.signInWithOtp({ email: correo, options: { shouldCreateUser: true } });
    assert.notEqual(pedido.error, null);
    const alta = await sb.auth.signUp({ email: correo, password: 'una-clave-larga-de-prueba' });
    assert.notEqual(alta.error, null);
    const { data } = await administrador().auth.admin.listUsers({ perPage: 1000 });
    assert.ok(!data.users.some((u) => u.email === correo));
  });
});
