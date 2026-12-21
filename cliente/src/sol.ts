// El modo de sol: negro sobre blanco y divisores oscuros, para leer con el sol de cara.
//
// Es una PROPUESTA reversible (ESPECIFICACION.md, decisión 2 abierta: a mano, con el sensor de
// luz o con `prefers-contrast`). Aquí va lo más prudente de las tres: un interruptor a mano, que
// se quita igual que se pone y no decide nada por nadie. Es del aparato, no del cuaderno: no
// escribe sucesos ni se sincroniza. Quitar este fichero, su botón y el bloque `.sol` de
// estilo.css lo deshace entero.

const CLAVE = 'cdc:sol';

export function solPuesto(): boolean {
  try {
    return localStorage.getItem(CLAVE) === '1';
  } catch {
    return false;
  }
}

export function aplicarSol(puesto = solPuesto()): void {
  document.documentElement.classList.toggle('sol', puesto);
}

export function ponerSol(puesto: boolean): void {
  try {
    if (puesto) localStorage.setItem(CLAVE, '1');
    else localStorage.removeItem(CLAVE);
  } catch {
    // Sin almacenamiento, vale para esta visita.
  }
  aplicarSol(puesto);
}
