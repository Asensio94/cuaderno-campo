// Qué hoja manda en el teclado cuando hay más de una abierta (dictamen de Codex, hallazgo 8).
//
// Cada hoja se apila al montarse y se quita al desmontarse. Escape y Tab solo los atiende la de
// arriba: una pulsación no cierra dos hojas ni pregunta por descartar la de debajo.

const pila: symbol[] = [];

export interface Apilada {
  /** ¿Es esta la hoja de arriba? */
  readonly arriba: () => boolean;
  readonly quitar: () => void;
}

export function apilar(): Apilada {
  const yo = Symbol('hoja');
  pila.push(yo);
  return {
    arriba: () => pila.at(-1) === yo,
    quitar: () => {
      const i = pila.lastIndexOf(yo);
      if (i >= 0) pila.splice(i, 1);
    },
  };
}
