// La parte de la sincronización que no necesita servidor: qué se redacta, qué se quita de una
// foto y cuándo hay conflicto. Lo que sí lo necesita está en supabase/pruebas/.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { canonico, sha256Hex, verificarHash } from '../../../nucleo/registro-ts/suceso.ts';
import type { Suceso } from '../../../nucleo/registro-ts/suceso.ts';
import { detectarConflictos } from './motor.ts';
import { ALCANCE_POR_DEFECTO, generalizar, redactar } from './redaccion.ts';
import { ErrorSaneado, sanear, sanearWav } from './metadatos.ts';

let n = 0;
async function suceso(tipo: string, sujeto: string, carga: Record<string, unknown>, dispositivo = 'movil-aaaaaa'): Promise<Suceso> {
  n += 1;
  const texto = canonico(carga);
  return {
    suceso_id: `s${n}`, cuaderno_id: 'c', dispositivo_id: dispositivo,
    hlc: `${String(1700000000000 + n).padStart(13, '0')}-00000-${dispositivo}`, seq: n,
    registrado_en: '2026-12-20T10:00:00.000Z', tipo, tipo_version: 1,
    sujeto_tipo: tipo.split('.')[0], sujeto_id: sujeto, carga: texto, carga_sha256: await sha256Hex(texto), anterior_sha256: null,
  };
}

const OBS = { 'dwc:eventID': 'e', 'dwc:recordedBy': 'Ana', 'dwc:decimalLatitude': 43.201234, 'dwc:decimalLongitude': -3.831234, 'dwc:coordinateUncertaintyInMeters': 8, 'cdc:altitudGpsElipsoidal': 512 };

test('generalizar da el centro de la celda, también en negativo', () => {
  assert.equal(generalizar(43.201234, 0.01), 43.205);
  assert.equal(generalizar(-3.831234, 0.01), -3.835);
  assert.equal(generalizar(43.201234, 0.1), 43.25);
  assert.equal(generalizar(-3.831234, 1), -3.5);
  assert.equal(generalizar(-0.2, 1), -0.5);
});

test('una observación pública sube tal cual; una sensible, generalizada y con su propio hash', async () => {
  const publica = await redactar(await suceso('ocurrencia.registrada', 'o1', OBS), ALCANCE_POR_DEFECTO, () => undefined);
  assert.equal(publica.redactado, false);
  assert.equal(publica.original_sha256, null);

  const original = await suceso('ocurrencia.registrada', 'o2', { ...OBS, 'cdc:politicaSensibilidad': 'difuso_1km' });
  const r = await redactar(original, ALCANCE_POR_DEFECTO, () => undefined);
  const carga = JSON.parse(r.carga);
  assert.equal(r.redactado, true);
  assert.equal(r.original_sha256, original.carga_sha256);
  assert.equal(carga['dwc:decimalLatitude'], 43.205);
  assert.equal(carga['dwc:coordinateUncertaintyInMeters'], 1000);
  assert.ok(!('cdc:altitudGpsElipsoidal' in carga));
  // Coherente consigo mismo: otro aparato lo verifica sin saber que está redactado.
  await verificarHash(r);
  // Y redactar dos veces da lo mismo: la subida es idempotente.
  assert.equal((await redactar(original, ALCANCE_POR_DEFECTO, () => undefined)).carga_sha256, r.carga_sha256);
});

test('la política vigente manda sobre un suceso que no la trae', async () => {
  const s = await suceso('ocurrencia.registrada', 'o3', OBS);
  const r = await redactar(s, ALCANCE_POR_DEFECTO, (id) => (id === 'o3' ? 'retenido' : undefined));
  assert.equal(JSON.parse(r.carga)['dwc:decimalLatitude'], 43.5);
  const sinNada = await redactar(s, { ...ALCANCE_POR_DEFECTO, posiciones: 'ninguna' }, () => 'publico');
  assert.equal(JSON.parse(sinNada.carga)['dwc:decimalLongitude'], -3.5);
});

test('el EXIF de una foto no sube; los ajustes de un audio, sí; el recorrido, solo si se pide', async () => {
  const foto = await redactar(await suceso('medio.adjuntado', 'm1', { 'dwc:occurrenceID': 'o', 'dc:type': 'StillImage', 'dcterms:format': 'image/jpeg', 'cdc:hashSha256': 'a'.repeat(64), 'cdc:exif': { GPSLatitude: 43.2 } }), ALCANCE_POR_DEFECTO, () => undefined);
  assert.ok(!foto.carga.includes('exif'));
  const audio = await redactar(await suceso('medio.adjuntado', 'm2', { 'dwc:occurrenceID': 'o', 'dc:type': 'Sound', 'dcterms:format': 'audio/wav', 'cdc:hashSha256': 'b'.repeat(64), 'cdc:exif': { sampleRate: 48000 } }), ALCANCE_POR_DEFECTO, () => undefined);
  assert.equal(audio.redactado, false);
  const traza = await suceso('salida.recorrido.anexado', 'e', { 'cdc:recorrido': [{ lat: 43.2, lon: -3.8 }] });
  assert.equal(JSON.parse((await redactar(traza, ALCANCE_POR_DEFECTO, () => undefined)).carga)['cdc:recorrido'].length, 0);
  assert.equal((await redactar(traza, { ...ALCANCE_POR_DEFECTO, recorridos: true }, () => undefined)).redactado, false);
});

test('sanear un JPEG quita EXIF y comentarios y deja la imagen y el perfil de color', () => {
  const seg = (m: number, cuerpo: number[]) => [0xff, m, ((cuerpo.length + 2) >> 8) & 0xff, (cuerpo.length + 2) & 0xff, ...cuerpo];
  const t = (x: string) => [...new TextEncoder().encode(x)];
  const datos = [0xff, 0xda, 0x00, 0x02, 1, 2, 3, 0xff, 0x00, 4, 0xff, 0xd9];
  const jpeg = new Uint8Array([0xff, 0xd8, ...seg(0xe0, t('JFIF\0')), ...seg(0xe1, t('Exif\0\0GPS 43.2')), ...seg(0xe1, t('http://ns.adobe.com/xap/1.0/\0<x/>')), ...seg(0xe2, t('ICC_PROFILE\0perfil')), ...seg(0xed, t('Photoshop IPTC')), ...seg(0xfe, t('comentario')), ...seg(0xdb, [0, 1, 2]), ...datos]);
  const r = sanear(jpeg);
  const texto = new TextDecoder('latin1').decode(r.bytes);
  assert.equal(r.quitados, 4);
  assert.ok(texto.includes('JFIF') && texto.includes('ICC_PROFILE'));
  assert.ok(!texto.includes('Exif') && !texto.includes('GPS') && !texto.includes('adobe') && !texto.includes('IPTC') && !texto.includes('comentario'));
  assert.deepEqual([...r.bytes.subarray(-datos.length)], datos);
  // Sanear lo saneado no cambia nada.
  assert.deepEqual(sanear(r.bytes).bytes, r.bytes);

  // Progresivo: metadatos colados entre dos escaneos, y relleno y reinicios dentro de los datos.
  const dos = new Uint8Array([0xff, 0xd8, ...seg(0xe0, t('JFIF\0')), 0xff, 0xda, 0x00, 0x02, 1, 0xff, 0x00, 2, 0xff, 0xd3, 3, ...seg(0xe1, t('Exif\0\0GPS entre escaneos')), ...seg(0xc4, [7]), 0xff, 0xda, 0x00, 0x02, 9, 9, 0xff, 0xd9]);
  const rd = sanear(dos);
  assert.equal(rd.quitados, 1);
  assert.ok(!new TextDecoder('latin1').decode(rd.bytes).includes('GPS'));
  assert.equal(rd.bytes.length, dos.length - (4 + 'Exif\0\0GPS entre escaneos'.length));

  // Lo que cuelga tras el fin de imagen —una segunda imagen con su EXIF, el vídeo de una foto
  // con movimiento— no es la foto y no pasa.
  const cola = new Uint8Array([...jpeg, 0xff, 0xd8, ...seg(0xe1, t('Exif\0\0GPS de la segunda imagen')), 0xff, 0xd9, ...t('ftypmp4 location=43.2')]);
  const rc = sanear(cola);
  assert.deepEqual(rc.bytes, r.bytes);
  assert.ok(!new TextDecoder('latin1').decode(rc.bytes).includes('location'));

  // La orientación es lo único del EXIF que sobrevive, reescrita: sin posición ni marca.
  const tiff = [0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x02, 0x00, 0x0f, 0x01, 0x02, 0x00, 0x05, 0x00, 0x00, 0x00, 0x26, 0x00, 0x00, 0x00, 0x12, 0x01, 0x03, 0x00, 0x01, 0x00, 0x00, 0x00, 0x06, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, ...t('ACME\0GPS43.2')];
  const girada = new Uint8Array([0xff, 0xd8, ...seg(0xe1, [...t('Exif\0\0'), ...tiff]), ...seg(0xdb, [0]), ...datos]);
  const rg = sanear(girada);
  const textoGirada = new TextDecoder('latin1').decode(rg.bytes);
  assert.ok(!textoGirada.includes('ACME') && !textoGirada.includes('GPS'));
  assert.deepEqual([...rg.bytes.subarray(2, 12)], [0xff, 0xe1, 0x00, 0x22, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00]);
  assert.equal(rg.bytes[31], 6);
  assert.deepEqual(sanear(rg.bytes).bytes, rg.bytes);

  // Truncado: sin fin de imagen no se sube nada.
  assert.throws(() => sanear(jpeg.subarray(0, jpeg.length - 2)), ErrorSaneado);
});

test('sanear un PNG quita texto, fechas y EXIF; lo desconocido no se sanea', () => {
  const trozo = (tipo: string, cuerpo: number[]) => [(cuerpo.length >>> 24) & 0xff, (cuerpo.length >>> 16) & 0xff, (cuerpo.length >>> 8) & 0xff, cuerpo.length & 0xff, ...new TextEncoder().encode(tipo), ...cuerpo, 0, 0, 0, 0];
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...trozo('IHDR', new Array(13).fill(1)), ...trozo('tEXt', [...new TextEncoder().encode('Location\0Vega')]), ...trozo('eXIf', [1, 2, 3]), ...trozo('prVt', [...new TextEncoder().encode('privado Vega')]), ...trozo('IDAT', [9, 9]), ...trozo('IEND', []), 1, 2, 3]);
  const r = sanear(png);
  assert.equal(r.quitados, 3);
  assert.ok(!new TextDecoder('latin1').decode(r.bytes).includes('Vega'));
  assert.throws(() => sanear(new Uint8Array(100).fill(7)), ErrorSaneado);
  assert.throws(() => sanearWav(new Uint8Array(100).fill(7)), ErrorSaneado);
});

test('conflicto: dos parches al mismo campo con valores distintos, de aparatos distintos', async () => {
  const mio = await suceso('nota.revisada', 'n1', { 'cdc:cuerpoMarkdown': 'A' }, 'movil-aaaaaa');
  const suyo = await suceso('nota.revisada', 'n1', { 'cdc:cuerpoMarkdown': 'B' }, 'pc-bbbbbb');
  assert.equal(detectarConflictos([mio], [suyo]).length, 1);
  // Mismo valor, otro sujeto, otro campo o algo que no es un parche: no hay conflicto.
  assert.deepEqual(detectarConflictos([mio], [await suceso('nota.revisada', 'n1', { 'cdc:cuerpoMarkdown': 'A' }, 'pc-bbbbbb')]), []);
  assert.deepEqual(detectarConflictos([mio], [await suceso('nota.revisada', 'n2', { 'cdc:cuerpoMarkdown': 'B' }, 'pc-bbbbbb')]), []);
  assert.deepEqual(detectarConflictos([mio], [await suceso('nota.escrita', 'n3', { 'cdc:cuerpoMarkdown': 'B' }, 'pc-bbbbbb')]), []);
  assert.deepEqual(detectarConflictos([], [suyo]), []);
});
