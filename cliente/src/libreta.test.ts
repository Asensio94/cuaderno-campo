import assert from 'node:assert/strict';
import { test } from 'node:test';

import { FILTROS_VACIOS, contarFiltros, filtrar, lugaresDe, type Ficha, type Filtros } from './libreta.ts';

const ficha = (id: string, extra: Partial<Ficha>): Ficha => ({
  id,
  salidaId: 's1',
  cuando: '2026-10-12T09:30:00+02:00',
  lugar: 'Hayedo de prueba',
  texto: '',
  grupos: [],
  fotos: 0,
  audios: 0,
  determinada: false,
  conPosicion: true,
  ...extra,
});

const SETA = ficha('seta', { texto: 'Sombrero pardo, láminas blancas. Amanita rubescens', grupos: ['Hongo'], fotos: 4 });
const AVE = ficha('ave', { texto: 'Canta desde el avellano. Cinclus cinclus mirlo acuático', audios: 1, determinada: true, cuando: '2026-10-14T07:05:00+02:00', salidaId: 's2', lugar: 'Río de prueba' });
const HUELLA = ficha('huella', { texto: 'Huellas en el barro del camino', conPosicion: false, cuando: '2026-11-02T17:40:00+01:00', salidaId: 's3', lugar: '' });
const TODAS = [SETA, AVE, HUELLA];
const ids = (f: readonly Ficha[]) => f.map((x) => x.id).sort();

test('sin filtros salen todas', () => {
  assert.deepEqual(ids(filtrar(TODAS, FILTROS_VACIOS)), ['ave', 'huella', 'seta']);
  assert.equal(contarFiltros(FILTROS_VACIOS), 0);
});

test('el texto se busca sin tildes ni mayúsculas, y todas las palabras tienen que estar', () => {
  assert.deepEqual(ids(filtrar(TODAS, { ...FILTROS_VACIOS, texto: 'LAMINAS' })), ['seta']);
  assert.deepEqual(ids(filtrar(TODAS, { ...FILTROS_VACIOS, texto: 'mirlo acuatico' })), ['ave']);
  assert.deepEqual(ids(filtrar(TODAS, { ...FILTROS_VACIOS, texto: 'mirlo sombrero' })), []);
  assert.deepEqual(ids(filtrar(TODAS, { ...FILTROS_VACIOS, texto: '   ' })), ['ave', 'huella', 'seta']);
});

test('el lugar también se busca como texto', () => {
  assert.deepEqual(ids(filtrar(TODAS, { ...FILTROS_VACIOS, texto: 'rio' })), ['ave']);
});

test('las fechas son días locales, con los dos extremos dentro', () => {
  assert.deepEqual(ids(filtrar(TODAS, { ...FILTROS_VACIOS, desde: '2026-10-14' })), ['ave', 'huella']);
  assert.deepEqual(ids(filtrar(TODAS, { ...FILTROS_VACIOS, hasta: '2026-10-14' })), ['ave', 'seta']);
  assert.deepEqual(ids(filtrar(TODAS, { ...FILTROS_VACIOS, desde: '2026-10-14', hasta: '2026-10-14' })), ['ave']);
});

test('pendiente de identificar, medios y sin posición', () => {
  assert.deepEqual(ids(filtrar(TODAS, { ...FILTROS_VACIOS, pendiente: true })), ['huella', 'seta']);
  assert.deepEqual(ids(filtrar(TODAS, { ...FILTROS_VACIOS, medio: 'foto' })), ['seta']);
  assert.deepEqual(ids(filtrar(TODAS, { ...FILTROS_VACIOS, medio: 'audio' })), ['ave']);
  assert.deepEqual(ids(filtrar(TODAS, { ...FILTROS_VACIOS, medio: 'sin' })), ['huella']);
  assert.deepEqual(ids(filtrar(TODAS, { ...FILTROS_VACIOS, sinPosicion: true })), ['huella']);
});

test('grupo y lugar; una salida sin lugar se filtra como tal', () => {
  assert.deepEqual(ids(filtrar(TODAS, { ...FILTROS_VACIOS, grupo: 'Hongo' })), ['seta']);
  assert.deepEqual(ids(filtrar(TODAS, { ...FILTROS_VACIOS, lugar: 'Río de prueba' })), ['ave']);
  assert.deepEqual(ids(filtrar(TODAS, { ...FILTROS_VACIOS, lugar: '—' })), ['huella']);
  assert.deepEqual(lugaresDe(TODAS), ['Hayedo de prueba', 'Río de prueba', '—']);
});

test('los filtros se combinan: cada uno estrecha', () => {
  const f = { ...FILTROS_VACIOS, pendiente: true, medio: 'foto' as const, texto: 'pardo', desde: '2026-10-01' };
  assert.deepEqual(ids(filtrar(TODAS, f)), ['seta']);
  assert.equal(contarFiltros(f), 4);
  assert.deepEqual(ids(filtrar(TODAS, { ...f, grupo: 'Planta' })), []);
});

test('una nota de paisaje se busca por texto, fecha y lugar, y no entra en los filtros de observación', () => {
  const base = { salidaId: 's', cuando: '2026-10-14', lugar: 'Hayedo', grupos: [], fotos: 0, audios: 0, determinada: true, conPosicion: true };
  const nota: Ficha = { ...base, id: 'nota:1', texto: 'Niebla en el fondo del valle', nota: true };
  const seta: Ficha = { ...base, id: 'o1', texto: 'Seta parda', determinada: false, conPosicion: false };
  const ids = (f: Partial<Filtros>) => filtrar([nota, seta], { ...FILTROS_VACIOS, ...f }).map((x) => x.id);
  assert.deepEqual(ids({ texto: 'niebla' }), ['nota:1']);
  assert.deepEqual(ids({ lugar: 'Hayedo', desde: '2026-10-14', hasta: '2026-10-14' }), ['nota:1', 'o1']);
  assert.deepEqual(ids({ pendiente: true }), ['o1']);
  assert.deepEqual(ids({ medio: 'sin' }), ['o1']);
  assert.deepEqual(ids({ sinPosicion: true }), ['o1']);
});
