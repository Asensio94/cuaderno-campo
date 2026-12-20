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

/** JPEG: se quedan los segmentos de imagen (tablas, cabeceras de trama, datos) y el APP0 de
 * JFIF; se van los APP1–APP15 (EXIF, XMP, ICC, IPTC, MPF…) y los comentarios. El perfil de color
 * (APP2 ICC) se conserva: no identifica a nadie y sin él los colores cambian. */
function sanearJpeg(b: Uint8Array): Saneado {
  const trozos: Uint8Array[] = [b.subarray(0, 2)];
  let i = 2;
  let quitados = 0;
  while (i < b.length) {
    if (b[i] !== 0xff) throw new ErrorSaneado('JPEG mal formado: se esperaba un marcador');
    const marcador = b[i + 1];
    if (marcador === 0xda) {
      // Inicio del escaneo: desde aquí hasta el final son datos de imagen.
      trozos.push(b.subarray(i));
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
    const fin = i + 2 + largo;
    const esApp = marcador >= 0xe1 && marcador <= 0xef;
    const esIcc = marcador === 0xe2 && texto(b, i + 4, 11) === 'ICC_PROFILE';
    const esComentario = marcador === 0xfe;
    if ((esApp && !esIcc) || esComentario) quitados += 1;
    else trozos.push(b.subarray(i, fin));
    i = fin;
  }
  throw new ErrorSaneado('JPEG mal formado: no hay datos de imagen');
}

const PNG_FIRMA = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
/** Los trozos de PNG que llevan texto, fechas o EXIF. Todo lo demás es imagen o color. */
const PNG_FUERA = new Set(['eXIf', 'tEXt', 'zTXt', 'iTXt', 'tIME']);

function sanearPng(b: Uint8Array): Saneado {
  const trozos: Uint8Array[] = [b.subarray(0, 8)];
  let i = 8;
  let quitados = 0;
  while (i + 12 <= b.length) {
    const largo = ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
    const tipo = texto(b, i + 4, 4);
    const fin = i + 12 + largo;
    if (fin > b.length) throw new ErrorSaneado('PNG mal formado: trozo truncado');
    if (PNG_FUERA.has(tipo)) quitados += 1;
    else trozos.push(b.subarray(i, fin));
    i = fin;
    if (tipo === 'IEND') return { bytes: unir(trozos), formato: 'image/png', quitados };
  }
  throw new ErrorSaneado('PNG mal formado: falta el final');
}

/** WebP (contenedor RIFF): se van los trozos EXIF y XMP y se apagan sus bits en VP8X. */
function sanearWebp(b: Uint8Array): Saneado {
  const trozos: Uint8Array[] = [];
  let i = 12;
  let quitados = 0;
  while (i + 8 <= b.length) {
    const tipo = texto(b, i, 4);
    const largo = (b[i + 4] | (b[i + 5] << 8) | (b[i + 6] << 16) | (b[i + 7] << 24)) >>> 0;
    const fin = Math.min(b.length, i + 8 + largo + (largo % 2));
    if (i + 8 + largo > b.length) throw new ErrorSaneado('WebP mal formado: trozo truncado');
    if (tipo === 'EXIF' || tipo === 'XMP ') quitados += 1;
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
