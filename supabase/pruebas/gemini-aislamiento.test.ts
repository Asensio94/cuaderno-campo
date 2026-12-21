// Auditoría independiente de aislamiento y permisos (Tarea A · Relevo Gemini).
// Complementa las 36 pruebas existentes sin repetirlas: cubre permisos de anon/authenticated,
// rutas raras en Storage, elevación de privilegios, llamadas de lectora a cada función de
// escritura, capitalización de correos en invitaciones, carrera revocar/subir y defectos reales.

import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';

import { createClient } from '@supabase/supabase-js';

import { administrador, despedir, entorno, persona, vaciarCuaderno } from './apoyo.ts';
import type { Persona } from './apoyo.ts';

const sha256 = (s: string | Uint8Array) => createHash('sha256').update(s).digest('hex');

function construirSuceso(
  cuadernoId: string,
  dispositivoId: string,
  seq: number,
  tipo: string,
  sujetoTipo: string,
  sujetoId: string,
  cargaObj: Record<string, unknown>,
) {
  const carga = JSON.stringify(cargaObj);
  const ts = String(Date.now()).padStart(13, '0');
  const cnt = String(seq).padStart(5, '0');
  return {
    cuaderno_id: cuadernoId,
    suceso_id: randomUUID(),
    dispositivo_id: dispositivoId,
    hlc: `${ts}-${cnt}-${dispositivoId}`,
    seq,
    registrado_en: '2026-12-21T10:00:00.000Z',
    tipo,
    tipo_version: 1,
    sujeto_tipo: sujetoTipo,
    sujeto_id: sujetoId,
    carga,
    carga_sha256: sha256(carga),
    anterior_sha256: null,
    redactado: false,
    original_sha256: null,
  };
}

// JPEG mínimo válido de 1x1 (solo para probar rutas y permisos de Storage)
const MINI_JPG = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01,
  0x00, 0x01, 0x00, 0x00, 0xff, 0xdb, 0x00, 0x43, 0x00, 0x08, 0x06, 0x06, 0x07, 0x06, 0x05, 0x08,
  0x07, 0x07, 0x07, 0x09, 0x09, 0x08, 0x0a, 0x0c, 0x14, 0x0d, 0x0c, 0x0b, 0x0b, 0x0c, 0x19, 0x12,
  0x13, 0x0f, 0x14, 0x1d, 0x1a, 0x1f, 0x1e, 0x1d, 0x1a, 0x1c, 0x1c, 0x20, 0x24, 0x2e, 0x27, 0x20,
  0x22, 0x2c, 0x23, 0x1c, 0x1c, 0x28, 0x37, 0x29, 0x2c, 0x30, 0x31, 0x34, 0x34, 0x34, 0x1f, 0x27,
  0x39, 0x3d, 0x38, 0x32, 0x3c, 0x2e, 0x33, 0x34, 0x32, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x01,
  0x00, 0x01, 0x01, 0x01, 0x11, 0x00, 0xff, 0xc4, 0x00, 0x14, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x09, 0xff, 0xda, 0x00, 0x08,
  0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, 0xd2, 0xcf, 0x20, 0xff, 0xd9,
]);

describe('Gemini · Aislamiento y permisos (Tarea A)', () => {
  let ana: Persona;
  let berta: Persona;
  let ciro: Persona;
  let cuadernoId: string;
  let dispAna: string;
  let dispBerta: string;

  before(async () => {
    ana = await persona('g-ana');
    berta = await persona('g-berta');
    ciro = await persona('g-ciro');
    cuadernoId = randomUUID();
    dispAna = `disp-ana-${randomUUID().slice(0, 6)}`;
    dispBerta = `disp-ber-${randomUUID().slice(0, 6)}`;
    const c = await ana.sb.rpc('crear_cuaderno', { p_cuaderno: cuadernoId, p_nombre: 'Cuaderno auditoria Gemini' });
    assert.equal(c.error, null, c.error?.message);
  });

  after(async () => {
    try {
      await vaciarCuaderno(administrador(), cuadernoId);
    } catch {}
    await despedir(ciro, berta, ana);
  });

  test('anon no puede ejecutar funciones RPC públicas ni leer storage.objects', async () => {
    const e = entorno();
    const anon = createClient(e.url, e.publicable, { auth: { persistSession: false, autoRefreshToken: false } });
    const llamadas: [string, Record<string, unknown>][] = [
      ['rol_en', { p_cuaderno: cuadernoId }],
      ['mi_correo', {}],
      ['crear_cuaderno', { p_cuaderno: randomUUID(), p_nombre: 'anon' }],
      ['cursores', { p_cuaderno: cuadernoId }],
      ['cuaderno_de_ruta', { p_ruta: `${cuadernoId}/original/${'a'.repeat(64)}` }],
      ['puede_subir_archivo', { p_ruta: `${cuadernoId}/original/${'a'.repeat(64)}` }],
    ];
    for (const [fn, args] of llamadas) {
      const r = await anon.rpc(fn, args);
      assert.ok(r.error, `anon no deberia poder ejecutar ${fn}`);
    }
    const lst = await anon.storage.from('medios').list(cuadernoId);
    assert.equal(lst.data?.length ?? 0, 0, 'anon no debe listar archivos del cubo medios');
  });

  test('authenticated no puede ejecutar las 4 funciones internas revocadas', async () => {
    const internas: [string, Record<string, unknown>][] = [
      ['exigir_sesion', {}],
      ['exigir_rol', { p_cuaderno: cuadernoId, p_roles: ['propietario'] }],
      ['sha256_hex', { p_texto: 'hola' }],
      ['bytes_usados', { p_cuaderno: cuadernoId }],
    ];
    for (const [fn, args] of internas) {
      const r = await ana.sb.rpc(fn, args);
      assert.ok(r.error, `authenticated no deberia poder ejecutar funcion interna ${fn}`);
    }
  });

  test('Storage medios rechaza rutas raras (mayúsculas, .., barras dobles, clase inválida, prefijo ajeno)', async () => {
    const hash = sha256(MINI_JPG);
    const suc = construirSuceso(cuadernoId, dispAna, 1, 'medio.adjuntado', 'observacion', 'obs-1', {
      'cdc:hashSha256': hash,
      'cdc:formato': 'image/jpeg',
    });
    const sub = await ana.sb.rpc('subir_sucesos', { p_cuaderno: cuadernoId, p_lote: [suc] });
    assert.equal(sub.error, null, sub.error?.message);

    // Nivel SQL: cuaderno_de_ruta debe devolver null para barras dobles, .., mayúsculas y rutas inválidas
    for (const rSql of [
      `${cuadernoId.toUpperCase()}/original/${hash}`,
      `${cuadernoId}/original/${hash.toUpperCase()}`,
      `${cuadernoId}//original/${hash}`,
      `${cuadernoId}/original/../original/${hash}`,
      `${cuadernoId}/otro/${hash}`,
      `${cuadernoId}/original/corto`,
    ]) {
      const q = await ana.sb.rpc('cuaderno_de_ruta', { p_ruta: rSql });
      assert.equal(q.error, null, q.error?.message);
      assert.equal(q.data, null, `cuaderno_de_ruta deberia devolver null para: ${rSql}`);
    }

    // Nivel Storage HTTP: rutas fuera de formato o hacia otro cuaderno/hash ajeno deben rechazarse
    const hashAjeno = sha256('no-adjuntado');
    const rutasRaras = [
      `${cuadernoId.toUpperCase()}/original/${hash}`,
      `${cuadernoId}/original/${hash.toUpperCase()}`,
      `${cuadernoId}/original/../../${randomUUID()}/original/${hash}`,
      `${cuadernoId}//original/${hashAjeno}`,
      `${cuadernoId}/otro/${hash}`,
      `${randomUUID()}/original/${hash}`,
      `${cuadernoId}/original/corto`,
    ];
    for (const ruta of rutasRaras) {
      const up = await ana.sb.storage.from('medios').upload(ruta, MINI_JPG, { contentType: 'image/jpeg' });
      assert.ok(up.error, `la ruta rara deberia rechazarse: ${ruta}`);
    }
  });

  test('invitación con distinta capitalización solo la acepta la destinataria, nunca un tercero', async () => {
    const correoMayus = berta.correo.toUpperCase();
    const inv = await ana.sb.rpc('invitar', {
      p_cuaderno: cuadernoId,
      p_correo: `  ${correoMayus}  `,
      p_rol: 'lector',
      p_dias: 7,
    });
    assert.equal(inv.error, null, inv.error?.message);
    const invId = inv.data as string;

    // Ciro no puede aceptarla
    const bad = await ciro.sb.rpc('aceptar_invitacion', { p_invitacion: invId });
    assert.ok(bad.error, 'tercero no puede aceptar invitación ajena');
    assert.equal(bad.error.message, 'la invitación no es válida');

    // Berta sí puede aceptarla pese a las mayúsculas al invitar
    const ok = await berta.sb.rpc('aceptar_invitacion', { p_invitacion: invId });
    assert.equal(ok.error, null, ok.error?.message);
    assert.equal(ok.data, cuadernoId);
  });

  test('lectora no puede llamar a ninguna función de escritura ni subir/borrar archivos', async () => {
    const hash = sha256(MINI_JPG);
    const sucB = construirSuceso(cuadernoId, dispBerta, 1, 'ocurrencia.registrada', 'observacion', 'obs-b', {
      'cdc:notas': 'intento lectora',
    });
    const intentos: [string, Record<string, unknown>][] = [
      ['crear_cuaderno', { p_cuaderno: cuadernoId, p_nombre: 'robo' }],
      ['eliminar_cuaderno', { p_cuaderno: cuadernoId }],
      ['invitar', { p_cuaderno: cuadernoId, p_correo: ciro.correo, p_rol: 'editor', p_dias: 7 }],
      ['cambiar_rol', { p_cuaderno: cuadernoId, p_usuario: berta.id, p_rol: 'editor' }],
      ['retirar_miembro', { p_cuaderno: cuadernoId, p_usuario: ana.id }],
      ['subir_sucesos', { p_cuaderno: cuadernoId, p_lote: [sucB] }],
      ['redactar_suceso', { p_cuaderno: cuadernoId, p_suceso: 'inexistente', p_carga: '{}', p_sha256: sha256('{}') }],
      ['registrar_objeto', { p_cuaderno: cuadernoId, p_hash: hash, p_clase: 'original', p_sha256_subido: hash, p_bytes: MINI_JPG.length, p_formato: 'image/jpeg', p_saneado: true }],
      ['olvidar_objeto', { p_cuaderno: cuadernoId, p_hash: hash }],
      ['anotar_conflicto', { p_cuaderno: cuadernoId, p_sujeto_tipo: 'observacion', p_sujeto_id: 'obs-1', p_campo: 'notas', p_suceso_a: 'a', p_suceso_b: 'b' }],
      ['resolver_conflicto', { p_conflicto: randomUUID() }],
    ];
    for (const [fn, args] of intentos) {
      const r = await berta.sb.rpc(fn, args);
      assert.ok(r.error, `lectora no deberia poder ejecutar ${fn}`);
    }
    const up = await berta.sb.storage.from('medios').upload(`${cuadernoId}/original/${hash}`, MINI_JPG, { contentType: 'image/jpeg' });
    assert.ok(up.error, 'lectora no debe subir archivos');
  });

  test('editora no puede subirse a propietaria, invitar, retirar ni borrar archivos', async () => {
    const ch = await ana.sb.rpc('cambiar_rol', { p_cuaderno: cuadernoId, p_usuario: berta.id, p_rol: 'editor' });
    assert.equal(ch.error, null, ch.error?.message);

    for (const [fn, args] of [
      ['cambiar_rol', { p_cuaderno: cuadernoId, p_usuario: berta.id, p_rol: 'propietario' }],
      ['invitar', { p_cuaderno: cuadernoId, p_correo: ciro.correo, p_rol: 'editor', p_dias: 7 }],
      ['retirar_miembro', { p_cuaderno: cuadernoId, p_usuario: ana.id }],
      ['eliminar_cuaderno', { p_cuaderno: cuadernoId }],
      ['olvidar_objeto', { p_cuaderno: cuadernoId, p_hash: sha256(MINI_JPG) }],
    ] as [string, Record<string, unknown>][]) {
      const r = await berta.sb.rpc(fn, args);
      assert.ok(r.error, `editora no deberia poder ejecutar ${fn}`);
    }
  });

  test('carrera entre retirar_miembro y subir_sucesos: tras revocar la siguiente petición falla siempre', async () => {
    const suc1 = construirSuceso(cuadernoId, dispBerta, 1, 'ocurrencia.registrada', 'observacion', 'obs-race-1', { 'cdc:notas': 'antes' });
    const suc2 = construirSuceso(cuadernoId, dispBerta, 2, 'ocurrencia.registrada', 'observacion', 'obs-race-2', { 'cdc:notas': 'despues' });

    const [rev, sub1] = await Promise.all([
      ana.sb.rpc('retirar_miembro', { p_cuaderno: cuadernoId, p_usuario: berta.id }),
      berta.sb.rpc('subir_sucesos', { p_cuaderno: cuadernoId, p_lote: [suc1] }),
    ]);
    assert.equal(rev.error, null, rev.error?.message);
    // Sea cual sea el orden de llegada en la carrera, la siguiente petición de Berta tras revocar DEBE fallar
    const sub2 = await berta.sb.rpc('subir_sucesos', { p_cuaderno: cuadernoId, p_lote: [suc2] });
    assert.ok(sub2.error, 'tras retirar_miembro, la siguiente subida debe rechazarse');
    const lee = await berta.sb.from('suceso').select('suceso_id').eq('cuaderno_id', cuadernoId);
    assert.equal(lee.data?.length ?? 0, 0, 'tras retirar_miembro, Berta ya no lee sucesos');
    void sub1;
  });

  test(
    'HALLAZGO G-A-01: redactar_suceso no debe permitir borrar campos no redactables (p. ej. cdc:notas) enviando {}',
    {},
    async () => {
      const suc = construirSuceso(cuadernoId, dispAna, 2, 'ocurrencia.registrada', 'observacion', 'obs-red-1', {
        'dwc:decimalLatitude': 43.2,
        'dwc:decimalLongitude': -3.9,
        'cdc:notas': 'nota que no debe borrarse al redactar',
      });
      const sub = await ana.sb.rpc('subir_sucesos', { p_cuaderno: cuadernoId, p_lote: [suc] });
      assert.equal(sub.error, null, sub.error?.message);

      const vacio = '{}';
      const red = await ana.sb.rpc('redactar_suceso', {
        p_cuaderno: cuadernoId,
        p_suceso: suc.suceso_id,
        p_carga: vacio,
        p_sha256: sha256(vacio),
      });
      // Esperado: error 22023 porque borra cdc:notas. Real actual: red.error === null (DEFECTO G-A-01).
      assert.ok(red.error, 'redactar_suceso deberia rechazar la eliminacion de claves no redactables (cdc:notas)');
    },
  );

  test(
    'HALLAZGO G-A-02: adjunto_mio no debe dejar que una editora ocupe el archivo de un medio ajeno incrustando el hash en otro campo',
    {},
    async () => {
      // Re-invitamos a Berta como editora
      const inv = await ana.sb.rpc('invitar', { p_cuaderno: cuadernoId, p_correo: berta.correo, p_rol: 'editor', p_dias: 7 });
      assert.equal(inv.error, null);
      assert.equal((await berta.sb.rpc('aceptar_invitacion', { p_invitacion: inv.data })).error, null);

      const hashAjeno = sha256('foto-pendiente-de-ana');
      // Berta emite un medio.adjuntado donde el texto "cdc:hashSha256":"<hashAjeno>" aparece dentro de otro campo
      const dispB2 = `disp-b2-${randomUUID().slice(0, 6)}`;
      const trampa = construirSuceso(cuadernoId, dispB2, 1, 'medio.adjuntado', 'observacion', 'obs-trampa', {
        'cdc:hashSha256': sha256('otra-cosa'),
        'cdc:nota': 'texto con "cdc:hashSha256":"' + hashAjeno + '" incrustado',
      });
      // En JSON.stringify, las comillas dentro del string van escapadas con \", así que probamos si adjunto_mio es engañable
      // con una clave duplicada o anidada en el objeto JSON (sin escapar!)
      const cargaAnidada = `{"cdc:hashSha256":"${sha256('otra-cosa')}","extra":{"cdc:hashSha256":"${hashAjeno}"}}`;
      const trampaAnidada = {
        ...trampa,
        carga: cargaAnidada,
        carga_sha256: sha256(cargaAnidada),
      };
      const sub = await berta.sb.rpc('subir_sucesos', { p_cuaderno: cuadernoId, p_lote: [trampaAnidada] });
      assert.equal(sub.error, null, sub.error?.message);

      const puede = await berta.sb.rpc('adjunto_mio', { p_cuaderno: cuadernoId, p_hash: hashAjeno });
      assert.equal(puede.data, false, 'adjunto_mio no debe aceptar un hash ajeno en un objeto anidado "extra"');
    },
  );
});
