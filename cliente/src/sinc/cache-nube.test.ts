// Hallazgo 6 del dictamen de Codex: una miniatura alterada en el aparato se enseñaba y no se
// volvía a bajar. Directorio de OPFS doble, en memoria.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';

import { crearCacheNube, huellaRecordada } from './cache-nube.ts';

function directorio() {
  const ficheros = new Map<string, { datos: Uint8Array; cuando: number }>();
  let reloj = 1_000;
  const dir = {
    async getFileHandle(nombre: string, o?: { create?: boolean }) {
      if (!ficheros.has(nombre) && !o?.create) throw new DOMException('no está', 'NotFoundError');
      return {
        async getFile() {
          const f = ficheros.get(nombre)!;
          return new File([f.datos], nombre, { lastModified: f.cuando });
        },
        async createWritable() {
          let buf = new Uint8Array();
          return {
            async write(c: ArrayBuffer | string) {
              buf = typeof c === 'string' ? new TextEncoder().encode(c) : new Uint8Array(c.slice(0));
            },
            async close() {
              ficheros.set(nombre, { datos: buf, cuando: (reloj += 1) });
            },
          };
        },
      };
    },
    async removeEntry(nombre: string) {
      if (!ficheros.delete(nombre)) throw new DOMException('no está', 'NotFoundError');
    },
  };
  return { dir: dir as unknown as FileSystemDirectoryHandle, ficheros, tocar: () => (reloj += 1) };
}

const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const H = 'a'.repeat(64);

test('lo bajado y comprobado se usa; alterado en el aparato, se tira para volver a bajarlo', async () => {
  const d = directorio();
  const cache = crearCacheNube(async () => d.dir);
  const mini = new Uint8Array([1, 2, 3, 4, 5]);
  await cache.guardarEnCache('mini', H, mini.buffer, sha(mini));
  assert.deepEqual(new Uint8Array(await (await cache.enCache('mini', H))!.arrayBuffer()), mini);

  // Mismo tamaño, otro contenido: lo que hace un fichero dañado o tocado a mano.
  d.ficheros.set(H, { datos: new Uint8Array([9, 9, 9, 9, 9]), cuando: d.tocar() });
  assert.equal(await cache.enCache('mini', H), null);
  assert.equal(d.ficheros.has(H), false, 'se tira, así la siguiente sincronización lo vuelve a bajar');
  assert.equal(d.ficheros.has(`${H}.sha256`), false);
});

test('una caché de antes, sin huella guardada, no se da por buena', async () => {
  const d = directorio();
  d.ficheros.set(H, { datos: new Uint8Array([1, 2, 3]), cuando: 1 });
  assert.equal(await crearCacheNube(async () => d.dir).enCache('original', H), null);
});

test('comprobar no relee el fichero mientras no cambie', async () => {
  let lecturas = 0;
  const datos = new Uint8Array([7, 7, 7]);
  const fichero = (cuando: number) => {
    const f = new File([datos], 'x', { lastModified: cuando });
    const leer = f.arrayBuffer.bind(f);
    f.arrayBuffer = async () => ((lecturas += 1), leer());
    return f;
  };
  assert.equal(await huellaRecordada('prueba/x', fichero(5)), sha(datos));
  assert.equal(await huellaRecordada('prueba/x', fichero(5)), sha(datos));
  assert.equal(lecturas, 1);
  await huellaRecordada('prueba/x', fichero(6));
  assert.equal(lecturas, 2, 'otra fecha: se vuelve a comprobar');
});
