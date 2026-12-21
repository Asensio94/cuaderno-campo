// Lo que encontró la revisión independiente, convertido en pruebas: cada una falla con el
// código de antes de corregirlo.

import assert from 'node:assert/strict';
import { after, afterEach, before, test } from 'node:test';

import { ErrorRemoto, sha256Hex, sincronizar } from '../../cliente/src/sinc/motor.ts';
import type { Opciones } from '../../cliente/src/sinc/motor.ts';
import { ALCANCE_POR_DEFECTO } from '../../cliente/src/sinc/redaccion.ts';
import { canonico } from '../../nucleo/registro-ts/suceso.ts';
import { administrador, aparato, conFallo, despedir, id, jpegFicticio, persona, vaciarCuaderno } from './apoyo.ts';
import type { Aparato, Persona } from './apoyo.ts';

let ana: Persona;
let berta: Persona;
before(async () => {
  [ana, berta] = await Promise.all([persona('ana'), persona('berta')]);
});
after(async () => {
  await despedir(ana, berta);
});
afterEach(async () => {
  const admin = administrador();
  const { data } = await admin.from('cuaderno').select('cuaderno_id').eq('propietario', ana.id);
  for (const c of data ?? []) {
    await vaciarCuaderno(admin, c.cuaderno_id);
    await admin.from('cuaderno').delete().eq('cuaderno_id', c.cuaderno_id);
  }
});

const op = (a: Aparato, rol: Opciones['rol'] = 'propietario'): Opciones => ({ cuaderno: a.cuaderno, miDispositivo: a.dispositivo, rol, alcance: ALCANCE_POR_DEFECTO });

async function base() {
  const cuaderno = id();
  const movil = await aparato(cuaderno, 'ana-movil');
  await movil.escribir('cuaderno.declarado', cuaderno, { 'cdc:nombre': 'Revisión', 'dwc:recordedBy': 'Ana' });
  const salida = id();
  await movil.escribir('salida.iniciada', salida, { 'dwc:eventDate': '2026-12-20T09:00:00+01:00', 'cdc:zonaHoraria': 'Europe/Madrid' });
  const seta = id();
  await movil.escribir('ocurrencia.registrada', seta, { 'dwc:eventID': salida, 'dwc:recordedBy': 'Ana', 'dwc:decimalLatitude': 43.201234, 'dwc:decimalLongitude': -3.831234, 'dwc:coordinateUncertaintyInMeters': 8 });
  const foto = await movil.adjuntar(seta, new Blob([jpegFicticio(90_000, 71, true)], { type: 'image/jpeg' }), 'StillImage');
  assert.equal((await ana.sb.rpc('crear_cuaderno', { p_cuaderno: cuaderno, p_nombre: 'Revisión' })).error, null);
  return { cuaderno, movil, salida, seta, foto };
}

const latitudEnServidor = async (cuaderno: string, seta: string) =>
  JSON.parse((await ana.sb.from('suceso').select('carga').eq('cuaderno_id', cuaderno).eq('tipo', 'ocurrencia.registrada').eq('sujeto_id', seta)).data![0].carga)['dwc:decimalLatitude'];

async function unir(cuaderno: string, rol: 'lector' | 'editor') {
  const inv = await ana.sb.rpc('invitar', { p_cuaderno: cuaderno, p_correo: berta.correo, p_rol: rol });
  assert.equal(inv.error, null);
  assert.equal((await berta.sb.rpc('aceptar_invitacion', { p_invitacion: inv.data })).error, null);
}

test('marcar sensible desde otro aparato de la misma cuenta redacta lo que subió el primero, y es reanudable', async () => {
  const { cuaderno, movil, seta } = await base();
  await sincronizar(movil.local, ana.remoto, op(movil));
  const pc = await aparato(cuaderno, 'ana-pc');
  await sincronizar(pc.local, ana.remoto, op(pc));
  await pc.escribir('ocurrencia.sensibilidad.fijada', seta, { 'cdc:politicaSensibilidad': 'difuso_1km' });

  // El ciclo se corta justo entre subir el cambio y redactar.
  const cortado = await sincronizar(pc.local, conFallo(ana.remoto, 'redactarSubido', 1, new ErrorRemoto('red', 'corte')), op(pc));
  assert.equal(cortado.corte?.clase, 'red');
  assert.equal(cortado.subidos, 1);
  assert.equal(await latitudEnServidor(cuaderno, seta), 43.201234);

  // El siguiente ciclo lo termina, aunque el cursor ya haya pasado ese apunte.
  const r = await sincronizar(pc.local, ana.remoto, op(pc));
  assert.equal(r.corte, undefined);
  assert.equal(r.reredactados, 1);
  assert.equal(await latitudEnServidor(cuaderno, seta), 43.205);
  // Y no vuelve a intentarlo.
  assert.equal((await sincronizar(pc.local, ana.remoto, op(pc))).reredactados, 0);
});

test('si la marca sensible otra cuenta, quien redacta es la autora en su siguiente ciclo', async () => {
  const { cuaderno, movil, seta } = await base();
  await sincronizar(movil.local, ana.remoto, op(movil));
  await unir(cuaderno, 'editor');
  const deBerta = await aparato(cuaderno, 'berta-pc');
  await sincronizar(deBerta.local, berta.remoto, op(deBerta, 'editor'));
  await deBerta.escribir('ocurrencia.sensibilidad.fijada', seta, { 'cdc:politicaSensibilidad': 'retenido' });
  const suyo = await sincronizar(deBerta.local, berta.remoto, op(deBerta, 'editor'));
  assert.equal(suyo.corte, undefined);
  assert.equal(suyo.reredactados, 0);
  assert.equal(await latitudEnServidor(cuaderno, seta), 43.201234);
  const deAna = await sincronizar(movil.local, ana.remoto, op(movil));
  assert.equal(deAna.reredactados, 1);
  assert.equal(await latitudEnServidor(cuaderno, seta), 43.5);
});

test('un apunte que este aparato no entiende atasca solo el registro de su aparato', async () => {
  const { cuaderno, movil, salida } = await base();
  await sincronizar(movil.local, ana.remoto, op(movil));
  await unir(cuaderno, 'editor');
  // Una versión futura de la aplicación, en el aparato de Berta, escribe un tipo que no existe aún.
  const carga = canonico({ 'cdc:algo': 1 });
  const futuro = { suceso_id: id(), cuaderno_id: cuaderno, dispositivo_id: 'berta-futuro', hlc: `${String(Date.now()).padStart(13, '0')}-00000-berta-futuro`, seq: 1, registrado_en: new Date().toISOString(), tipo: 'cosa.del.futuro', tipo_version: 1, sujeto_tipo: 'cosa', sujeto_id: id(), carga, carga_sha256: await sha256Hex(carga), anterior_sha256: null, redactado: false, original_sha256: null };
  // Sin dar de alta el tipo en el servidor, se rechaza (revisión de Fable, M6)...
  assert.match((await berta.sb.rpc('subir_sucesos', { p_cuaderno: cuaderno, p_lote: [futuro] })).error?.message ?? '', /tipo de suceso desconocido/);
  // ...que es como llega una versión nueva: primero su migración, después su cliente.
  assert.equal((await administrador().from('tipo_suceso').insert({ tipo: 'cosa.del.futuro', tipo_version: 1, sujeto_tipo: 'cosa' })).error, null);
  assert.equal((await berta.sb.rpc('subir_sucesos', { p_cuaderno: cuaderno, p_lote: [futuro] })).error, null);

  await movil.escribir('nota.escrita', id(), { 'dwc:eventID': salida, 'cdc:cuerpoMarkdown': 'Sigo apuntando' });
  const r = await sincronizar(movil.local, ana.remoto, op(movil));
  assert.equal(r.corte, undefined);
  assert.deepEqual(r.atascados.map((a) => a.dispositivo), ['berta-futuro']);
  assert.equal(r.subidos, 1, 'lo propio sube aunque lo ajeno no entre');
  // Y lo que el servidor rechaza de entrada: carga que no es JSON, reloj de otro aparato.
  const basura = '<<no json>>';
  const malo = await berta.sb.rpc('subir_sucesos', { p_cuaderno: cuaderno, p_lote: [{ ...futuro, suceso_id: id(), seq: 2, carga: basura, carga_sha256: await sha256Hex(basura) }] });
  assert.match(malo.error?.message ?? '', /no trae una carga JSON/);
});

test('el registro de otro cuaderno que haya en el almacén ni sube ni corta el ciclo', async () => {
  const { movil, salida } = await base();
  // Una copia ajena restaurada: sucesos de otro cuaderno, de otro aparato, en el mismo almacén.
  const otro = await aparato(id(), 'ajeno-zzzz');
  await otro.escribir('cuaderno.declarado', otro.cuaderno, { 'cdc:nombre': 'Ajeno', 'dwc:recordedBy': 'Otra' });
  await otro.escribir('nota.escrita', id(), { 'cdc:cuerpoMarkdown': 'privada de otro cuaderno' });
  await movil.almacen.anadir(await otro.almacen.todos(), { verificar: true });
  await movil.escribir('nota.escrita', id(), { 'dwc:eventID': salida, 'cdc:cuerpoMarkdown': 'mía' });

  const r = await sincronizar(movil.local, ana.remoto, op(movil));
  assert.equal(r.corte, undefined);
  assert.equal(r.subidos, 5);
  assert.equal(r.archivosSubidos, 1);
  const { data } = await ana.sb.from('suceso').select('dispositivo_id').eq('cuaderno_id', movil.cuaderno);
  assert.ok(data!.every((s) => s.dispositivo_id === 'ana-movil'));
});

test('una editora no puede ocupar el sitio del archivo de un medio ajeno', async () => {
  const { cuaderno, movil, foto } = await base();
  // Sube solo el registro: la foto aún no.
  await sincronizar(movil.local, ana.remoto, { ...op(movil), alcance: { ...ALCANCE_POR_DEFECTO, archivos: false } });
  await unir(cuaderno, 'editor');
  const falsa = new Blob([jpegFicticio(5000, 99)], { type: 'image/jpeg' });
  for (const clase of ['original', 'mini']) {
    assert.notEqual((await berta.sb.storage.from('medios').upload(`${cuaderno}/${clase}/${foto}`, falsa)).error, null, clase);
  }
  const anota = await berta.sb.rpc('registrar_objeto', { p_cuaderno: cuaderno, p_hash: foto, p_clase: 'original', p_sha256_subido: 'a'.repeat(64), p_bytes: 5000, p_formato: 'image/jpeg', p_saneado: true });
  assert.match(anota.error?.message ?? '', /no lo adjuntaste tú|no está subido/);
  // El aparato de Berta, con el fichero de Ana en su disco, no lo sube ni se atasca.
  const deBerta = await aparato(cuaderno, 'berta-pc');
  await sincronizar(deBerta.local, berta.remoto, op(deBerta, 'editor'));
  deBerta.medios.set(foto, movil.medios.get(foto)!);
  const r = await sincronizar(deBerta.local, berta.remoto, op(deBerta, 'editor'));
  assert.equal(r.corte, undefined);
  assert.deepEqual(r.archivosOmitidos.map((o) => o.hash), [foto]);
  // Ana sube la suya sin estorbo.
  const deAna = await sincronizar(movil.local, ana.remoto, op(movil));
  assert.deepEqual([deAna.corte, deAna.archivosSubidos], [undefined, 1]);
});

test('un archivo que quedó subido sin anotar, con otros bytes, no atasca: se anota el que hay', async () => {
  const { cuaderno, movil, foto } = await base();
  await sincronizar(movil.local, ana.remoto, { ...op(movil), alcance: { ...ALCANCE_POR_DEFECTO, archivos: false } });
  // Una miniatura de otra sesión (otro navegador la hace distinta), subida y nunca anotada.
  const vieja = jpegFicticio(31_000, 5);
  assert.equal((await ana.sb.storage.from('medios').upload(`${cuaderno}/mini/${foto}`, new Blob([vieja], { type: 'image/jpeg' }))).error, null);
  const r = await sincronizar(movil.local, ana.remoto, op(movil));
  assert.equal(r.corte, undefined);
  const { data } = await ana.sb.from('objeto').select('clase,bytes').eq('cuaderno_id', cuaderno).order('clase');
  assert.equal(data![0].bytes, vieja.length);
  assert.equal((await ana.remoto.bajarArchivo(cuaderno, foto, 'mini')).size, vieja.length);
});

test('retirar a alguien o bajarle el papel anula sus invitaciones pendientes', async () => {
  const { cuaderno } = await base();
  const primera = await ana.sb.rpc('invitar', { p_cuaderno: cuaderno, p_correo: berta.correo, p_rol: 'lector' });
  const segunda = await ana.sb.rpc('invitar', { p_cuaderno: cuaderno, p_correo: berta.correo, p_rol: 'editor' });
  // La segunda sustituye a la primera.
  assert.equal((await berta.sb.rpc('aceptar_invitacion', { p_invitacion: primera.data })).error?.message, 'la invitación no es válida');
  assert.equal((await berta.sb.rpc('aceptar_invitacion', { p_invitacion: segunda.data })).error, null);
  const tercera = await ana.sb.rpc('invitar', { p_cuaderno: cuaderno, p_correo: berta.correo, p_rol: 'editor' });
  assert.equal((await ana.sb.rpc('cambiar_rol', { p_cuaderno: cuaderno, p_usuario: berta.id, p_rol: 'lector' })).error, null);
  assert.equal((await berta.sb.rpc('aceptar_invitacion', { p_invitacion: tercera.data })).error?.message, 'la invitación no es válida');
  assert.equal((await berta.sb.rpc('rol_en', { p_cuaderno: cuaderno })).data, 'lector');
  const cuarta = await ana.sb.rpc('invitar', { p_cuaderno: cuaderno, p_correo: berta.correo, p_rol: 'editor' });
  assert.equal((await ana.sb.rpc('retirar_miembro', { p_cuaderno: cuaderno, p_usuario: berta.id })).error, null);
  assert.equal((await berta.sb.rpc('aceptar_invitacion', { p_invitacion: cuarta.data })).error?.message, 'la invitación no es válida');
  assert.equal((await berta.sb.rpc('rol_en', { p_cuaderno: cuaderno })).data, null);
});

test('una foto retirada de su observación deja de estar en la nube', async () => {
  const { cuaderno, movil, foto } = await base();
  await sincronizar(movil.local, ana.remoto, op(movil));
  const medio = (await movil.almacen.filas('proy_medio'))[0];
  await movil.escribir('medio.desadjuntado', String(medio['cdc:medioID']), {});
  const r = await sincronizar(movil.local, ana.remoto, op(movil));
  assert.deepEqual([r.corte, r.archivosRetirados], [undefined, 1]);
  assert.deepEqual((await ana.sb.from('objeto').select('hash').eq('cuaderno_id', cuaderno)).data, []);
  await assert.rejects(ana.remoto.bajarArchivo(cuaderno, foto, 'original'));
  assert.ok(movil.medios.has(foto), 'en el aparato no se borra');
  assert.equal((await sincronizar(movil.local, ana.remoto, op(movil))).archivosRetirados, 0);
});

test('un aparato cuyo identificador ya es de otra cuenta se para y lo dice', async () => {
  const { cuaderno, movil } = await base();
  await sincronizar(movil.local, ana.remoto, op(movil));
  await unir(cuaderno, 'editor');
  // Berta, en el mismo navegador, con la identidad de aparato de Ana.
  const mismo = await aparato(cuaderno, 'ana-movil');
  await mismo.escribir('nota.escrita', id(), { 'cdc:cuerpoMarkdown': 'de Berta, con el aparato de Ana' });
  const r = await sincronizar(mismo.local, berta.remoto, op(mismo, 'editor'));
  assert.equal(r.corte?.clase, 'permiso');
  assert.match(r.corte?.mensaje ?? '', /a nombre de otra cuenta/);
});
