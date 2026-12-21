// El borrador de la observación que se está apuntando.
//
// En el monte la hoja se interrumpe: entra una llamada, se apaga la pantalla, Android mata la
// pestaña para dar memoria a la cámara. Lo que había —las fotos, el audio, la nota— no puede
// depender de que la página siga viva, así que se guarda en el aparato cada vez que cambia y se
// ofrece al volver. No es el registro: un borrador no es un suceso, no se sincroniza y se borra
// al guardar la observación o al descartarlo.
//
// Lleva desde el principio el identificador que tendrá la observación. Es lo que hace que
// guardar dos veces —un doble toque, un reintento tras un corte— sea guardar una (campo.ts).
//
// Vive en IndexedDB y no en OPFS porque el almacén de OPFS es de un solo trabajador y de una sola
// pestaña (almacen/), y un borrador tiene que poder leerse antes de que el almacén abra.

import type { PropiedadesDinamicas } from '../../nucleo/generado/caracteres.ts';
import type { Sensibilidad } from './campo.ts';
import type { Taxon } from './taxones.ts';
import type { Posicion } from './gps.ts';
import { clave } from './perfil.ts';

export interface SonidoBorrador {
  readonly blob: Blob;
  readonly empezadaEn: string;
  readonly segundos: number;
  readonly ajustes: Record<string, unknown>;
}

export interface Borrador {
  /** El identificador que tendrá la observación. */
  readonly id: string;
  /** Cuándo se abrió la hoja: es `cdc:capturadoEn`, no la hora de pulsar «Guardar». */
  readonly capturadoEn: string;
  readonly comentario: string;
  readonly fotos: readonly Blob[];
  readonly sonido: SonidoBorrador | null;
  readonly eleccion: { readonly nombre: string; readonly taxon?: Taxon } | null;
  readonly cuantos: number | null;
  readonly caracteres: PropiedadesDinamicas;
  readonly sensibilidad: Sensibilidad;
  /** Guardar o no la posición con la observación. El lugar es opcional. */
  readonly conPosicion: boolean;
  /** El último arreglo que hubo mientras se apuntaba: si al guardar ya no hay, vale este. */
  readonly posicion: Posicion | null;
}

export function nuevoBorrador(id: string, ahora = new Date()): Borrador {
  return {
    id,
    capturadoEn: ahora.toISOString(),
    comentario: '',
    fotos: [],
    sonido: null,
    eleccion: null,
    cuantos: null,
    caracteres: {},
    sensibilidad: 'publico',
    conPosicion: true,
    posicion: null,
  };
}

/** Cuántas cosas lleva apuntadas: es lo que dice la banda de «guardado en este aparato». */
export function elementos(b: Borrador): number {
  return (
    b.fotos.length +
    (b.sonido ? 1 : 0) +
    (b.comentario.trim() ? 1 : 0) +
    (b.eleccion ? 1 : 0) +
    (b.cuantos !== null ? 1 : 0) +
    (Object.keys(b.caracteres).length > 0 ? 1 : 0)
  );
}

/** Un borrador sin nada no se guarda ni se ofrece: abrir la hoja y cerrarla no deja rastro. */
export function estaVacio(b: Borrador): boolean {
  return elementos(b) === 0;
}

/** La posición que se guardará: la de ahora si la hay y es mejor o igual de reciente, y si no la
 * última que hubo mientras la hoja estaba abierta. `null` si se eligió no guardarla o nunca la
 * hubo. Nunca una inventada. */
export function posicionParaGuardar(b: Borrador, ahora: Posicion | null): Posicion | null {
  if (!b.conPosicion) return null;
  return ahora ?? b.posicion;
}

export function describirElementos(b: Borrador): string {
  const partes: string[] = [];
  if (b.fotos.length > 0) partes.push(b.fotos.length === 1 ? '1 foto' : `${b.fotos.length} fotos`);
  if (b.sonido) partes.push('1 audio');
  if (b.comentario.trim()) partes.push('nota');
  if (b.eleccion) partes.push('hipótesis');
  return partes.join(' · ');
}

// --- En el aparato ------------------------------------------------------------------------

const BASE = 'cdc-borradores';
const TABLA = 'borrador';
const CLAVE = () => clave('observacion');

function abrir(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const pet = indexedDB.open(BASE, 1);
    pet.onupgradeneeded = () => pet.result.createObjectStore(TABLA);
    pet.onsuccess = () => res(pet.result);
    pet.onerror = () => rej(pet.error ?? new Error('no se pudo abrir el borrador'));
  });
}

async function operar<T>(modo: IDBTransactionMode, f: (t: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const bd = await abrir();
  try {
    return await new Promise<T>((res, rej) => {
      const tx = bd.transaction(TABLA, modo);
      const pet = f(tx.objectStore(TABLA));
      let valor: T;
      pet.onsuccess = () => {
        valor = pet.result;
      };
      // Se espera al fin de la transacción: `onsuccess` de la petición no garantiza que esté en
      // disco, y lo que se promete es que el borrador sobrevive a que maten la página.
      tx.oncomplete = () => res(valor);
      tx.onerror = () => rej(tx.error ?? new Error('fallo al escribir el borrador'));
      tx.onabort = () => rej(tx.error ?? new Error('el aparato no dejó guardar el borrador'));
    });
  } finally {
    bd.close();
  }
}

export async function leerBorrador(): Promise<Borrador | null> {
  try {
    const b = await operar<Borrador | undefined>('readonly', (t) => t.get(CLAVE()));
    return b && !estaVacio(b) ? b : null;
  } catch {
    return null;
  }
}

/** Lanza si el aparato no deja guardar (sin sitio): quien llama lo dice en la hoja, porque un
 * borrador que no se está guardando es justo lo que hay que saber antes de guardar la pantalla. */
export async function guardarBorrador(b: Borrador): Promise<void> {
  if (estaVacio(b)) {
    await borrarBorrador();
    return;
  }
  await operar('readwrite', (t) => t.put(b, CLAVE()));
}

export async function borrarBorrador(): Promise<void> {
  try {
    await operar('readwrite', (t) => t.delete(CLAVE()));
  } catch {
    // Sin borrador que borrar, o sin IndexedDB: no hay nada que hacer.
  }
}
