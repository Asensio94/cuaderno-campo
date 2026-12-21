// Reloj lógico híbrido. Gemelo de nucleo/registro/hlc.py (ADR-0001 §4.2).
//
// Formato: `{fisicoMs:013d}-{contador:05d}-{dispositivoId}`. Anchuras fijas para que el orden
// lexicográfico de la cadena sea el orden (físico, contador, dispositivo). Con identificadores
// de dispositivo restringidos a [A-Za-z0-9_-], la comparación por unidades UTF-16 de JavaScript
// y la comparación por puntos de código de Python coinciden, así que las dos implementaciones
// ordenan igual.

export const ANCHO_FISICO = 13;
export const ANCHO_CONTADOR = 5;
export const MAX_CONTADOR = 10 ** ANCHO_CONTADOR - 1;
export const MAX_FISICO = 10 ** ANCHO_FISICO - 1;
/** Un día. Una marca ajena más adelantada que esto respecto al reloj de la máquina no se adopta:
 * es un reloj estropeado (o mala fe), y adoptarla dejaría a este aparato escribiendo en ese
 * futuro, sin milisegundos que avanzar (segunda revisión de Fable, N1). */
export const MARGEN_ADELANTO_MS = 24 * 60 * 60 * 1000;

const PATRON = /^(\d{13})-(\d{5})-([A-Za-z0-9_-]{1,64})$/;
const DISPOSITIVO = /^[A-Za-z0-9_-]{1,64}$/;

export class ErrorHlc extends Error {}

export interface Marca {
  readonly fisicoMs: number;
  readonly contador: number;
  readonly dispositivoId: string;
}

export function formatear(m: Marca): string {
  return (
    String(m.fisicoMs).padStart(ANCHO_FISICO, '0') +
    '-' +
    String(m.contador).padStart(ANCHO_CONTADOR, '0') +
    '-' +
    m.dispositivoId
  );
}

export function analizar(texto: string): Marca {
  const c = PATRON.exec(texto);
  if (!c) throw new ErrorHlc(`marca HLC mal formada: ${JSON.stringify(texto)}`);
  return { fisicoMs: Number(c[1]), contador: Number(c[2]), dispositivoId: c[3] };
}

export function comparar(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export class Reloj {
  readonly dispositivoId: string;
  private fisicoMs: number;
  private contador: number;

  constructor(dispositivoId: string, fisicoMs = 0, contador = 0) {
    if (!DISPOSITIVO.test(dispositivoId)) {
      throw new ErrorHlc(`identificador de dispositivo inválido: ${JSON.stringify(dispositivoId)}`);
    }
    this.dispositivoId = dispositivoId;
    this.fisicoMs = fisicoMs;
    this.contador = contador;
  }

  /** Lo que hay que persistir entre arranques, o un reinicio con el reloj atrasado repetiría
   * marcas ya usadas. */
  get estado(): { fisicoMs: number; contador: number } {
    return { fisicoMs: this.fisicoMs, contador: this.contador };
  }

  emitir(ahoraMs: number): Marca {
    const anterior = this.fisicoMs;
    this.fisicoMs = Math.max(anterior, ahoraMs);
    this.contador = this.fisicoMs === anterior ? this.contador + 1 : 0;
    return this.marca();
  }

  /** ¿Está esa marca más adelantada de lo que se adopta? Quien recibe lo usa para avisar. */
  static adelantada(ajena: Marca | string, ahoraMs: number): boolean {
    const otra = typeof ajena === 'string' ? analizar(ajena) : ajena;
    return otra.fisicoMs > ahoraMs + MARGEN_ADELANTO_MS;
  }

  recibir(ajena: Marca | string, ahoraMs: number): Marca {
    const otra = typeof ajena === 'string' ? analizar(ajena) : ajena;
    // Más allá del margen no se adopta: se sigue con el reloj propio. Lo que se escriba aquí
    // quedará antes que ese apunte, que es lo que pasaba con cualquier reloj adelantado antes de
    // recibir marcas; a cambio, un solo apunte no deja el cuaderno sin poder escribirse.
    if (Reloj.adelantada(otra, ahoraMs)) return this.emitir(ahoraMs);
    const anterior = this.fisicoMs;
    this.fisicoMs = Math.max(anterior, otra.fisicoMs, ahoraMs);
    if (this.fisicoMs === anterior && anterior === otra.fisicoMs) {
      this.contador = Math.max(this.contador, otra.contador) + 1;
    } else if (this.fisicoMs === anterior) {
      this.contador += 1;
    } else if (this.fisicoMs === otra.fisicoMs) {
      this.contador = otra.contador + 1;
    } else {
      this.contador = 0;
    }
    return this.marca();
  }

  private marca(): Marca {
    if (this.contador > MAX_CONTADOR) {
      // El contador se acaba (un reloj parado en un milisegundo futuro, o 100 000 apuntes en el
      // mismo): se pasa al milisegundo siguiente. El orden se conserva, porque la marca nueva
      // es mayor que cualquiera de ese milisegundo, y el reloj nunca queda en un estado del
      // que no pueda emitir (N1).
      this.fisicoMs += 1;
      this.contador = 0;
    }
    if (this.fisicoMs > MAX_FISICO) {
      throw new ErrorHlc('milisegundos fuera del ancho de 13 dígitos');
    }
    return { fisicoMs: this.fisicoMs, contador: this.contador, dispositivoId: this.dispositivoId };
  }
}
