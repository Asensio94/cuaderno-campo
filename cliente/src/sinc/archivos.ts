// Lo que sube de un medio: el fichero sin metadatos y, para las fotos, una miniatura.
//
// La miniatura es lo que el otro aparato baja siempre —pesa decenas de KB— y lo que deja ver el
// cuaderno en el ordenador sin traerse cada foto entera; el original se baja al abrir la
// observación. Quien la hace entra de fuera: en el navegador es un lienzo, en las pruebas de
// Node no hay lienzo y se pasa una de mentira.

import type { ArchivoPreparado } from './motor.ts';
import { ErrorSaneado, sanear, sanearWav } from './metadatos.ts';

export type Miniaturista = (foto: Blob) => Promise<Uint8Array | null>;

export const LADO_MINI = 640;

export async function prepararArchivo(
  blob: Blob,
  tipo: string,
  _formato: string,
  miniaturista: Miniaturista,
): Promise<{ original: ArchivoPreparado | null; mini: ArchivoPreparado | null; motivo?: string }> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  try {
    if (tipo === 'Sound') {
      const limpio = sanearWav(bytes);
      return { original: { bytes: limpio.bytes, formato: 'audio/wav', saneado: true }, mini: null };
    }
    const limpio = sanear(bytes);
    const original: ArchivoPreparado = { bytes: limpio.bytes, formato: limpio.formato, saneado: true };
    // La miniatura sale de la foto ya saneada: un lienzo no copia metadatos, pero así no hay ni
    // que confiar en eso.
    const mini = await miniaturista(new Blob([new Uint8Array(limpio.bytes)], { type: limpio.formato }));
    return {
      original,
      mini: mini ? { bytes: mini, formato: 'image/jpeg', saneado: true } : null,
    };
  } catch (error) {
    if (error instanceof ErrorSaneado) return { original: null, mini: null, motivo: error.message };
    throw error;
  }
}

/** La miniatura en el navegador: lado largo a 640 px, JPEG al 80 %. Respeta la orientación. */
export const miniaturaEnLienzo: Miniaturista = async (foto) => {
  try {
    const imagen = await createImageBitmap(foto, { imageOrientation: 'from-image' });
    const escala = Math.min(1, LADO_MINI / Math.max(imagen.width, imagen.height));
    const ancho = Math.max(1, Math.round(imagen.width * escala));
    const alto = Math.max(1, Math.round(imagen.height * escala));
    const lienzo = new OffscreenCanvas(ancho, alto);
    const ctx = lienzo.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(imagen, 0, 0, ancho, alto);
    imagen.close();
    const salida = await lienzo.convertToBlob({ type: 'image/jpeg', quality: 0.8 });
    return new Uint8Array(await salida.arrayBuffer());
  } catch {
    // Sin miniatura se sube igual el original: el otro aparato lo bajará entero.
    return null;
  }
};
