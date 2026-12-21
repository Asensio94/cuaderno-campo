import assert from 'node:assert/strict';
import { test } from 'node:test';

import { apilar, reservar } from './pila-hojas.ts';

test('hallazgo 8: con dos hojas, solo la de arriba atiende el teclado, y al cerrarla vuelve la de abajo', () => {
  const abajo = apilar();
  assert.equal(abajo.arriba(), true);
  const encima = apilar();
  assert.equal(encima.arriba(), true);
  assert.equal(abajo.arriba(), false, 'Escape no llega a la de abajo');
  encima.quitar();
  assert.equal(abajo.arriba(), true);
  // Cerrar en otro orden tampoco deja la pila rota.
  const a = apilar();
  const b = apilar();
  a.quitar();
  assert.equal(b.arriba(), true);
  b.quitar();
  assert.equal(abajo.arriba(), true);
  abajo.quitar();
});

test('revisión de Fable, M8: dos hojas pintadas en la misma pasada (padre y luego hija) aunque los efectos corran al revés', () => {
  const padre = reservar();
  const hija = reservar();
  // React: primero el efecto de la hija, después el del padre.
  const h = apilar(hija);
  const p = apilar(padre);
  assert.equal(h.arriba(), true, 'Escape lo atiende la de dentro');
  assert.equal(p.arriba(), false);
  h.quitar();
  assert.equal(p.arriba(), true);
  p.quitar();
});
