// Quitar los metadatos de una foto antes de que salga del aparato, sin tocar la imagen.
//
// El fichero local conserva su EXIF (ADR §1.2). El que sube no lleva EXIF, XMP, IPTC ni
// comentarios: ahí viajan la posición de la cámara, el modelo del teléfono y a veces una
// miniatura con todo lo anterior dentro. No se recodifica —perdería calidad y tardaría—: se
// recorre la estructura del fichero y se copian solo los trozos que son imagen.
//
// Lo que no se sabe sanear **no sube** (HEIC, TIFF, lo que venga): devolver el fichero tal cual
// «por si acaso» es exactamente el fallo que esto existe para impedir. La misma regla que el
// conector de Pl@ntNet (README).

export class ErrorSaneado extends Error {}

export interface Saneado {
  readonly bytes: Uint8Array;
  readonly formato: 'image/jpeg' | 'image/png' | 'image/webp';
  /** Cuántos bloques de metadatos se quitaron. */
  readonly quitados: number;
}

const texto = (b: Uint8Array, desde: number, n: number) =>
  String.fromCharCode(...b.subarray(desde, desde + n));

function unir(trozos: Uint8Array[]): Uint8Array {
  const total = trozos.reduce((n, t) => n + t.length, 0);
  const salida = new Uint8Array(total);
  let i = 0;
  for (const t of trozos) {
    salida.set(t, i);
    i += t.length;
  }
  return salida;
}

/** La orientación (1–8) que dice el EXIF de un segmento APP1, o `null`. Es lo único del EXIF
 * que hace falta para ver la foto: sin ella, una foto vertical de un teléfono que guarda el giro
 * como etiqueta sale tumbada. No identifica a nadie ni dice dónde se hizo. */
function orientacionDe(b: Uint8Array, desde: number, fin: number): number | null {
  if (fin - desde < 22 || texto(b, desde, 6) !== 'Exif\0\0') return null;
  const t = desde + 6;
  const peque = b[t] === 0x49 && b[t + 1] === 0x49;
  if (!peque && !(b[t] === 0x4d && b[t + 1] === 0x4d)) return null;
  const u16 = (i: number) => (peque ? b[i] | (b[i + 1] << 8) : (b[i] << 8) | b[i + 1]);
  const u32 = (i: number) => (peque ? (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0 : ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0);
  if (u16(t + 2) !== 42) return null;
  const ifd = t + u32(t + 4);
  if (ifd + 2 > fin) return null;
  const entradas = u16(ifd);
  for (let k = 0; k < entradas; k += 1) {
    const e = ifd + 2 + k * 12;
    if (e + 12 > fin) return null;
    if (u16(e) === 0x0112 && u16(e + 2) === 3) {
      const valor = u16(e + 8);
      return valor >= 1 && valor <= 8 ? valor : null;
    }
  }
  return null;
}

/** Un APP1 de EXIF mínimo que solo dice la orientación: 34 bytes, sin nada más dentro. */
function exifDeOrientacion(valor: number): Uint8Array {
  return new Uint8Array([
    0xff, 0xe1, 0x00, 0x22,
    0x45, 0x78, 0x69, 0x66, 0x00, 0x00, // «Exif\0\0»
    0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08, // TIFF, orden de red, IFD en 8
    0x00, 0x01, // una entrada
    0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, 0x00, valor, 0x00, 0x00, // Orientation
    0x00, 0x00, 0x00, 0x00, // sin más IFD
  ]);
}

/** JPEG: se quedan los segmentos de imagen (tablas, cabeceras de trama, escaneos) y el APP0 de
 * JFIF; se van los APP1–APP15 (EXIF, XMP, IPTC, MPF…) y los comentarios, estén antes o entre
 * escaneos. El perfil de color (APP2 ICC) se conserva: no identifica a nadie y sin él los
 * colores cambian. Del EXIF solo sobrevive la orientación, reescrita en un segmento propio.
 *
 * **Se corta en el fin de imagen.** Lo que venga detrás no es esta foto: ahí van la segunda
 * imagen de un fichero MPF, con su propio EXIF, y el vídeo de una «foto con movimiento», con
 * su posición. Copiar «hasta el final» era dejar pasar justo eso. */
function sanearJpeg(b: Uint8Array): Saneado {
  const trozos: Uint8Array[] = [b.subarray(0, 2)];
  let i = 2;
  let quitados = 0;
  let conImagen = false;
  let conGiro = false;
  while (i + 1 < b.length) {
    if (b[i] !== 0xff) throw new ErrorSaneado('JPEG mal formado: se esperaba un marcador');
    const marcador = b[i + 1];
    if (marcador === 0xff) {
      i += 1; // relleno entre marcadores
      continue;
    }
    if (marcador === 0xd9) {
      if (!conImagen) throw new ErrorSaneado('JPEG mal formado: no hay datos de imagen');
      trozos.push(b.subarray(i, i + 2));
      if (i + 2 < b.length) quitados += 1; // lo que colgaba detrás del fin de imagen
      return { bytes: unir(trozos), formato: 'image/jpeg', quitados };
    }
    if (marcador === 0xd8 || (marcador >= 0xd0 && marcador <= 0xd7) || marcador === 0x01) {
      trozos.push(b.subarray(i, i + 2));
      i += 2;
      continue;
    }
    if (i + 4 > b.length) break;
    const largo = (b[i + 2] << 8) | b[i + 3];
    if (largo < 2 || i + 2 + largo > b.length) throw new ErrorSaneado('JPEG mal formado: segmento truncado');
    let fin = i + 2 + largo;
    if (marcador === 0xda) {
      // Un escaneo: su cabecera y, detrás, los datos comprimidos hasta el siguiente marcador de
      // verdad. Dentro de los datos un 0xFF va seguido de 0x00 (relleno) o de un reinicio.
      conImagen = true;
      while (fin + 1 < b.length) {
        if (b[fin] === 0xff && b[fin + 1] !== 0x00 && !(b[fin + 1] >= 0xd0 && b[fin + 1] <= 0xd7) && b[fin + 1] !== 0xff) break;
        fin += 1;
      }
      if (fin + 1 >= b.length) throw new ErrorSaneado('JPEG mal formado: falta el fin de imagen');
      trozos.push(b.subarray(i, fin));
      i = fin;
      continue;
    }
    if (marcador === 0xe0) {
      // APP0. De JFIF se salva la cabecera de 16 bytes (versión, unidades y densidad), sin la
      // miniatura que puede llevar detrás; la extensión JFXX (otra miniatura) y cualquier otro
      // APP0 se quitan (relevo-gemini/C, G-C-02).
      const esJfif = largo >= 7 && b[i + 4] === 0x4a && b[i + 5] === 0x46 && b[i + 6] === 0x49 && b[i + 7] === 0x46 && b[i + 8] === 0x00;
      if (esJfif && largo <= 16) {
        // Sin sitio para una miniatura: tal cual.
        trozos.push(b.subarray(i, fin));
      } else if (esJfif) {
        const cabecera = new Uint8Array(b.subarray(i, i + 18));
        cabecera[2] = 0x00;
        cabecera[3] = 0x10;
        cabecera[16] = 0;
        cabecera[17] = 0;
        trozos.push(cabecera);
        if (largo !== 16 || b[i + 16] !== 0 || b[i + 17] !== 0) quitados += 1;
      } else quitados += 1;
      i = fin;
      continue;
    }
    const esApp = marcador >= 0xe1 && marcador <= 0xef;
    const esIcc = marcador === 0xe2 && texto(b, i + 4, 11) === 'ICC_PROFILE';
    const esComentario = marcador === 0xfe;
    if ((esApp && !esIcc) || esComentario) {
      quitados += 1;
      // Del EXIF se salva una sola cosa, reescrita desde cero: hacia dónde va la foto.
      const giro = marcador === 0xe1 && !conImagen && !conGiro ? orientacionDe(b, i + 4, fin) : null;
      if (giro !== null && giro !== 1) {
        trozos.push(exifDeOrientacion(giro));
        conGiro = true;
      }
    } else trozos.push(b.subarray(i, fin));
    i = fin;
  }
  throw new ErrorSaneado('JPEG mal formado: falta el fin de imagen');
}

const PNG_FIRMA = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
/** Los trozos de PNG que son imagen o color. Lista cerrada: lo que no esté aquí —texto, fechas,
 * EXIF y cualquier trozo privado que no se conozca— no pasa. */
const PNG_DENTRO = new Set([
  'IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'gAMA', 'cHRM', 'sRGB', 'iCCP', 'cICP', 'sBIT', 'bKGD', 'pHYs', 'hIST',
  'acTL', 'fcTL', 'fdAT',
]);

function sanearPng(b: Uint8Array): Saneado {
  const trozos: Uint8Array[] = [b.subarray(0, 8)];
  let i = 8;
  let quitados = 0;
  while (i + 12 <= b.length) {
    const largo = ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
    const tipo = texto(b, i + 4, 4);
    const fin = i + 12 + largo;
    if (fin > b.length) throw new ErrorSaneado('PNG mal formado: trozo truncado');
    if (PNG_DENTRO.has(tipo)) trozos.push(b.subarray(i, fin));
    else quitados += 1;
    i = fin;
    if (tipo === 'IEND') return { bytes: unir(trozos), formato: 'image/png', quitados };
  }
  throw new ErrorSaneado('PNG mal formado: falta el final');
}

/** Los trozos de WebP que son imagen, transparencia, animación o color. Lista cerrada. */
const WEBP_DENTRO = new Set(['VP8 ', 'VP8L', 'VP8X', 'ALPH', 'ANIM', 'ANMF', 'ICCP']);

/** WebP (contenedor RIFF): se queda lo de la lista y se apagan los bits de EXIF y XMP en VP8X. */
function sanearWebp(b: Uint8Array): Saneado {
  const trozos: Uint8Array[] = [];
  let i = 12;
  let quitados = 0;
  while (i + 8 <= b.length) {
    const tipo = texto(b, i, 4);
    const largo = (b[i + 4] | (b[i + 5] << 8) | (b[i + 6] << 16) | (b[i + 7] << 24)) >>> 0;
    const fin = Math.min(b.length, i + 8 + largo + (largo % 2));
    if (i + 8 + largo > b.length) throw new ErrorSaneado('WebP mal formado: trozo truncado');
    if (!WEBP_DENTRO.has(tipo)) quitados += 1;
    else if (tipo === 'VP8X') {
      const copia = b.slice(i, fin);
      copia[8] &= ~0x0c; // bits de EXIF (0x08) y XMP (0x04)
      trozos.push(copia);
    } else trozos.push(b.subarray(i, fin));
    i = fin;
  }
  const cuerpo = unir(trozos);
  const salida = new Uint8Array(12 + cuerpo.length);
  salida.set(b.subarray(0, 12), 0);
  const total = 4 + cuerpo.length;
  salida[4] = total & 0xff;
  salida[5] = (total >> 8) & 0xff;
  salida[6] = (total >> 16) & 0xff;
  salida[7] = (total >>> 24) & 0xff;
  salida.set(cuerpo, 12);
  return { bytes: salida, formato: 'image/webp', quitados };
}

/** La foto sin metadatos. Lanza `ErrorSaneado` si el formato no se sabe sanear: quien llama no
 * sube ese fichero y lo dice. El formato se decide por los bytes, no por el tipo declarado. */
export function sanear(bytes: Uint8Array): Saneado {
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8) return sanearJpeg(bytes);
  if (bytes.length > 8 && PNG_FIRMA.every((v, i) => bytes[i] === v)) return sanearPng(bytes);
  if (bytes.length > 12 && texto(bytes, 0, 4) === 'RIFF' && texto(bytes, 8, 4) === 'WEBP') {
    return sanearWebp(bytes);
  }
  throw new ErrorSaneado('formato de imagen que no se sabe sanear; no se sube');
}

/** ¿Es un WAV? El audio que graba la aplicación (audio.ts) no lleva posición ni dispositivo,
 * pero uno importado podría llevar trozos de texto: solo se dejan pasar `fmt ` y `data`. */
export function sanearWav(b: Uint8Array): { bytes: Uint8Array; quitados: number } {
  if (b.length < 12 || texto(b, 0, 4) !== 'RIFF' || texto(b, 8, 4) !== 'WAVE') {
    throw new ErrorSaneado('audio que no es WAV; no se sube');
  }
  const trozos: Uint8Array[] = [];
  let i = 12;
  let quitados = 0;
  while (i + 8 <= b.length) {
    const tipo = texto(b, i, 4);
    const largo = (b[i + 4] | (b[i + 5] << 8) | (b[i + 6] << 16) | (b[i + 7] << 24)) >>> 0;
    // Una grabación cortada puede declarar más datos de los que hay: se toma lo que hay.
    const fin = Math.min(b.length, i + 8 + largo + (largo % 2));
    if (tipo === 'fmt ' || tipo === 'data') trozos.push(b.subarray(i, fin));
    else quitados += 1;
    i = fin;
  }
  if (quitados === 0) return { bytes: b, quitados: 0 };
  const cuerpo = unir(trozos);
  const salida = new Uint8Array(12 + cuerpo.length);
  salida.set(b.subarray(0, 12), 0);
  const total = 4 + cuerpo.length;
  salida[4] = total & 0xff;
  salida[5] = (total >> 8) & 0xff;
  salida[6] = (total >> 16) & 0xff;
  salida[7] = (total >>> 24) & 0xff;
  salida.set(cuerpo, 12);
  return { bytes: salida, quitados };
}
