// La mudanza de dirección, del lado del navegador (docs/mudanza.md).
//
// Tres reglas, las tres del encargo:
//   - **No se redirige a nadie.** La dirección antigua enseña un aviso con un enlace; quien lo
//     pulsa decide. Una redirección automática dejaría el cuaderno en un almacén al que la
//     dirección nueva no puede llegar.
//   - **Primero la copia.** El enlace a la dirección nueva no se ofrece como paso hasta que este
//     aparato ha sacado una copia con el aviso delante.
//   - **La dirección antigua no se apaga ni se vacía.** Es la vía de rescate: aquí no se borra
//     nada por haberse mudado, ni siquiera al decir «ya lo tengo allí».

import { leerCopia } from '../../nucleo/registro-ts/copia.ts';

import { almacen } from './campo.ts';
import { leer, sha256 } from './medios.ts';
import { comprobarCopia } from './mudanza-logica.ts';
import type { Comprobacion } from './mudanza-logica.ts';

const CLAVE = 'cdc.mudanza';

/** La dirección nueva, si esta construcción es la de la dirección antigua y se ha fijado
 * `VITE_ORIGEN_NUEVO`; `null` si no hay mudanza o ya estamos en la nueva. */
export function destino(): string | null {
  const nuevo = (import.meta.env.VITE_ORIGEN_NUEVO as string | undefined)?.trim();
  if (!nuevo) return null;
  try {
    const url = new URL(nuevo);
    return url.origin === location.origin ? null : url.href;
  } catch {
    return null;
  }
}

export type Paso = 'aviso' | 'copiada' | 'hecha';

export function paso(): Paso {
  const v = localStorage.getItem(CLAVE);
  return v === 'copiada' || v === 'hecha' ? v : 'aviso';
}

export function marcar(p: Paso): void {
  localStorage.setItem(CLAVE, p);
}

/** Compara una copia con lo que hay en este aparato, fichero a fichero. */
export async function comprobar(fichero: Blob): Promise<Comprobacion> {
  const copia = await leerCopia(fichero);
  return comprobarCopia(copia, {
    sucesos: () => almacen.todos(),
    huellaDe: async (hash) => {
      const f = await leer(hash);
      return f ? sha256(await f.arrayBuffer()) : null;
    },
  });
}
