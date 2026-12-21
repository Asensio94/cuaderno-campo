// La caché de lo que baja de la nube (miniaturas y originales ajenos), comprobada.
//
// Antes se daba por bueno cualquier fichero que estuviese con su nombre: una miniatura alterada
// en el aparato se enseñaba y nunca se volvía a bajar (dictamen de Codex, hallazgo 6). Ahora cada
// fichero se guarda con la huella que comprobó al bajarlo, en `<hash>.sha256`, y se coteja antes
// de usarlo; si no cuadra, o falta la huella (caché de una versión anterior), se tira y se baja
// otra vez cuando haya red.
//
// Comprobar es leer el fichero entero. Para no hacerlo en cada pintado, se recuerda lo ya
// comprobado mientras el fichero no cambie de tamaño ni de fecha (`recordar`).

export type Clase = 'mini' | 'original';

async function sha256(b: ArrayBuffer): Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', b))).map((x) => x.toString(16).padStart(2, '0')).join('');
}

/** Lo ya comprobado en esta sesión: nombre, tamaño y fecha del fichero → su huella. */
const comprobados = new Map<string, string>();

/** La huella de un fichero, sin recalcularla si ya se calculó y el fichero no ha cambiado. */
export async function huellaRecordada(clave: string, fichero: File): Promise<string> {
  const k = `${clave}:${fichero.size}:${fichero.lastModified}`;
  const ya = comprobados.get(k);
  if (ya) return ya;
  const h = await sha256(await fichero.arrayBuffer());
  comprobados.set(k, h);
  return h;
}

export function crearCacheNube(dirDe: (clase: Clase) => Promise<FileSystemDirectoryHandle>) {
  async function leerTexto(dir: FileSystemDirectoryHandle, nombre: string): Promise<string | null> {
    try {
      return (await (await (await dir.getFileHandle(nombre)).getFile()).text()).trim();
    } catch {
      return null;
    }
  }

  async function tirar(dir: FileSystemDirectoryHandle, hash: string): Promise<void> {
    await dir.removeEntry(hash).catch(() => undefined);
    await dir.removeEntry(`${hash}.sha256`).catch(() => undefined);
  }

  /** El fichero de la caché, solo si es el que se comprobó al bajarlo. */
  async function enCache(clase: Clase, hash: string): Promise<File | null> {
    const dir = await dirDe(clase);
    let fichero: File;
    try {
      fichero = await (await dir.getFileHandle(hash)).getFile();
    } catch {
      return null;
    }
    const esperado = await leerTexto(dir, `${hash}.sha256`);
    if (!esperado || (await huellaRecordada(`${clase}/${hash}`, fichero)) !== esperado) {
      await tirar(dir, hash);
      return null;
    }
    return fichero;
  }

  /** Guarda lo bajado con la huella con la que se comprobó. Primero el fichero y después su
   * huella: si algo se corta entre medias, falta la huella y se tira al leerlo. */
  async function guardarEnCache(clase: Clase, hash: string, datos: ArrayBuffer, huella: string): Promise<void> {
    const dir = await dirDe(clase);
    await dir.removeEntry(`${hash}.sha256`).catch(() => undefined);
    const escribir = async (nombre: string, contenido: ArrayBuffer | string) => {
      const flujo = await (await dir.getFileHandle(nombre, { create: true })).createWritable();
      await flujo.write(contenido);
      await flujo.close();
    };
    await escribir(hash, datos);
    await escribir(`${hash}.sha256`, huella);
  }

  return { enCache, guardarEnCache };
}
