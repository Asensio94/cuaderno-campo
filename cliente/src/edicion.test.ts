import assert from 'node:assert/strict';
import { test } from 'node:test';

import { licenciaComercial } from './edicion.ts';

test('licencias de modelos: lo no comercial y lo desconocido quedan fuera de la edición comercial', () => {
  for (const l of ['Apache-2.0', 'apache 2.0', 'CC BY 4.0', 'MIT']) assert.equal(licenciaComercial(l), true, l);
  for (const l of ['CC BY-NC-SA 4.0', 'CC BY-NC 4.0', 'cc-by-nc-4.0', 'Non-Commercial research', '', undefined, 'propietaria', 'CC BY-SA 4.0']) {
    assert.equal(licenciaComercial(l), false, String(l));
  }
});
