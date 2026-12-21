// Comprobar que lo que hay en un aparato es lo que traía una copia: la parte pura de la mudanza
// de dirección (docs/mudanza.md).
//
// El almacén del navegador va ligado a la dirección: el cuaderno de `asensio94.github.io` no es
// el de ningún otro sitio. Mudarse es sacar una copia en la dirección antigua y restaurarla en la
// nueva, y la restauración ya es idempotente y no borra nada. Lo que faltaba es poder **decir
// con datos** que llegó todo, antes de que nadie dé por perdida la dirección antigua: recuentos
// de apuntes, notas, fotos y audios, y la huella de cada fichero.
//
// Sin navegador: recibe la copia leída y dos funciones para preguntar al aparato.

import type { CopiaLeida } from '../../nucleo/registro-ts/copia.ts';
import type { Suceso } from '../../nucleo/registro-ts/suceso.ts';
import { esRedaccionDe } from './sinc/redaccion.ts';

export interface Comprobacion {
  readonly sucesos: { readonly enCopia: number; readonly presentes: number; readonly faltan: number; readonly distintos: number };
  readonly notas: { readonly enCopia: number; readonly presentes: number };
  readonly observaciones: { readonly enCopia: number; readonly presentes: number };
  readonly fotos: { readonly enCopia: number; readonly presentes: number; readonly corruptas: number };
  readonly audios: { readonly enCopia: number; readonly presentes: number; readonly corruptos: number };
  /** Medios que el registro nombra y la copia no traía: ya faltaban al exportar. */
  readonly sinFicheroEnCopia: number;
  /** Todo lo que la copia traía está aquí, idéntico. */
  readonly completa: boolean;
}

export interface Aparato {
  /** Los sucesos del aparato por identificador. */
  sucesos(): Promise<readonly Suceso[]>;
  /** La huella SHA-256 del fichero guardado bajo ese hash, o `null` si no está. */
  huellaDe(hash: string): Promise<string | null>;
}

const contar = (sucesos: readonly Suceso[], tipo: string) => sucesos.filter((s) => s.tipo === tipo).length;

export async function comprobarCopia(copia: CopiaLeida, aparato: Aparato): Promise<Comprobacion> {
  const aqui = new Map((await aparato.sucesos()).map((s) => [s.suceso_id, s]));
  let presentes = 0;
  let distintos = 0;
  const llegados: Suceso[] = [];
  for (const s of copia.sucesos) {
    const mio = aqui.get(s.suceso_id);
    if (!mio) continue;
    // El mismo identificador con otra carga no es «presente»: es otra cosa con su nombre. Salvo
    // que la copia traiga la versión redactada de lo que aquí está entero (una copia sacada de
    // un aparato que bajó el cuaderno de la nube): está, y más completo.
    const igual = mio.carga_sha256 === s.carga_sha256 && mio.seq === s.seq && mio.dispositivo_id === s.dispositivo_id;
    if (!igual && !esRedaccionDe(s, mio)) {
      distintos += 1;
      continue;
    }
    presentes += 1;
    llegados.push(s);
  }

  const tipoDeMedio = new Map<string, string>();
  for (const s of copia.sucesos) {
    if (s.tipo !== 'medio.adjuntado') continue;
    const carga = JSON.parse(s.carga) as Record<string, unknown>;
    if (typeof carga['cdc:hashSha256'] === 'string') tipoDeMedio.set(carga['cdc:hashSha256'], String(carga['dc:type']));
  }
  const cuenta = { StillImage: { enCopia: 0, presentes: 0, corruptos: 0 }, Sound: { enCopia: 0, presentes: 0, corruptos: 0 } };
  let sinFichero = 0;
  for (const [hash, tipo] of tipoDeMedio) {
    const clase = tipo === 'Sound' ? cuenta.Sound : cuenta.StillImage;
    if (!copia.medios.has(hash)) {
      sinFichero += 1;
      continue;
    }
    clase.enCopia += 1;
    const huella = await aparato.huellaDe(hash);
    if (huella === null) continue;
    if (huella === hash) clase.presentes += 1;
    else clase.corruptos += 1;
  }

  const sucesos = { enCopia: copia.sucesos.length, presentes, faltan: copia.sucesos.length - presentes - distintos, distintos };
  const fotos = { enCopia: cuenta.StillImage.enCopia, presentes: cuenta.StillImage.presentes, corruptas: cuenta.StillImage.corruptos };
  const audios = cuenta.Sound;
  return {
    sucesos,
    notas: { enCopia: contar(copia.sucesos, 'nota.escrita'), presentes: contar(llegados, 'nota.escrita') },
    observaciones: { enCopia: contar(copia.sucesos, 'ocurrencia.registrada'), presentes: contar(llegados, 'ocurrencia.registrada') },
    fotos,
    audios,
    sinFicheroEnCopia: sinFichero,
    completa:
      sucesos.faltan === 0 && sucesos.distintos === 0 &&
      fotos.presentes === fotos.enCopia && audios.presentes === audios.enCopia,
  };
}

export function describir(c: Comprobacion): string {
  const linea = (que: string, x: { enCopia: number; presentes: number }) => `${que}: ${x.presentes} de ${x.enCopia}`;
  return [
    linea('Apuntes del registro', c.sucesos),
    linea('Observaciones', c.observaciones),
    linea('Notas', c.notas),
    linea('Fotos (huella comprobada)', c.fotos),
    linea('Audios (huella comprobada)', c.audios),
    c.sucesos.distintos > 0 ? `${c.sucesos.distintos} apuntes están aquí con otro contenido` : '',
    c.fotos.corruptas + c.audios.corruptos > 0 ? `${c.fotos.corruptas + c.audios.corruptos} ficheros no cuadran con su huella` : '',
    c.sinFicheroEnCopia > 0 ? `${c.sinFicheroEnCopia} ficheros ya faltaban en la copia` : '',
  ].filter(Boolean).join(' · ');
}
