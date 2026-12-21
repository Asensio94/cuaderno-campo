// Qué hoja manda en el teclado cuando hay más de una abierta (dictamen de Codex, hallazgo 8).
//
// Escape y Tab solo los atiende la de arriba. «Arriba» es la última que se pintó, no la última
// cuyo efecto corrió: React corre los efectos de los hijos antes que los del padre, así que dos
// hojas anidadas montadas en la misma pasada se apilaban al revés (revisión de Fable, M8). Por
// eso cada hoja reserva su número al pintarse (`reservar`) y se apila con él.

let siguiente = 0;
const montadas = new Set<number>();

/** El número de esta hoja, en el orden en que se pintan. Llamar en el render (una vez). */
export function reservar(): number {
  siguiente += 1;
  return siguiente;
}

export interface Apilada {
  /** ¿Es esta la hoja de arriba? */
  readonly arriba: () => boolean;
  readonly quitar: () => void;
}

export function apilar(orden: number = reservar()): Apilada {
  montadas.add(orden);
  return {
    arriba: () => Math.max(...montadas) === orden,
    quitar: () => {
      montadas.delete(orden);
    },
  };
}
