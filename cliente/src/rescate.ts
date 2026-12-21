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
import { ErrorConflicto } from '../../nucleo/registro-ts/almacen.ts';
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
    // Lo que entra: por cada número, sus versiones sanas.
    const grupos: { seq: number; buenas: Suceso[] }[] = [];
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
        divergencias.push({ dispositivo, seq, motivo: `${buenas.length} versiones distintas con huella válida` });
      }
      grupos.push({ seq, buenas });
    }
    if (corte) descartes.push(corte);
    if (!grupos.length) continue;
    // De una vez si se puede. Si el lote falla, por mitades: el tramo sano entra entero y solo
    // se llega al número suelto donde está el problema, para saber dónde y por qué (revisión de
    // Fable, I2). Número a número costaba el cuadrado del tamaño de la copia, porque cada
    // apunte atrasado reconstruye la proyección (segunda revisión, N5). Siempre la mitad
    // izquierda primero: la cadena de un aparato entra en orden. Devuelve `false` si hay que
    // dejar de meter apuntes de este aparato.
    const meter = async (desde: number, hasta: number): Promise<boolean> => {
      try {
        sumar(await anadir(grupos.slice(desde, hasta).flatMap((g) => g.buenas), { verificar: true }));
        return true;
      } catch (e) {
        if (hasta - desde > 1) {
          const medio = desde + Math.ceil((hasta - desde) / 2);
          return (await meter(desde, medio)) && (await meter(medio, hasta));
        }
        const g = grupos[desde];
        if (e instanceof ErrorConflicto && e.conGuardado) {
          // El número ya está ocupado aquí por otra versión: la cadena sigue intacta, así que
          // no corta; se conserva lo guardado y se dice.
          divergencias.push({ dispositivo, seq: g.seq, motivo: 'la copia trae otra versión de un apunte que ya estaba; se conserva la guardada' });
          return true;
        }
        const motivo = e instanceof ErrorConflicto ? `versiones distintas del mismo apunte: ${mensaje(e)}` : mensaje(e);
        descartes.push({ dispositivo, desdeSeq: g.seq, cuantos: grupos.length - desde, motivo });
        return false;
      }
    };
    await meter(0, grupos.length);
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
