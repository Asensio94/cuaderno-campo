// Qué cuaderno está abierto en este aparato.
//
// Hasta la sincronización un aparato era de un cuaderno, y sus cosas vivían en sitios fijos: la
// base en `campo/`, las fotos en `medios/`, la identidad en dos claves de localStorage. Eso
// sigue siendo así, tal cual, para el cuaderno de siempre: se llama perfil `campo` y **no se
// mueve ni se renombra nada suyo**, que es la forma de no poder perder un cuaderno instalado.
//
// Un cuaderno que se abre desde la nube además del propio —el de otra persona que lo comparte, o
// un segundo cuaderno de la misma cuenta— va a su propio perfil, con su base, sus ficheros y su
// identidad aparte. Dos cuadernos nunca comparten almacén: mezclar los registros de dos cuentas
// en una base es justo lo que no tiene arreglo.
//
// Cambiar de perfil es recargar la página: el almacén toma sus ficheros en exclusiva al abrir
// (worker.ts) y no hay forma limpia de soltar uno y abrir otro en caliente.

const CLAVE_ACTIVO = 'cdc.perfil';
const CLAVE_LISTA = 'cdc.perfiles';
export const PERFIL_PRINCIPAL = 'campo';

export interface Perfil {
  readonly id: string;
  /** Cómo lo ve la persona en la lista. */
  readonly nombre: string;
}

const valido = (id: string) => /^[a-z0-9-]{1,40}$/.test(id);

export function perfilActivo(): string {
  const id = localStorage.getItem(CLAVE_ACTIVO);
  return id && valido(id) ? id : PERFIL_PRINCIPAL;
}

export function perfiles(): Perfil[] {
  try {
    const lista = JSON.parse(localStorage.getItem(CLAVE_LISTA) ?? '[]') as Perfil[];
    return Array.isArray(lista) ? lista.filter((p) => valido(p.id) && p.id !== PERFIL_PRINCIPAL) : [];
  } catch {
    return [];
  }
}

/** Da de alta un perfil para un cuaderno de la nube. El identificador sale del cuaderno, así
 * que abrir dos veces el mismo no crea dos. */
export function perfilPara(cuadernoId: string, nombre: string): string {
  const id = `c-${cuadernoId.replace(/[^0-9a-f]/g, '').slice(0, 16)}`;
  const lista = perfiles().filter((p) => p.id !== id);
  lista.push({ id, nombre });
  localStorage.setItem(CLAVE_LISTA, JSON.stringify(lista));
  return id;
}

export function olvidarPerfil(id: string): void {
  if (id === PERFIL_PRINCIPAL) return;
  localStorage.setItem(CLAVE_LISTA, JSON.stringify(perfiles().filter((p) => p.id !== id)));
  for (const clave of Object.keys(localStorage)) {
    if (clave.endsWith(`@${id}`)) localStorage.removeItem(clave);
  }
  if (perfilActivo() === id) localStorage.removeItem(CLAVE_ACTIVO);
}

/** Abre otro perfil. Recarga: ver arriba. */
export function cambiarDePerfil(id: string): void {
  if (id === PERFIL_PRINCIPAL) localStorage.removeItem(CLAVE_ACTIVO);
  else localStorage.setItem(CLAVE_ACTIVO, id);
  location.reload();
}

/** La clave de localStorage de este perfil. La del principal es la de siempre, sin sufijo. */
export function clave(base: string, perfil = perfilActivo()): string {
  return perfil === PERFIL_PRINCIPAL ? base : `${base}@${perfil}`;
}

/** El directorio de OPFS de este perfil. Los del principal, los de siempre. */
export function directorio(base: string, perfil = perfilActivo()): string {
  return perfil === PERFIL_PRINCIPAL ? base : `${base}@${perfil}`;
}

/** El nombre del almacén (y de su directorio de OPFS). Sin `@`: es también el nombre del
 * trabajador y del fichero de la base. */
export function nombreAlmacen(perfil = perfilActivo()): string {
  return perfil === PERFIL_PRINCIPAL ? 'campo' : `campo-${perfil}`;
}
