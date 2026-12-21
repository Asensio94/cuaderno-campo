// Pruebas unitarias de aislamiento de perfiles locales (cliente/src/perfil.ts).
import assert from 'node:assert/strict';
import { beforeEach, describe, test } from 'node:test';

import {
  PERFIL_PRINCIPAL,
  clave,
  directorio,
  nombreAlmacen,
  olvidarPerfil,
  perfilActivo,
  perfilPara,
  perfiles,
} from './perfil.ts';

function mockLocalStorage() {
  const map = new Map<string, string>();
  const storage = {
    get length() { return map.size; },
    key(i: number) { return [...map.keys()][i] ?? null; },
    getItem(k: string) { return map.get(k) ?? null; },
    setItem(k: string, v: string) { map.set(k, String(v)); },
    removeItem(k: string) { map.delete(k); },
    clear() { map.clear(); },
  };
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: new Proxy(storage, {
      ownKeys: () => [...map.keys()],
      getOwnPropertyDescriptor: (_, k) =>
        typeof k === 'string' && map.has(k) ? { enumerable: true, configurable: true, value: map.get(k) } : undefined,
    }),
  });
  return map;
}

describe('Gemini · Aislamiento de perfiles locales (perfil.ts)', () => {
  let ls: Map<string, string>;

  beforeEach(() => {
    ls = mockLocalStorage();
  });

  test('el perfil principal conserva sus claves y rutas sin sufijo y nunca se mezcla con perfiles de la nube', () => {
    assert.equal(perfilActivo(), PERFIL_PRINCIPAL);
    assert.equal(clave('cdc.cuaderno'), 'cdc.cuaderno');
    assert.equal(directorio('medios'), 'medios');
    assert.equal(nombreAlmacen(), 'campo');

    const idNube = perfilPara('11111111-2222-4333-8444-555555555555', 'Compartido');
    assert.notEqual(idNube, PERFIL_PRINCIPAL);
    assert.equal(clave('cdc.cuaderno', idNube), `cdc.cuaderno@${idNube}`);
    assert.equal(directorio('medios', idNube), `medios@${idNube}`);
    assert.equal(nombreAlmacen(idNube), `campo-${idNube}`);
  });

  test('olvidarPerfil limpia las claves del perfil remoto sin tocar el perfil principal', () => {
    const idNube = perfilPara('aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee', 'Otro');
    ls.set('cdc.cuaderno', 'principal-id');
    ls.set(`cdc.cuaderno@${idNube}`, 'nube-id');
    ls.set('cdc.perfil', idNube);

    olvidarPerfil(idNube);
    assert.equal(ls.get('cdc.cuaderno'), 'principal-id');
    assert.equal(ls.get(`cdc.cuaderno@${idNube}`), undefined);
    assert.equal(perfilActivo(), PERFIL_PRINCIPAL);
    assert.equal(perfiles().length, 0);
  });

  test('perfilActivo ignora valores maliciosos con traversal o caracteres fuera de [a-z0-9-]', () => {
    for (const malo of ['../campo', 'c-123/../../x', 'MAYUS', 'a@b', '']) {
      ls.set('cdc.perfil', malo);
      assert.equal(perfilActivo(), PERFIL_PRINCIPAL, `valor invalido aceptado: ${malo}`);
    }
  });
});
