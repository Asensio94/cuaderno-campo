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

/** Un mismo apunte (aparato y número) con más de una versión en la copia. No es pérdida si una
 * entró: se dice igualmente, porque alguien ha tocado la copia o se juntaron dos distintas. */
export interface Divergencia {
  readonly dispositivo: string;
  readonly seq: number;
  readonly motivo: string;
}

export interface Rescate {
  readonly nuevos: number;
  readonly repetidos: number;
  readonly sustituidos: number;
  /** Originales que no acreditaron su procedencia: guardados aparte, sin tocar lo vigente. */
  readonly apartados: number;
  readonly descartes: readonly Descarte[];
  readonly divergencias: readonly Divergencia[];
}

type Anadir = (sucesos: readonly Suceso[], opciones: { verificar: boolean }) => Promise<Informe>;

const mensaje = (e: unknown) => (e instanceof Error ? e.message : String(e));
const huellaCompleta = (s: Suceso) => JSON.stringify(Object.entries(s).sort(([a], [b]) => a.localeCompare(b)));

export async function ingerirRescatando(sucesos: readonly Suceso[], anadir: Anadir): Promise<Rescate> {
  let primero: unknown;
  try {
    const i = await anadir(sucesos, { verificar: true });
    return { nuevos: i.nuevos, repetidos: i.repetidos, sustituidos: i.sustituidos ?? 0, apartados: i.apartados ?? 0, descartes: [], divergencias: [] };
  } catch (error) {
    primero = error;
  }

  // Por aparato y por número de apunte: el orden en que vengan en la copia no cuenta (dictamen de
  // Codex, hallazgo 4). De cada número se juntan todas sus versiones.
  const porAparato = new Map<string, Map<number, Suceso[]>>();
  for (const s of sucesos) {
    const delAparato = porAparato.get(s.dispositivo_id) ?? new Map<number, Suceso[]>();
    porAparato.set(s.dispositivo_id, delAparato);
    const variantes = delAparato.get(s.seq) ?? [];
    if (!variantes.some((v) => huellaCompleta(v) === huellaCompleta(s))) variantes.push(s);
    delAparato.set(s.seq, variantes);
  }
  let nuevos = 0;
  let repetidos = 0;
  let sustituidos = 0;
  let apartados = 0;
  const descartes: Descarte[] = [];
  const divergencias: Divergencia[] = [];
  const sumar = (i: Informe) => {
    nuevos += i.nuevos;
    repetidos += i.repetidos;
    sustituidos += i.sustituidos ?? 0;
    apartados += i.apartados ?? 0;
  };
  for (const [dispositivo, delAparato] of [...porAparato].sort(([a], [b]) => a.localeCompare(b))) {
    const numeros = [...delAparato.keys()].sort((a, b) => a - b);
    const total = [...delAparato.values()].reduce((n, v) => n + v.length, 0);
    // Lo que entra: por cada número, sus versiones sanas. `hastaUnica` marca hasta dónde todas
    // son inequívocas (una sola versión sana por número).
    const sanos: Suceso[] = [];
    let hastaUnica = -1;
    let unica = true;
    let corte: Descarte | null = null;
    for (const [k, seq] of numeros.entries()) {
      if (k > 0 && seq !== numeros[k - 1] + 1) {
        corte = { dispositivo, desdeSeq: seq, cuantos: numeros.length - k, motivo: `falta el apunte ${numeros[k - 1] + 1}` };
        break;
      }
      const buenas: Suceso[] = [];
      let fallo: string | null = null;
      for (const v of delAparato.get(seq)!) {
        try {
          await verificarHash(v);
          buenas.push(v);
        } catch (e) {
          fallo = mensaje(e);
        }
      }
      if (!buenas.length) {
        corte = { dispositivo, desdeSeq: seq, cuantos: numeros.length - k, motivo: fallo ?? 'apunte ilegible' };
        break;
      }
      if (fallo !== null) {
        divergencias.push({ dispositivo, seq, motivo: `una versión dañada junto a la buena (${fallo}); entró la buena` });
      }
      if (buenas.length > 1) {
        unica = false;
        divergencias.push({ dispositivo, seq, motivo: `${buenas.length} versiones distintas con huella válida` });
      }
      sanos.push(...buenas);
      if (unica) hastaUnica = sanos.length;
    }
    if (corte) descartes.push(corte);
    if (!sanos.length) continue;
    try {
      sumar(await anadir(sanos, { verificar: true }));
    } catch (e) {
      // Si las versiones distintas no las resuelve el almacén (no son una redacción y su
      // original), entra el tramo inequívoco y el resto se descarta diciendo por qué.
      const prefijo = hastaUnica > 0 ? sanos.slice(0, hastaUnica) : [];
      const resto = sanos.length - prefijo.length;
      if (prefijo.length && prefijo.length < sanos.length) {
        try {
          sumar(await anadir(prefijo, { verificar: true }));
          descartes.push({ dispositivo, desdeSeq: sanos[prefijo.length].seq, cuantos: resto, motivo: `versiones distintas del mismo apunte: ${mensaje(e)}` });
          continue;
        } catch {
          // cae abajo
        }
      }
      descartes.push({ dispositivo, desdeSeq: sanos[0].seq, cuantos: total, motivo: mensaje(e) });
    }
  }
  // Si no ha entrado nada de nada, el fallo original es la mejor explicación.
  if (nuevos + repetidos + sustituidos + apartados === 0) throw primero;
  return { nuevos, repetidos, sustituidos, apartados, descartes, divergencias };
}

export function describirDivergencias(divergencias: readonly Divergencia[]): string {
  if (!divergencias.length) return '';
  const donde = divergencias.map((d) => `${d.dispositivo} n.º ${d.seq}`).join('; ');
  return ` La copia traía ${divergencias.length === 1 ? 'un apunte' : `${divergencias.length} apuntes`} en más de una versión (${donde}): se ha restaurado la buena cuando la había, pero conviene saber de dónde salió esa copia.`;
}

export function describirDescartes(descartes: readonly Descarte[]): string {
  if (!descartes.length) return '';
  const total = descartes.reduce((n, d) => n + d.cuantos, 0);
  const donde = descartes.map((d) => `${d.dispositivo} desde el apunte ${d.desdeSeq}`).join('; ');
  return ` ${total === 1 ? 'Un apunte dañado o fuera de orden no se ha restaurado' : `${total} apuntes dañados o fuera de orden no se han restaurado`} (${donde}). Lo demás, sí: si tienes otra copia, restáurala también.`;
}
