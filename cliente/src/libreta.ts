// La libreta: hojear y buscar en el cuaderno entero. Aquí solo la lógica, sin navegador, para
// poder probarla: qué es una ficha buscable y qué deja pasar cada filtro. Los filtros se
// combinan estrechando —cada uno quita—, que es lo que se espera de «setas sin identificar con
// foto, de octubre».

/** Lo que se busca de una observación, ya aplanado. */
export interface Ficha {
  readonly id: string;
  readonly salidaId: string;
  /** El día en que se vio, `AAAA-MM-DD` en hora local; lo que siga a esos diez caracteres no cuenta. */
  readonly cuando: string;
  /** El lugar de la salida; vacío si no se le puso. */
  readonly lugar: string;
  /** Todo lo escrito: comentario, notas, nombres propuestos y aceptados, guía y motivos. */
  readonly texto: string;
  readonly grupos: readonly string[];
  readonly fotos: number;
  readonly audios: number;
  readonly determinada: boolean;
  readonly conPosicion: boolean;
  /** Una nota de paisaje: se busca por texto, fecha y lugar, pero no es una observación. */
  readonly nota?: boolean;
}

export type Medio = '' | 'foto' | 'audio' | 'sin';

export interface Filtros {
  readonly texto: string;
  /** Días locales `AAAA-MM-DD`, los dos incluidos; vacío es sin límite. */
  readonly desde: string;
  readonly hasta: string;
  readonly grupo: string;
  /** El lugar exacto de la salida, o `SIN_LUGAR`. */
  readonly lugar: string;
  readonly pendiente: boolean;
  readonly medio: Medio;
  readonly sinPosicion: boolean;
}

export const SIN_LUGAR = '—';

export const FILTROS_VACIOS: Filtros = {
  texto: '',
  desde: '',
  hasta: '',
  grupo: '',
  lugar: '',
  pendiente: false,
  medio: '',
  sinPosicion: false,
};

/** Sin tildes ni mayúsculas: «laminas» encuentra «láminas», y «rio» el «Río». */
export const normalizar = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/** El día de una ficha: sus diez primeros caracteres. Quien la construye ya lo da en hora local. */
const diaDe = (iso: string): string => iso.slice(0, 10);

export function contarFiltros(f: Filtros): number {
  return (
    Number(f.texto.trim() !== '') +
    Number(f.desde !== '' || f.hasta !== '') +
    Number(f.grupo !== '') +
    Number(f.lugar !== '') +
    Number(f.pendiente) +
    Number(f.medio !== '') +
    Number(f.sinPosicion)
  );
}

export function filtrar(fichas: readonly Ficha[], f: Filtros): Ficha[] {
  const palabras = normalizar(f.texto).split(/\s+/).filter(Boolean);
  return fichas.filter((x) => {
    if (palabras.length > 0) {
      const pajar = normalizar(`${x.texto} ${x.lugar}`);
      if (!palabras.every((p) => pajar.includes(p))) return false;
    }
    const dia = diaDe(x.cuando);
    if (f.desde && dia < f.desde) return false;
    if (f.hasta && dia > f.hasta) return false;
    // Los filtros que hablan de observaciones (qué es, con qué medios, dónde) no traen notas.
    if (x.nota && (f.grupo || f.pendiente || f.medio !== '' || f.sinPosicion)) return false;
    if (f.grupo && !x.grupos.includes(f.grupo)) return false;
    if (f.lugar && (x.lugar || SIN_LUGAR) !== f.lugar) return false;
    if (f.pendiente && x.determinada) return false;
    if (f.medio === 'foto' && x.fotos === 0) return false;
    if (f.medio === 'audio' && x.audios === 0) return false;
    if (f.medio === 'sin' && x.fotos + x.audios > 0) return false;
    if (f.sinPosicion && x.conPosicion) return false;
    return true;
  });
}

/** Los lugares que hay, por orden alfabético y con «sin lugar» al final. */
export function lugaresDe(fichas: readonly Ficha[]): string[] {
  const vistos = new Set(fichas.map((x) => x.lugar || SIN_LUGAR));
  const conNombre = [...vistos].filter((l) => l !== SIN_LUGAR).sort((a, b) => a.localeCompare(b, 'es'));
  return vistos.has(SIN_LUGAR) ? [...conNombre, SIN_LUGAR] : conNombre;
}

export function gruposDe(fichas: readonly Ficha[]): string[] {
  return [...new Set(fichas.flatMap((x) => x.grupos))].sort((a, b) => a.localeCompare(b, 'es'));
}
