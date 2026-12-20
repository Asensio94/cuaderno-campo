// Restaurar lo que se pueda de una copia dañada.
//
// La restauración normal es una sola transacción: o entra todo o no entra nada. Es lo correcto
// mientras la copia esté sana, y un desastre cuando no lo está: un apunte con un byte cambiado
// en el año tres de un cuaderno de treinta años dejaría fuera los otros veintinueve.
//
// El registro permite algo mejor sin aflojar ninguna regla. Cada aparato escribe una cadena con
// `seq` contiguo; un apunte dañado solo invalida lo que le sigue **en la cadena de su aparato**
// (sin él habría un hueco, y el almacén no admite huecos). Así que, si la copia entera no entra,
// se intenta por aparatos: de cada uno, lo que va desde su principio hasta el primer apunte que
// no cuadra con su huella o el primer hueco. Lo demás se descarta **y se dice**, con el aparato y
// el número de apunte, para que la persona sepa qué buscar en otra copia.
//
// Puro: recibe la función de añadir del almacén.

import { verificarHash } from '../../nucleo/registro-ts/suceso.ts';
import type { Suceso } from '../../nucleo/registro-ts/suceso.ts';
import type { Informe } from '../../nucleo/registro-ts/almacen.ts';

export interface Descarte {
  readonly dispositivo: string;
  /** El primer apunte que no entró; los siguientes de ese aparato tampoco. */
  readonly desdeSeq: number;
  readonly cuantos: number;
  readonly motivo: string;
}

export interface Rescate {
  readonly nuevos: number;
  readonly repetidos: number;
  readonly sustituidos: number;
  readonly descartes: readonly Descarte[];
}

type Anadir = (sucesos: readonly Suceso[], opciones: { verificar: boolean }) => Promise<Informe>;

const mensaje = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function ingerirRescatando(sucesos: readonly Suceso[], anadir: Anadir): Promise<Rescate> {
  let primero: unknown;
  try {
    const i = await anadir(sucesos, { verificar: true });
    return { nuevos: i.nuevos, repetidos: i.repetidos, sustituidos: i.sustituidos ?? 0, descartes: [] };
  } catch (error) {
    primero = error;
  }

  const porAparato = new Map<string, Suceso[]>();
  for (const s of sucesos) {
    const lista = porAparato.get(s.dispositivo_id);
    if (lista) lista.push(s);
    else porAparato.set(s.dispositivo_id, [s]);
  }
  let nuevos = 0;
  let repetidos = 0;
  let sustituidos = 0;
  const descartes: Descarte[] = [];
  for (const [dispositivo, lista] of [...porAparato].sort(([a], [b]) => a.localeCompare(b))) {
    lista.sort((a, b) => a.seq - b.seq);
    const sanos: Suceso[] = [];
    for (const [k, s] of lista.entries()) {
      const previo = sanos.at(-1);
      // El mismo apunte dos veces en la copia no es daño: lo resuelve el almacén.
      if (previo && s.seq === previo.seq && s.suceso_id === previo.suceso_id) continue;
      let motivo: string | null = null;
      if (previo && s.seq !== previo.seq + 1) motivo = `falta el apunte ${previo.seq + 1}`;
      else {
        try {
          await verificarHash(s);
        } catch (e) {
          motivo = mensaje(e);
        }
      }
      if (motivo !== null) {
        descartes.push({ dispositivo, desdeSeq: s.seq, cuantos: lista.length - k, motivo });
        break;
      }
      sanos.push(s);
    }
    if (!sanos.length) continue;
    try {
      const i = await anadir(sanos, { verificar: true });
      nuevos += i.nuevos;
      repetidos += i.repetidos;
      sustituidos += i.sustituidos ?? 0;
    } catch (e) {
      descartes.push({ dispositivo, desdeSeq: sanos[0].seq, cuantos: sanos.length, motivo: mensaje(e) });
    }
  }
  // Si no ha entrado nada de nada, el fallo original es la mejor explicación.
  if (nuevos + repetidos + sustituidos === 0) throw primero;
  return { nuevos, repetidos, sustituidos, descartes };
}

export function describirDescartes(descartes: readonly Descarte[]): string {
  if (!descartes.length) return '';
  const total = descartes.reduce((n, d) => n + d.cuantos, 0);
  const donde = descartes.map((d) => `${d.dispositivo} desde el apunte ${d.desdeSeq}`).join('; ');
  return ` ${total === 1 ? 'Un apunte dañado o fuera de orden no se ha restaurado' : `${total} apuntes dañados o fuera de orden no se han restaurado`} (${donde}). Lo demás, sí: si tienes otra copia, restáurala también.`;
}
