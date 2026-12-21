// Restaurar una copia del teléfono en un aparato que ya bajó el cuaderno de la nube.
//
// Era el límite conocido de la candidata (docs/sincronizacion/diseno.md): el aparato guarda los
// apuntes sensibles redactados, la copia trae los originales con el mismo identificador, y el
// almacén lo tomaba por corrupción y paraba toda la restauración. Afecta a perder el teléfono, a
// la mudanza de dirección y a cualquier copia vieja que aparezca después de vincular.
//
// Aquí no hay servidor: lo que «bajó de la nube» es exactamente lo que el motor habría subido,
// es decir, `redactar` sobre cada apunte del teléfono. El recorrido de punta a punta con la pila
// local está en supabase/pruebas/recuperacion.test.ts.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Almacen } from '../../../nucleo/registro-ts/almacen.ts';
import { MARGEN_ADELANTO_MS, MAX_CONTADOR, Reloj, formatear } from '../../../nucleo/registro-ts/hlc.ts';
import { desempaquetar, empaquetar } from '../../../nucleo/registro-ts/zip.ts';
import { empaquetarCopia, leerCopia } from '../../../nucleo/registro-ts/copia.ts';
import { abrirSqliteNode } from '../../../nucleo/registro-ts/sqlite-node.ts';
import { canonico, sha256Hex } from '../../../nucleo/registro-ts/suceso.ts';
import type { Suceso } from '../../../nucleo/registro-ts/suceso.ts';
import { comprobarCopia } from '../mudanza-logica.ts';
import { describirDescartes, ingerirRescatando } from '../rescate.ts';
import { ALCANCE_POR_DEFECTO, conciliarRedaccion, esRedaccionDe, generalizar, rangoDeMalla, redactar } from './redaccion.ts';
import type { Sensibilidad } from './redaccion.ts';

const CUADERNO = 'c0000000-0000-4000-8000-0000000000aa';
const TELEFONO = 'movil-aaaaaa';

const conConciliador = async () => Almacen.abrir(await abrirSqliteNode(), { conciliador: conciliarRedaccion });

/** El teléfono: una observación pública, otra que pasa a sensible, una foto con su EXIF y el
 * recorrido de la salida. Todo lo que la redacción toca. */
async function telefono(extra = 0) {
  const a = await conConciliador();
  const e = await a.escritor(CUADERNO, TELEFONO);
  const w = async (tipo: string, sujeto: string, carga: Record<string, unknown>) =>
    a.anadir([await e.escribir(tipo, sujeto, carga)], { verificar: false });
  await w('cuaderno.declarado', CUADERNO, { 'cdc:nombre': 'Setas', 'dwc:recordedBy': 'Elisa' });
  await w('salida.iniciada', 'e1', { 'dwc:eventDate': '2026-10-04T09:00:00+02:00', 'cdc:zonaHoraria': 'Europe/Madrid' });
  await w('salida.recorrido.anexado', 'e1', { 'cdc:recorrido': [{ lat: 43.21, lon: -3.84 }, { lat: 43.22, lon: -3.85 }] });
  await w('ocurrencia.registrada', 'o1', { 'dwc:eventID': 'e1', 'dwc:recordedBy': 'Elisa', 'dwc:decimalLatitude': 43.2012, 'dwc:decimalLongitude': -3.8312, 'dwc:coordinateUncertaintyInMeters': 8 });
  await w('ocurrencia.registrada', 'o2', { 'dwc:eventID': 'e1', 'dwc:recordedBy': 'Elisa', 'dwc:decimalLatitude': 43.2345, 'dwc:decimalLongitude': -3.8765, 'dwc:coordinateUncertaintyInMeters': 6, 'cdc:altitudGpsElipsoidal': 512 });
  await w('ocurrencia.sensibilidad.fijada', 'o2', { 'cdc:politicaSensibilidad': 'difuso_10km' });
  await w('medio.adjuntado', 'm1', { 'dwc:occurrenceID': 'o2', 'dc:type': 'StillImage', 'dcterms:format': 'image/jpeg', 'cdc:hashSha256': 'a'.repeat(64), 'cdc:bytes': 4000, 'cdc:exif': { GPSLatitude: 43.2345, Make: 'Ficticia' } });
  for (let i = 0; i < extra; i += 1) {
    await w('nota.escrita', `n${i}`, { 'dwc:eventID': 'e1', 'cdc:cuerpoMarkdown': `Nota sin subir ${i}` });
  }
  return a;
}

/** La procedencia que el servidor devuelve con cada apunte redactado (`original_sha256`) y que
 * el motor pasa al almacén al bajar (motor.ts). */
const PROCEDENCIA = new WeakMap<Suceso[], Record<string, string>>();
const bajar = (a: Almacen, nube: Suceso[]) => a.anadir(nube, { verificar: true, procedencia: PROCEDENCIA.get(nube) });

/** Lo que el motor habría subido de esos apuntes (motor.ts, «Subir el registro»). */
async function comoEnLaNube(a: Almacen, hasta?: number): Promise<Suceso[]> {
  const politicas = new Map<string, Sensibilidad>();
  for (const f of await a.filas('proy_ocurrencia')) {
    politicas.set(String(f['dwc:occurrenceID']), (f['cdc:politicaSensibilidad'] as Sensibilidad) ?? 'publico');
  }
  const salida: Suceso[] = [];
  const procedencia: Record<string, string> = {};
  for (const s of await a.desde(TELEFONO, 0, hasta ?? 10_000)) {
    const { redactado, original_sha256, ...resto } = await redactar(s, ALCANCE_POR_DEFECTO, (id) => politicas.get(id));
    if (redactado && original_sha256) procedencia[s.suceso_id] = original_sha256;
    salida.push(resto);
  }
  PROCEDENCIA.set(salida, procedencia);
  return salida;
}

const copiaDe = async (a: Almacen) =>
  leerCopia((await empaquetarCopia({ sucesos: await a.todos(), cuadernoId: null, dispositivoId: null, medio: async () => null })).blob);

test('un aparato con el cuaderno bajado de la nube restaura la copia del teléfono y recupera los originales', async () => {
  const movil = await telefono();
  const nube = await comoEnLaNube(movil);
  const ordenador = await conConciliador();
  await bajar(ordenador, nube);
  const distintos = (await movil.todos()).filter((s, i) => s.carga_sha256 !== nube[i].carga_sha256).length;
  // Redacta la posición de o2, el EXIF de la foto y el recorrido; nada más.
  assert.equal(distintos, 3);

  const copia = await copiaDe(movil);
  const informe = await ordenador.anadir(copia.sucesos, { verificar: true });
  assert.deepEqual(informe, { nuevos: 0, repetidos: copia.sucesos.length - 3, reconstruida: true, sustituidos: 3 });
  // El registro del ordenador es ahora el del teléfono, apunte por apunte, y lo que se ve también.
  assert.deepEqual(await ordenador.todos(), await movil.todos());
  assert.deepEqual(await ordenador.proyeccion(), await movil.proyeccion());
  // Pero el registro en sí no ha cambiado ni una fila: lo que bajó de la nube sigue ahí, y el
  // original va al lado (los disparadores de solo añadir no se tocan).
  const crudas = (await ordenador.bd.todas('SELECT carga_sha256 FROM suceso ORDER BY hlc, suceso_id')).map((f) => f.carga_sha256);
  assert.deepEqual(crudas, nube.map((s) => s.carga_sha256));
  // Una copia sacada ahora del ordenador ya lleva los originales.
  assert.deepEqual((await copiaDe(ordenador)).sucesos, copia.sucesos);

  // Restaurar otra vez no hace nada: ni nuevos ni sustituidos.
  assert.deepEqual(await ordenador.anadir(copia.sucesos, { verificar: true }), { nuevos: 0, repetidos: copia.sucesos.length, reconstruida: false });
  // Y si vuelve a llegar la versión redactada (otra copia sacada de un aparato que bajó de la
  // nube, o un cursor que se repite), se queda el original y no se para nada.
  assert.deepEqual(await bajar(ordenador, nube), { nuevos: 0, repetidos: nube.length, reconstruida: false });
  assert.deepEqual(await ordenador.todos(), await movil.todos());
  // La comprobación de mudanza da por presente lo que está aquí más completo.
  const c = await comprobarCopia({ ...copia, sucesos: nube }, { sucesos: () => ordenador.todos(), huellaDe: async () => null });
  assert.equal(c.sucesos.presentes, nube.length);
  assert.equal(c.sucesos.distintos, 0);
});

test('la copia trae lo que el teléfono apuntó después de su última subida, sin huecos ni duplicados', async () => {
  const movil = await telefono(4);
  const total = (await movil.todos()).length;
  const ordenador = await conConciliador();
  await bajar(ordenador, await comoEnLaNube(movil, total - 4));
  const informe = await ordenador.anadir((await copiaDe(movil)).sucesos, { verificar: true });
  assert.equal(informe.nuevos, 4);
  assert.equal(informe.sustituidos, 3);
  assert.equal((await ordenador.todos()).length, total);
  assert.equal(await ordenador.cursor(TELEFONO), total);
  assert.deepEqual(await ordenador.todos(), await movil.todos());
});

test('la sustitución se puede deshacer y rehacer', async () => {
  const movil = await telefono();
  const nube = await comoEnLaNube(movil);
  const ordenador = await conConciliador();
  await bajar(ordenador, nube);
  const antes = await ordenador.todos();
  await ordenador.anadir((await copiaDe(movil)).sucesos, { verificar: true });
  assert.equal(await ordenador.deshacerSustituciones(), 3);
  assert.deepEqual(await ordenador.todos(), antes);
  assert.equal(await ordenador.deshacerSustituciones(), 0);
  assert.equal((await ordenador.anadir((await copiaDe(movil)).sucesos, { verificar: true })).sustituidos, 3);
  assert.deepEqual(await ordenador.todos(), await movil.todos());
});

test('un «original» que no es el de esa redacción no entra, y no cambia nada', async () => {
  const movil = await telefono();
  const nube = await comoEnLaNube(movil);
  const ordenador = await conConciliador();
  await bajar(ordenador, nube);
  const antes = await ordenador.todos();
  const copia = (await copiaDe(movil)).sucesos;
  const i = copia.findIndex((s) => s.sujeto_id === 'o2' && s.tipo === 'ocurrencia.registrada');

  const falsificar = async (cambio: Record<string, unknown>, metadatos: Partial<Suceso> = {}) => {
    const carga = canonico({ ...JSON.parse(copia[i].carga), ...cambio });
    const falso: Suceso = { ...copia[i], ...metadatos, carga, carga_sha256: await sha256Hex(carga) };
    return copia.map((s, j) => (j === i ? falso : s));
  };
  // Una posición fuera de la celda de 10 km que subió.
  await assert.rejects(ordenador.anadir(await falsificar({ 'dwc:decimalLatitude': 43.5 }), { verificar: true }), /contenido distinto/);
  // Otro campo que la redacción no toca.
  await assert.rejects(ordenador.anadir(await falsificar({ 'dwc:recordedBy': 'Otra' }), { verificar: true }), /contenido distinto/);
  // Los metadatos del apunte, distintos.
  await assert.rejects(ordenador.anadir(await falsificar({}, { registrado_en: '2030-01-01T00:00:00.000Z' }), { verificar: true }), /contenido distinto/);
  // Nada a medias: la restauración fallida no sustituyó ninguno de los otros dos.
  assert.deepEqual(await ordenador.todos(), antes);
});

test('sin conciliador el almacén se comporta como siempre: mismo identificador, otra carga, se para', async () => {
  const movil = await telefono();
  const ordenador = await Almacen.abrir(await abrirSqliteNode());
  await ordenador.anadir(await comoEnLaNube(movil), { verificar: true });
  await assert.rejects(ordenador.anadir((await copiaDe(movil)).sucesos, { verificar: true }), /contenido distinto/);
});

test('reconocer una redacción: solo de su original, en las dos direcciones correctas', async () => {
  const movil = await telefono();
  const nube = await comoEnLaNube(movil);
  const originales = await movil.todos();
  for (const [k, o] of originales.entries()) {
    const r = nube[k];
    if (r.carga === o.carga) {
      assert.equal(conciliarRedaccion(o, r), 'conflicto', 'idénticos no llegan aquí; si llegan, no se adivina');
      continue;
    }
    assert.ok(esRedaccionDe(r, o), o.tipo);
    assert.ok(!esRedaccionDe(o, r), o.tipo);
    assert.equal(conciliarRedaccion(r, o, { originalDeclarado: o.carga_sha256 }), 'sustituir');
    // Sin procedencia, o con otra, no se impone: se aparta (dictamen de Codex, hallazgo 1).
    assert.equal(conciliarRedaccion(r, o), 'apartar');
    assert.equal(conciliarRedaccion(r, o, { originalDeclarado: 'f'.repeat(64) }), 'apartar');
    assert.equal(conciliarRedaccion(o, r), 'quedarse');
  }
  // Una redacción de un apunte no es redacción de otro, aunque se parezca.
  const [o1] = originales.filter((s) => s.sujeto_id === 'o1');
  const r2 = nube.find((s) => s.sujeto_id === 'o2' && s.tipo === 'ocurrencia.registrada')!;
  assert.ok(!esRedaccionDe({ ...r2, suceso_id: o1.suceso_id }, o1));
});

// --- Copias dañadas (cliente/src/rescate.ts) ---------------------------------------------

test('copia con un apunte dañado: entra todo lo anterior de ese aparato y lo de los demás, y se dice qué no', async () => {
  const movil = await telefono(3);
  // Un segundo aparato del mismo cuaderno, con lo suyo.
  const e2 = await movil.escritor(CUADERNO, 'pc-bbbbbb');
  for (let i = 0; i < 2; i += 1) {
    await movil.anadir([await e2.escribir('nota.escrita', `p${i}`, { 'dwc:eventID': 'e1', 'cdc:cuerpoMarkdown': `Desde el ordenador ${i}` })], { verificar: false });
  }
  const copia = (await copiaDe(movil)).sucesos;
  const delMovil = copia.filter((s) => s.dispositivo_id === TELEFONO).sort((a, b) => a.seq - b.seq);
  const roto = delMovil[5]; // seq 6: un byte cambiado en la carga
  const danada = copia.map((s) => (s === roto ? { ...s, carga: s.carga.replace('"', "'") } : s));

  const destino = await conConciliador();
  // La restauración de siempre lo rechaza entero…
  await assert.rejects(destino.anadir(danada, { verificar: true }));
  assert.equal((await destino.todos()).length, 0);
  // … y el rescate salva lo sano.
  const r = await ingerirRescatando(danada, (s, o) => destino.anadir(s, o));
  assert.equal(r.nuevos, 5 + 2);
  assert.deepEqual(r.descartes.map((d) => [d.dispositivo, d.desdeSeq, d.cuantos]), [[TELEFONO, 6, delMovil.length - 5]]);
  assert.match(r.descartes[0].motivo, /no cuadra/);
  assert.equal(await destino.cursor(TELEFONO), 5);
  assert.equal(await destino.cursor('pc-bbbbbb'), 2);
  assert.match(describirDescartes(r.descartes), /desde el apunte 6/);

  // Una copia sana restaurada después completa lo que faltaba, sin duplicar.
  const despues = await ingerirRescatando(copia, (s, o) => destino.anadir(s, o));
  assert.deepEqual([despues.nuevos, despues.descartes.length], [delMovil.length - 5, 0]);
  assert.deepEqual(await destino.todos(), await movil.todos());
});

test('copia a la que le falta un apunte: entra hasta el hueco', async () => {
  const movil = await telefono(2);
  const copia = (await copiaDe(movil)).sucesos.filter((s) => s.seq !== 4);
  const destino = await conConciliador();
  const r = await ingerirRescatando(copia, (s, o) => destino.anadir(s, o));
  assert.equal(r.nuevos, 3);
  assert.equal(r.descartes[0].desdeSeq, 5);
  assert.match(r.descartes[0].motivo, /falta el apunte 4/);
});

test('copia inservible: sin nada que salvar, el error de siempre', async () => {
  const movil = await telefono();
  const copia = (await copiaDe(movil)).sucesos.map((s) => ({ ...s, carga_sha256: '0'.repeat(64) }));
  const destino = await conConciliador();
  await assert.rejects(ingerirRescatando(copia, (s, o) => destino.anadir(s, o)), /no cuadra/);
  assert.equal((await destino.todos()).length, 0);
});

// --- Dictamen de Codex del 21-12-2026 ---------------------------------------------------------

/** Una segunda versión de o2 con su propia huella válida y una latitud que cae en la misma celda
 * que la verdadera: redactarla da lo mismo, así que «es compatible», pero no es la original. */
async function o2Falso(copia: Suceso[]): Promise<Suceso[]> {
  const i = copia.findIndex((s) => s.sujeto_id === 'o2' && s.tipo === 'ocurrencia.registrada');
  const carga = canonico({ ...JSON.parse(copia[i].carga), 'dwc:decimalLatitude': 43.2346 });
  const falso: Suceso = { ...copia[i], carga, carga_sha256: await sha256Hex(carga) };
  return copia.map((s, j) => (j === i ? falso : s));
}
const latitudDeO2 = async (a: Almacen) =>
  JSON.parse((await a.todos()).find((s) => s.sujeto_id === 'o2' && s.tipo === 'ocurrencia.registrada')!.carga)['dwc:decimalLatitude'];

test('hallazgo 1: un «original» compatible pero sin la procedencia declarada se aparta, no sustituye', async () => {
  const movil = await telefono();
  const nube = await comoEnLaNube(movil);
  const ordenador = await conConciliador();
  await bajar(ordenador, nube);
  const redactada = await latitudDeO2(ordenador);
  const falsa = await o2Falso((await copiaDe(movil)).sucesos);
  // La premisa del hallazgo: el falso es redacción-compatible con lo que bajó.
  const r2 = nube.find((s) => s.sujeto_id === 'o2' && s.tipo === 'ocurrencia.registrada')!;
  assert.ok(esRedaccionDe(r2, falsa.find((s) => s.suceso_id === r2.suceso_id)!));

  const informe = await ordenador.anadir(falsa, { verificar: true });
  assert.equal(informe.apartados, 1);
  assert.equal(informe.sustituidos, 2, 'la foto y el recorrido, que sí acreditan su procedencia');
  assert.equal(await latitudDeO2(ordenador), redactada, 'se sigue viendo lo redactado, no 43,2346');
  assert.deepEqual((await ordenador.apartados()).map((a) => a.suceso_id), [r2.suceso_id]);
  // Y el verdadero, después, sí entra.
  assert.equal((await ordenador.anadir((await copiaDe(movil)).sucesos, { verificar: true })).sustituidos, 1);
  assert.equal(await latitudDeO2(ordenador), 43.2345);
  assert.deepEqual(await ordenador.todos(), await movil.todos());
});

test('hallazgo 1: sin procedencia (bajado sin ella) ningún original se impone', async () => {
  const movil = await telefono();
  const ordenador = await conConciliador();
  await ordenador.anadir(await comoEnLaNube(movil), { verificar: true });
  const informe = await ordenador.anadir((await copiaDe(movil)).sucesos, { verificar: true });
  assert.equal(informe.sustituidos, undefined);
  assert.equal(informe.apartados, 3);
});

test('hallazgo 2: un solo lote con las dos versiones deja el mismo historial que dos llamadas, en cualquier orden', async () => {
  const movil = await telefono();
  const nube = await comoEnLaNube(movil);
  const copia = (await copiaDe(movil)).sucesos;
  const procedencia = PROCEDENCIA.get(nube);
  const crudas = async (a: Almacen) => (await a.bd.todas('SELECT carga_sha256 FROM suceso ORDER BY hlc, suceso_id')).map((f) => f.carga_sha256);

  for (const lote of [[...nube, ...copia], [...copia, ...nube]]) {
    const a = await conConciliador();
    const informe = await a.anadir(lote, { verificar: true, procedencia });
    assert.equal(informe.sustituidos, 3);
    // A la tabla base va siempre lo redactado, como si hubiera bajado antes de restaurar.
    assert.deepEqual(await crudas(a), nube.map((s) => s.carga_sha256));
    assert.deepEqual(await a.todos(), await movil.todos());
    // Y deshacer vuelve a lo redactado, igual que por el otro camino.
    assert.equal(await a.deshacerSustituciones(), 3);
    assert.equal(await latitudDeO2(a), await latitudDeO2(await (async () => { const b = await conConciliador(); await bajar(b, nube); return b; })()));
  }
  // El falso en el mismo lote tampoco entra por la puerta de atrás.
  const a = await conConciliador();
  const informe = await a.anadir([...nube, ...(await o2Falso(copia))], { verificar: true, procedencia });
  assert.equal(informe.apartados, 1);
  assert.notEqual(await latitudDeO2(a), 43.2346);
});

test('hallazgo 4: una copia dañada de un apunte junto a la buena no tira lo que sigue, en ningún orden', async () => {
  const movil = await telefono(3);
  const buenos = (await copiaDe(movil)).sucesos;
  assert.equal(buenos.length, 10);
  const danado: Suceso = { ...buenos[1], carga: buenos[1].carga.replace('}', ',"x":1}') };
  for (const copia of [[buenos[0], danado, ...buenos.slice(1)], [...buenos, danado], [danado, ...[...buenos].reverse()]]) {
    const destino = await conConciliador();
    const r = await ingerirRescatando(copia, (s, o) => destino.anadir(s, o));
    assert.equal(r.nuevos, 10, 'entran los diez buenos');
    assert.deepEqual(r.descartes, []);
    assert.equal(r.divergencias.length, 1);
    assert.equal(r.divergencias[0].seq, buenos[1].seq);
    assert.deepEqual(await destino.todos(), await movil.todos());
  }
});

test('hallazgo 4: dos versiones válidas del mismo apunte no pasan en silencio, en ningún orden', async () => {
  const movil = await telefono(3);
  const buenos = (await copiaDe(movil)).sucesos;
  const k = buenos.findIndex((s) => s.tipo === 'nota.escrita');
  const carga = canonico({ ...JSON.parse(buenos[k].carga), 'cdc:cuerpoMarkdown': 'Otra cosa' });
  const otra: Suceso = { ...buenos[k], carga, carga_sha256: await sha256Hex(carga) };
  for (const copia of [[...buenos, otra], [otra, ...buenos]]) {
    const destino = await conConciliador();
    const r = await ingerirRescatando(copia, (s, o) => destino.anadir(s, o));
    assert.equal(r.divergencias.length, 1);
    assert.equal(r.divergencias[0].seq, buenos[k].seq);
    // Entra el tramo inequívoco y lo demás se descarta diciendo por qué; nada se elige a ciegas.
    assert.equal(r.nuevos, k);
    assert.equal(r.descartes.length, 1);
    assert.equal(r.descartes[0].desdeSeq, buenos[k].seq);
    assert.match(r.descartes[0].motivo, /versiones distintas/);
  }
});

test('hallazgo 7: la misma base, leída por el cliente y por Python, da los mismos apuntes', async () => {
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { execFileSync } = await import('node:child_process');
  const carpeta = mkdtempSync(join(tmpdir(), 'cdc-equivalencia-'));
  try {
    const ruta = join(carpeta, 'campo.sqlite');
    const movil = await telefono();
    const nube = await comoEnLaNube(movil);
    const ordenador = await Almacen.abrir(abrirSqliteNode(ruta), { conciliador: conciliarRedaccion });
    await bajar(ordenador, nube);
    assert.equal((await ordenador.anadir((await copiaDe(movil)).sucesos, { verificar: true })).sustituidos, 3);
    const vigente = (await ordenador.todos()).map((s) => s.carga_sha256);
    await ordenador.cerrar();
    const leido = JSON.parse(
      execFileSync('python', ['-c', [
        'import json, sys',
        'from nucleo.registro.almacen import Almacen',
        'a = Almacen.abrir(sys.argv[1])',
        'print(json.dumps({"vigente": [s.carga_sha256 for s in a.todos()], "base": [s.carga_sha256 for s in a.todos_tal_cual()]}))',
      ].join('\n'), ruta], { encoding: 'utf8' }),
    );
    assert.deepEqual(leido.vigente, vigente, 'Python ve los originales restaurados, como el cliente');
    assert.deepEqual(leido.base, nube.map((s) => s.carga_sha256), 'y la tabla tal cual sigue siendo lo que bajó');
    assert.notDeepEqual(leido.vigente, leido.base);
  } finally {
    rmSync(carpeta, { recursive: true, force: true });
  }
});

// --- Revisión independiente (Fable) del 21-12-2026 ---------------------------------------------

test('Fable A2: copia falsa antes de vincular; la nube la desplaza, el original verdadero entra después y deshacer no vuelve a lo falso', async () => {
  const movil = await telefono(3);
  const total = (await movil.todos()).length;
  // La nube y la copia falsa, de antes de las tres últimas notas.
  const nube = await comoEnLaNube(movil, total - 3);
  const ordenador = await conConciliador();
  // 1. Una copia «compatible» pero falsa, restaurada antes de vincular.
  const primeros = new Set(nube.map((s) => s.suceso_id));
  await ordenador.anadir(await o2Falso((await copiaDe(movil)).sucesos.filter((s) => primeros.has(s.suceso_id))), { verificar: true });
  assert.equal(await latitudDeO2(ordenador), 43.2346);
  // 2. Vincular: la nube declara otra huella para el original de o2. Lo falso deja de ser vigente.
  const informe = await bajar(ordenador, nube);
  assert.equal(informe.sustituidos, 1);
  assert.equal(informe.apartados, 1);
  const redactada = JSON.parse(nube.find((s) => s.sujeto_id === 'o2' && s.tipo === 'ocurrencia.registrada')!.carga)['dwc:decimalLatitude'];
  assert.equal(await latitudDeO2(ordenador), redactada);
  assert.equal((await ordenador.apartados())[0].motivo, 'original no acreditado: la nube declara otra huella');
  // 3. La copia verdadera entra, con lo que el teléfono apuntó después.
  const r = await ingerirRescatando((await copiaDe(movil)).sucesos, (s, o) => ordenador.anadir(s, o));
  assert.equal(await latitudDeO2(ordenador), 43.2345);
  assert.equal(r.descartes.length, 0);
  assert.equal(r.nuevos, 3, 'las tres notas de después');
  assert.deepEqual(await ordenador.todos(), await movil.todos());
  // 4. Deshacer la restauración vuelve a lo acreditado, nunca a lo falso.
  await ordenador.deshacerSustituciones();
  assert.equal(await latitudDeO2(ordenador), redactada);
});

test('Fable F2: un lote sin procedencia con las dos versiones deja la misma base en los dos órdenes y aparta el original, no la redactada', async () => {
  const movil = await telefono();
  const nube = await comoEnLaNube(movil);
  const copia = (await copiaDe(movil)).sucesos;
  const crudas = async (a: Almacen) => (await a.bd.todas('SELECT carga_sha256 FROM suceso ORDER BY hlc, suceso_id')).map((f) => f.carga_sha256);
  for (const lote of [[...copia, ...nube], [...nube, ...copia]]) {
    const a = await conConciliador();
    const informe = await a.anadir(lote, { verificar: true });
    assert.equal(informe.apartados, 3);
    assert.deepEqual(await crudas(a), nube.map((s) => s.carga_sha256), 'a la base va lo redactado');
    const apartadas = new Set((await a.apartados()).map((x) => x.carga_sha256));
    const originales = copia.filter((s, i) => s.carga_sha256 !== nube[i].carga_sha256).map((s) => s.carga_sha256);
    assert.deepEqual(new Set(originales), apartadas, 'lo apartado son los originales sin acreditar');
  }
});

test('Fable I2: un conflicto con lo ya guardado no corta la cadena: entra lo que sigue y se dice', async () => {
  const movil = await telefono(3);
  const buenos = (await copiaDe(movil)).sucesos;
  const destino = await conConciliador();
  await destino.anadir(buenos.slice(0, 6), { verificar: true });
  const k = 4; // el apunte 5, o2
  const carga = canonico({ ...JSON.parse(buenos[k].carga), 'dwc:decimalLatitude': 40.1 });
  const otra = { ...buenos[k], carga, carga_sha256: await sha256Hex(carga) };
  const r = await ingerirRescatando(buenos.map((s, i) => (i === k ? otra : s)), (s, o) => destino.anadir(s, o));
  assert.equal(r.nuevos, 4, 'los apuntes 7 a 10');
  assert.deepEqual(r.descartes, []);
  assert.ok(r.divergencias.some((d) => d.seq === 5));
  assert.equal(await destino.cursor(TELEFONO), 10);
});

test('Fable I2: un error al plegar deja entrar lo anterior y dice desde dónde no', async () => {
  const movil = await telefono(3);
  const buenos = (await copiaDe(movil)).sucesos;
  const raro = { ...buenos[7], tipo: 'cosa.rara' };
  const destino = await conConciliador();
  const r = await ingerirRescatando(buenos.map((s, i) => (i === 7 ? raro : s)), (s, o) => destino.anadir(s, o));
  assert.equal(r.nuevos, 7);
  assert.equal(r.descartes.length, 1);
  assert.equal(r.descartes[0].desdeSeq, 8);
});

test('Fable I4: una corrección hecha después de ver un apunte con el reloj adelantado gana', async () => {
  const a = await conConciliador();
  const e = await a.escritor(CUADERNO, 'adelantado-aaaa');
  // Doce horas: dentro del margen de un día en que una marca ajena se adopta. Antes eran cinco
  // años; más allá del margen ya no se adopta (segunda revisión de Fable, N1; prueba de abajo).
  const adelantado = Date.now() + 12 * 3600 * 1000;
  const n1 = await e.escribir('nota.escrita', 'n1', { 'cdc:cuerpoMarkdown': 'escrita con el reloj mal' }, { ahoraMs: adelantado });
  await a.anadir([n1], { verificar: false });
  const b = await conConciliador();
  await b.anadir([n1], { verificar: true });
  const eb = await b.escritor(CUADERNO, 'bien-bbbb');
  await b.anadir([await eb.escribir('nota.revisada', 'n1', { 'cdc:cuerpoMarkdown': 'corregida después' })], { verificar: false });
  const nota = (await b.filas('proy_nota')).find((f) => Object.values(f).includes('n1'))!;
  assert.equal(nota['cdc:cuerpoMarkdown'], 'corregida después');
});

test('Fable 2, N1: un apunte con la marca máxima no deja el cuaderno sin poder escribirse', async () => {
  const a = await conConciliador();
  const e = await a.escritor(CUADERNO, 'adelantado-aaaa');
  const n1 = await e.escribir('nota.escrita', 'n1', { 'cdc:cuerpoMarkdown': 'con un reloj imposible' });
  const veneno = { ...n1, hlc: '9999999999999-99999-adelantado-aaaa' };
  const b = await conConciliador();
  const eb0 = await b.escritor(CUADERNO, 'bien-bbbb');
  await b.anadir([await eb0.escribir('nota.escrita', 'n0', { 'cdc:cuerpoMarkdown': 'antes' })], { verificar: false });
  await b.anadir([veneno], { verificar: true });
  // El escritor ya abierto sigue escribiendo, como hace el trabajador al recibir lo que baja.
  eb0.reloj.recibir(veneno.hlc, Date.now());
  const n2 = await eb0.escribir('nota.escrita', 'n2', { 'cdc:cuerpoMarkdown': 'después, con el escritor abierto' });
  await b.anadir([n2], { verificar: false });
  // Y uno nuevo, tras «reiniciar», también: abrir no lanza y lo escrito lleva la hora de aquí.
  const eb = await b.escritor(CUADERNO, 'bien-bbbb');
  const n3 = await eb.escribir('nota.escrita', 'n3', { 'cdc:cuerpoMarkdown': 'después de reiniciar' });
  await b.anadir([n3], { verificar: false });
  assert.ok(Number(n3.hlc.slice(0, 13)) < Date.now() + 60_000, 'no adopta la marca imposible');
  assert.ok(n3.hlc > n2.hlc && n2.hlc > (await b.desde('bien-bbbb', 0, 1))[0].hlc, 'las marcas propias siguen creciendo');
  assert.equal((await b.filas('proy_nota')).length, 4);
});

test('Fable 2, N1: el contador agotado pasa al milisegundo siguiente y el orden se conserva', () => {
  const r = new Reloj('d1', 9_000, MAX_CONTADOR);
  const m = r.emitir(9_000);
  assert.deepEqual([m.fisicoMs, m.contador], [9_001, 0]);
  assert.ok(formatear(m) > formatear({ fisicoMs: 9_000, contador: MAX_CONTADOR, dispositivoId: 'd1' }));
  // Recibir justo en el borde tampoco rompe: una marca ajena dentro del margen, con el contador lleno.
  const ahora = 1_800_000_000_000;
  const cerca = ahora + MARGEN_ADELANTO_MS;
  const r2 = new Reloj('d2');
  const m2 = r2.recibir(`${cerca}-99999-otro`, ahora);
  assert.deepEqual([m2.fisicoMs, m2.contador], [cerca + 1, 0]);
  // Un milisegundo más allá del margen ya no se adopta.
  const r3 = new Reloj('d3');
  assert.equal(r3.recibir(`${cerca + 1}-00000-otro`, ahora).fisicoMs, ahora);
});

test('Fable M2: con la huella declarada, el original entra aunque la redacción guardada ya no la reproduzca el código de hoy', async () => {
  const movil = await telefono();
  const nube = await comoEnLaNube(movil);
  const i = nube.findIndex((s) => s.sujeto_id === 'o2' && s.tipo === 'ocurrencia.registrada');
  // Una redacción hecha por una versión anterior del código: otra incertidumbre.
  const carga = canonico({ ...JSON.parse(nube[i].carga), 'dwc:coordinateUncertaintyInMeters': 12345 });
  const vieja = [...nube];
  vieja[i] = { ...nube[i], carga, carga_sha256: await sha256Hex(carga) };
  const ordenador = await conConciliador();
  await ordenador.anadir(vieja, { verificar: true, procedencia: PROCEDENCIA.get(nube) });
  const r = await ordenador.anadir((await copiaDe(movil)).sucesos, { verificar: true });
  assert.equal(r.sustituidos, 3);
  assert.equal(await latitudDeO2(ordenador), 43.2345);
});

test('Fable M4: una base con superposición se lee igual con o sin conciliador', async () => {
  const movil = await telefono();
  const nube = await comoEnLaNube(movil);
  const ordenador = await conConciliador();
  await bajar(ordenador, nube);
  await ordenador.anadir((await copiaDe(movil)).sucesos, { verificar: true });
  const sinConciliador = await Almacen.abrir(ordenador.bd);
  assert.deepEqual(await sinConciliador.todos(), await ordenador.todos());
});

test('Fable M5: lo apartado viaja en la copia y sigue apartado al restaurar', async () => {
  const movil = await telefono();
  const nube = await comoEnLaNube(movil);
  const ordenador = await conConciliador();
  await bajar(ordenador, nube);
  await ordenador.anadir(await o2Falso((await copiaDe(movil)).sucesos), { verificar: true });
  const apartados = await ordenador.apartados();
  assert.equal(apartados.length, 1);
  const copia = await leerCopia((await empaquetarCopia({ sucesos: await ordenador.todos(), cuadernoId: null, dispositivoId: null, medio: async () => null, apartados })).blob);
  assert.equal(copia.apartados.length, 1);
  const otro = await conConciliador();
  await otro.anadir(copia.sucesos, { verificar: true });
  assert.equal(await otro.guardarApartados(copia.apartados), 1);
  assert.deepEqual((await otro.apartados()).map((a) => a.carga_sha256), apartados.map((a) => a.carga_sha256));
});

test('Fable I1: la celda se calcula en decimal exacto, como el servidor', async () => {
  const { generalizar } = await import('./redaccion.ts');
  assert.equal(generalizar(-4.98, 0.01), -4.975);
  assert.equal(generalizar(43.3, 0.1), 43.35);
  assert.equal(generalizar(43.235, 0.01), 43.235);
  assert.equal(generalizar(-3.5, 1), -3.5);
  assert.equal(generalizar(0.0049, 0.01), 0.005);
  assert.equal(generalizar(-0.0001, 0.01), -0.005);
  assert.equal(generalizar(43.201234, 0.01), 43.205);
  assert.equal(generalizar(-3.831234, 0.1), -3.85);
});

// --- Segunda revisión de Fable (21-12-2026) --------------------------------------------------

test('Fable 2, N7: la celda sale de la escritura decimal del número, también pegada a un borde', () => {
  // Con `toFixed(12)` estos dos se redondeaban al otro lado del borde.
  assert.equal(generalizar(0.00999999999999, 0.01), 0.005);
  assert.equal(generalizar(-1e-13, 0.01), -0.005);
  // Los vecinos: el borde exacto cae en la celda de arriba, y lo de antes sigue igual.
  assert.equal(generalizar(0.01, 0.01), 0.015);
  assert.equal(generalizar(-0.01, 0.01), -0.005);
  assert.equal(generalizar(1e-7, 0.01), 0.005);
  assert.equal(generalizar(-4.98, 0.01), -4.975);
  assert.equal(generalizar(-180, 1), -179.5);
  assert.equal(generalizar(1e21, 1), 1e21 + 0.5);
  // Lo que no es un número finito no lanza: no es una posición y se deja como está.
  assert.ok(Number.isNaN(generalizar(Number.NaN, 0.01)));
  assert.equal(generalizar(Number.POSITIVE_INFINITY, 1), Number.POSITIVE_INFINITY);
});

test('Fable 2, N3: la malla de una carga se deduce de la posición, no de la incertidumbre', () => {
  const con = (lat: number, lon: number, inc?: number) => ({ 'dwc:decimalLatitude': lat, 'dwc:decimalLongitude': lon, ...(inc === undefined ? {} : { 'dwc:coordinateUncertaintyInMeters': inc }) });
  assert.equal(rangoDeMalla(con(43.235, -3.875)), 1);
  assert.equal(rangoDeMalla(con(43.25, -3.85)), 2);
  assert.equal(rangoDeMalla(con(43.5, -3.5)), 3);
  // Una posición exacta con una precisión mala de origen no está en ninguna malla.
  assert.equal(rangoDeMalla(con(43.201234, -3.831234, 1500)), 0);
  assert.equal(rangoDeMalla(con(43.201234, -3.831234, 150000)), 0);
  // Mezcla de mallas, o sin posición: ninguna.
  assert.equal(rangoDeMalla(con(43.235, -3.85)), 0);
  assert.equal(rangoDeMalla({ 'cdc:nombre': 'x' }), 0);
  assert.equal(rangoDeMalla('no es JSON'), 0);
  // Un parche con una sola coordenada también se reconoce.
  assert.equal(rangoDeMalla({ 'dwc:decimalLatitude': 43.5 }), 3);
});

test('Fable 2, N8: manda la política más estricta, la del apunte o la fijada después', async () => {
  const a = await conConciliador();
  const e = await a.escritor(CUADERNO, TELEFONO);
  const s = await e.escribir('ocurrencia.registrada', 'o9', { 'dwc:eventID': 'e1', 'dwc:recordedBy': 'Elisa', 'dwc:decimalLatitude': 43.2345, 'dwc:decimalLongitude': -3.8765, 'dwc:coordinateUncertaintyInMeters': 6, 'cdc:politicaSensibilidad': 'difuso_1km' });
  const latCon = async (vigente: Sensibilidad | undefined) => JSON.parse((await redactar(s, ALCANCE_POR_DEFECTO, () => vigente)).carga)['dwc:decimalLatitude'];
  assert.equal(await latCon('difuso_10km'), 43.25, 'endurecida después: llega');
  assert.equal(await latCon('retenido'), 43.5);
  // Los vecinos: relajarla no afina, y sin política vigente vale la del apunte.
  assert.equal(await latCon('publico'), 43.235);
  assert.equal(await latCon(undefined), 43.235);
});

test('Fable 2, N5: una divergencia en una copia grande no se paga número a número', async () => {
  const movil = await telefono(300);
  const buenos = (await copiaDe(movil)).sucesos;
  const destino = await conConciliador();
  await destino.anadir(buenos.slice(0, 6), { verificar: true });
  // Una nota propia posterior: todo lo que entre después llega «atrasado» y reconstruye.
  const propio = await destino.escritor(CUADERNO, 'ordenador-bbbb');
  await destino.anadir([await propio.escribir('nota.escrita', 'propia', { 'cdc:cuerpoMarkdown': 'del ordenador' })], { verificar: false });
  const k = 4;
  const carga = canonico({ ...JSON.parse(buenos[k].carga), 'dwc:decimalLatitude': 40.1 });
  const otra = { ...buenos[k], carga, carga_sha256: await sha256Hex(carga) };
  let llamadas = 0;
  const r = await ingerirRescatando(buenos.map((s, i) => (i === k ? otra : s)), (s, o) => {
    llamadas += 1;
    return destino.anadir(s, o);
  });
  assert.equal(r.nuevos, buenos.length - 6);
  assert.deepEqual(r.descartes, []);
  assert.deepEqual(r.divergencias.map((d) => d.seq), [5]);
  assert.equal(await destino.cursor(TELEFONO), buenos.length);
  // Por mitades: del orden de 2·log2(n) lotes, no uno por apunte (eran más de 300).
  assert.ok(llamadas <= 2 * Math.ceil(Math.log2(buenos.length)) + 4, `demasiados lotes: ${llamadas}`);
});

test('Fable 2, N5: por mitades se sigue cortando donde hay que cortar, y entra lo anterior', async () => {
  const movil = await telefono(40);
  const buenos = (await copiaDe(movil)).sucesos;
  const raro = { ...buenos[30], tipo: 'cosa.rara' };
  const destino = await conConciliador();
  const r = await ingerirRescatando(buenos.map((s, i) => (i === 30 ? raro : s)), (s, o) => destino.anadir(s, o));
  assert.equal(r.nuevos, 30);
  assert.equal(r.descartes.length, 1);
  assert.equal(r.descartes[0].desdeSeq, 31);
  assert.equal(r.descartes[0].cuantos, buenos.length - 30);
  assert.equal(await destino.cursor(TELEFONO), 30);
});

test('Fable 2, N9: una línea mala en apartados.jsonl no impide leer la copia, y lo apartado ajeno no se guarda', async () => {
  const movil = await telefono();
  const nube = await comoEnLaNube(movil);
  const ordenador = await conConciliador();
  await bajar(ordenador, nube);
  await ordenador.anadir(await o2Falso((await copiaDe(movil)).sucesos), { verificar: true });
  const apartados = await ordenador.apartados();
  const { blob } = await empaquetarCopia({ sucesos: await ordenador.todos(), cuadernoId: null, dispositivoId: null, medio: async () => null, apartados });
  const texto = new TextDecoder();
  const entradas = [];
  for (const e of await desempaquetar(blob)) {
    let datos = await e.leer();
    if (e.nombre === 'apartados.jsonl') {
      datos = new TextEncoder().encode(`esto no es JSON\nnull\n{"suceso_id":7}\n${texto.decode(datos)}`);
    }
    entradas.push({ nombre: e.nombre, datos });
  }
  const copia = await leerCopia(await empaquetar(entradas));
  assert.equal(copia.apartados.length, 1, 'la línea buena se lee; las tres malas se saltan');
  const otro = await conConciliador();
  await otro.anadir(copia.sucesos, { verificar: true });
  const cargaAjena = canonico({ x: 1 });
  const guardados = await otro.guardarApartados([
    ...copia.apartados.map((a) => ({ ...a, motivo: 'm'.repeat(5000) })),
    { suceso_id: '00000000-0000-7000-8000-000000000000', carga: cargaAjena, carga_sha256: await sha256Hex(cargaAjena), motivo: 'de un apunte que no existe' },
  ]);
  assert.equal(guardados, 1);
  assert.equal((await otro.apartados())[0].motivo.length, 500);
});

test('Fable 2, N4: lo que la nube declara permite encontrar un «original» que no lo es', async () => {
  const movil = await telefono();
  const nube = await comoEnLaNube(movil);
  const declaraciones = Object.entries(PROCEDENCIA.get(nube)!).map(([suceso_id, original_sha256]) => ({
    suceso_id, original_sha256, carga_sha256: nube.find((s) => s.suceso_id === suceso_id)!.carga_sha256,
  }));
  assert.equal(declaraciones.length, 3);
  // El teléfono (originales) y un aparato que bajó de la nube (redactados): nada que revisar.
  assert.deepEqual(await movil.porRevisar(declaraciones), []);
  const bajado = await conConciliador();
  await bajar(bajado, nube);
  assert.deepEqual(await bajado.porRevisar(declaraciones), []);
  // Un aparato que restauró una copia manipulada antes de vincular: ese apunte, y solo ese.
  const falsos = await o2Falso((await copiaDe(movil)).sucesos);
  const enganado = await conConciliador();
  await enganado.anadir(falsos, { verificar: true });
  const o2 = nube.find((s) => s.sujeto_id === 'o2' && s.tipo === 'ocurrencia.registrada')!;
  assert.deepEqual(await enganado.porRevisar(declaraciones), [o2.suceso_id]);
  // Lo que hace el motor con eso: traer lo de la nube con su procedencia. Lo falso se desplaza.
  await enganado.anadir([o2], { verificar: true, procedencia: { [o2.suceso_id]: PROCEDENCIA.get(nube)![o2.suceso_id] } });
  assert.equal(await latitudDeO2(enganado), 43.25, 'vigente: lo que hay en la nube');
  assert.equal((await enganado.apartados()).length, 1, 'lo falso queda apartado, no perdido');
  assert.deepEqual(await enganado.porRevisar(declaraciones), []);
  // Y el original verdadero ya puede entrar.
  await enganado.anadir((await copiaDe(movil)).sucesos, { verificar: true });
  assert.equal(await latitudDeO2(enganado), 43.2345);
});
