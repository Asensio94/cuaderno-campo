// Lo que sale del aparato no es siempre lo que hay en el aparato.
//
// El registro local guarda la posición exacta y el EXIF íntegro de cada foto (ADR §1.2 y §1.3):
// es el dato de campo y no se toca. La sincronización lleva una copia a un servidor, y ahí
// mandan tres reglas, que se aplican aquí, justo antes de subir y nunca al dato local:
//
//   1. Una observación con política de sensibilidad distinta de `publico` no sube con su
//      posición: sube generalizada a la malla que dice su política, y `retenido` a un grado
//      entero (del orden de 100 km), que es lo mínimo que el registro admite porque la latitud
//      y la longitud son campos obligatorios.
//   2. Los metadatos de una foto (`cdc:exif`: posición de la cámara, modelo, hora) no suben
//      nunca. El fichero sube aparte y también sin ellos (metadatos.ts).
//   3. Los recorridos (la traza GPS de una salida) no suben salvo que el alcance lo diga.
//
// Con el alcance `posiciones: 'ninguna'` toda posición se trata como retenida.
//
// **Por qué el suceso redactado lleva su propio hash.** La carga es texto y el hash cubre esos
// bytes (suceso.ts). Subir otra carga con el hash de la original sería un suceso que no cuadra
// consigo mismo, y cualquier réplica que lo verificase lo rechazaría. Así que el redactado es un
// suceso coherente —carga nueva, hash nuevo— con el mismo identificador y el mismo `seq`, y lleva
// al lado el hash de la original (`original_sha256`) para que el aparato de origen lo reconozca.
// `anterior_sha256` sigue siendo el de la cadena original: ningún almacén la verifica al
// ingerir, y un aparato que baja el registro redactado lo pliega igual.
//
// Todo lo de este fichero es puro salvo el SHA-256.

import { TIPOS_POR_CLAVE } from '../../../nucleo/generado/terminos.ts';
import { canonico, datosDe, sha256Hex } from '../../../nucleo/registro-ts/suceso.ts';
import type { Suceso } from '../../../nucleo/registro-ts/suceso.ts';

export type Sensibilidad = 'publico' | 'difuso_1km' | 'difuso_10km' | 'retenido';

export interface Alcance {
  /** `segun_politica`: exactas las de las observaciones públicas, generalizadas las demás.
   * `ninguna`: ninguna posición sale del aparato con más detalle que un grado. */
  readonly posiciones: 'segun_politica' | 'ninguna';
  /** Subir la traza GPS de las salidas. Por defecto, no. */
  readonly recorridos: boolean;
  /** Subir fotos y audios. Sin esto solo viaja el registro. */
  readonly archivos: boolean;
}

export const ALCANCE_POR_DEFECTO: Alcance = {
  posiciones: 'segun_politica',
  recorridos: false,
  archivos: true,
};

export interface SucesoSubible extends Suceso {
  readonly redactado: boolean;
  readonly original_sha256: string | null;
}

const LAT = 'dwc:decimalLatitude';
const LON = 'dwc:decimalLongitude';
const INCERTIDUMBRE = 'dwc:coordinateUncertaintyInMeters';
const POLITICA = 'cdc:politicaSensibilidad';
const ALTITUDES = ['cdc:altitudGpsElipsoidal', 'cdc:altitudGpsExactitud', 'dwc:minimumElevationInMeters'];

/** El lado de la malla en grados y la incertidumbre que se declara, en metros. */
const MALLA: Record<Exclude<Sensibilidad, 'publico'>, { grados: number; metros: number }> = {
  difuso_1km: { grados: 0.01, metros: 1000 },
  difuso_10km: { grados: 0.1, metros: 10000 },
  retenido: { grados: 1, metros: 100000 },
};

/** El centro de la celda de la malla. Redondear al centro y no a la esquina evita que la celda
 * delate hacia qué lado estaba el punto. */
export function generalizar(valor: number, grados: number): number {
  // En decimal exacto, como el servidor (`centro_de_celda`, en `numeric`): en coma flotante,
  // -4,98 / 0,01 da -498,00000000000006 y la celda salía otra (revisión de Fable, I1). El valor se
  // toma por su escritura decimal, `String(valor)`, que es la que viaja en el JSON y la que el
  // servidor lee; con `toFixed(12)` se redondeaba a menos de 10⁻¹² de un borde (N7).
  if (!Number.isFinite(valor)) return valor;
  const escala = grados >= 1 ? 1n : grados >= 0.1 ? 10n : 100n;
  const decimales = grados >= 1 ? 1 : grados >= 0.1 ? 2 : 3;
  // |valor| = digitos × 10^-exp, exacto.
  const partes = /^(\d+)(?:\.(\d+))?(?:e([+-]\d+))?$/.exec(String(Math.abs(valor)));
  if (!partes) return valor;
  let digitos = BigInt(partes[1] + (partes[2] ?? ''));
  let exp = (partes[2]?.length ?? 0) - Number(partes[3] ?? 0);
  if (exp < 0) {
    digitos *= 10n ** BigInt(-exp);
    exp = 0;
  }
  const divisor = 10n ** BigInt(exp);
  const producto = digitos * escala;
  let celda = producto / divisor; // suelo de |valor| × escala
  if (valor < 0) celda = producto % divisor === 0n ? -celda : -celda - 1n; // suelo del negativo
  // Centro: (celda + ½) / escala = (2·celda + 1) · 5 / (escala · 10)
  const numerador = (2n * celda + 1n) * 5n;
  const negativo = numerador < 0n;
  const cifras = (negativo ? -numerador : numerador).toString().padStart(decimales + 1, '0');
  const cadena = `${negativo ? '-' : ''}${cifras.slice(0, -decimales)}.${cifras.slice(-decimales)}`;
  return Number(cadena);
}

/** En qué malla está ya una carga: 1 (0,01°), 2 (0,1°) o 3 (1°) si todas sus coordenadas son
 * centro de celda de esa malla; 0 si no lo son de ninguna (posición sin generalizar) o no hay
 * posición. Las tres mallas no comparten centros, así que la respuesta es única. Sirve para no
 * pedir al servidor que afine: la incertidumbre no vale de señal, porque un apunte sin redactar
 * puede traerla grande de origen (segunda revisión de Fable, N3 y N8). */
export function rangoDeMalla(carga: string | Record<string, unknown>): 0 | 1 | 2 | 3 {
  let datos: Record<string, unknown>;
  try {
    datos = typeof carga === 'string' ? (JSON.parse(carga) as Record<string, unknown>) : carga;
  } catch {
    return 0;
  }
  if (datos === null || typeof datos !== 'object') return 0;
  const coordenadas = [datos[LAT], datos[LON]].filter((v): v is number => typeof v === 'number');
  if (!coordenadas.length) return 0;
  const mallas = [0.01, 0.1, 1] as const;
  for (let i = 0; i < mallas.length; i++) {
    if (coordenadas.every((v) => generalizar(v, mallas[i]) === v)) return (i + 1) as 1 | 2 | 3;
  }
  return 0;
}

const ORDEN: Record<Sensibilidad, number> = { publico: 0, difuso_1km: 1, difuso_10km: 2, retenido: 3 };

function esSensibilidad(v: unknown): v is Sensibilidad {
  return v === 'publico' || v === 'difuso_1km' || v === 'difuso_10km' || v === 'retenido';
}

/** La política que rige una ocurrencia a la hora de subir: la que traiga el propio suceso y, si
 * no, la vigente en la proyección local. */
export type PoliticaDe = (ocurrenciaId: string) => Sensibilidad | undefined;

/**
 * La carga que sube, o `null` si es la misma que hay en el aparato.
 */
export function cargaRedactada(
  s: Suceso,
  alcance: Alcance,
  politicaDe: PoliticaDe,
): Record<string, unknown> | null {
  const tipo = TIPOS_POR_CLAVE[`${s.tipo}@${s.tipo_version}`];
  if (!tipo) return null;
  const carga = datosDe(s);
  let tocada = false;
  const salida: Record<string, unknown> = { ...carga };

  if (tipo.clase === 'Multimedia' && carga['dc:type'] === 'StillImage' && 'cdc:exif' in carga) {
    delete salida['cdc:exif'];
    tocada = true;
  }

  if (tipo.clase === 'Salida' && !alcance.recorridos && 'cdc:recorrido' in carga) {
    salida['cdc:recorrido'] = [];
    tocada = true;
  }

  const conPosicion = typeof carga[LAT] === 'number' || typeof carga[LON] === 'number';
  if (conPosicion && (tipo.clase === 'Occurrence' || tipo.clase === 'Sitio')) {
    let politica: Sensibilidad = 'publico';
    if (alcance.posiciones === 'ninguna') politica = 'retenido';
    else if (tipo.clase === 'Occurrence') {
      // La más estricta de la que trae el apunte y la vigente: una política endurecida después
      // también alcanza al apunte que declaró la suya (N8), y relajarla no afina.
      const propia = carga[POLITICA];
      const vigente = politicaDe(s.sujeto_id) ?? 'publico';
      politica = esSensibilidad(propia) && ORDEN[propia] > ORDEN[vigente] ? propia : vigente;
    }
    if (politica !== 'publico') {
      const { grados, metros } = MALLA[politica];
      if (typeof carga[LAT] === 'number') salida[LAT] = generalizar(carga[LAT], grados);
      if (typeof carga[LON] === 'number') salida[LON] = generalizar(carga[LON], grados);
      if (INCERTIDUMBRE in carga || tipo.modo === 'completo') {
        const declarada = typeof carga[INCERTIDUMBRE] === 'number' ? carga[INCERTIDUMBRE] : 0;
        salida[INCERTIDUMBRE] = Math.max(declarada, metros);
      }
      for (const a of ALTITUDES) delete salida[a];
      tocada = true;
    }
  }

  return tocada ? salida : null;
}

/** El suceso tal como sube. Si no hay nada que quitar, es el mismo con `redactado: false`. */
export async function redactar(
  s: Suceso,
  alcance: Alcance,
  politicaDe: PoliticaDe,
): Promise<SucesoSubible> {
  const nueva = cargaRedactada(s, alcance, politicaDe);
  if (nueva === null) return { ...s, redactado: false, original_sha256: null };
  const carga = canonico(nueva);
  if (carga === s.carga) return { ...s, redactado: false, original_sha256: null };
  return {
    ...s,
    carga,
    carga_sha256: await sha256Hex(carga),
    redactado: true,
    original_sha256: s.carga_sha256,
  };
}

// --- Reconocer una redacción ---------------------------------------------------------------
//
// Un aparato que bajó el cuaderno de la nube guarda los apuntes sensibles **redactados**: mismo
// identificador y mismo `seq` que el original del teléfono, otra carga. Restaurar después una
// copia de ese teléfono trae el original con el mismo identificador, y el almacén lo tomaba por
// corrupción. No lo es: el original es la versión completa del mismo apunte.
//
// La prueba de parentesco no es un parecido sino la propia redacción: `r` es redacción de `o` si
// redactar `o` con alguna de las combinaciones posibles da, byte a byte, la carga de `r`. Las
// combinaciones son pocas (política × alcance de posiciones × recorridos) y cualquier redacción
// que haya podido subir sale de una de ellas, también la tardía. El resto del suceso, idéntico.

const COLUMNAS_FIJAS = [
  'cuaderno_id', 'dispositivo_id', 'hlc', 'seq', 'registrado_en', 'tipo', 'tipo_version',
  'sujeto_tipo', 'sujeto_id', 'anterior_sha256',
] as const;

const POLITICAS: readonly Sensibilidad[] = ['publico', 'difuso_1km', 'difuso_10km', 'retenido'];

/** ¿Es `r` lo que sube de `o` con alguna combinación de alcance y política? Ninguno de los dos
 * se verifica aquí contra su hash: eso lo hace el almacén antes de llamar. */
export function esRedaccionDe(r: Suceso, o: Suceso): boolean {
  if (r.suceso_id !== o.suceso_id || r.carga === o.carga) return false;
  for (const c of COLUMNAS_FIJAS) if (r[c] !== o[c]) return false;
  for (const posiciones of ['segun_politica', 'ninguna'] as const) {
    for (const recorridos of [false, true]) {
      for (const politica of POLITICAS) {
        let nueva: Record<string, unknown> | null;
        try {
          nueva = cargaRedactada(o, { posiciones, recorridos, archivos: true }, () => politica);
        } catch {
          return false; // carga ilegible: no es el original de nada
        }
        if (nueva !== null && canonico(nueva) === r.carga) return true;
      }
    }
  }
  return false;
}

/** El conciliador del almacén del cliente (nucleo/registro-ts/almacen.ts, `Conciliador`).
 *
 * `originalDeclarado` es la huella que el servidor dio para el original de lo guardado cuando
 * bajó redactado. Es la única prueba de identidad: que redactar un candidato dé lo mismo prueba
 * compatibilidad, no que sea el original (dictamen de Codex, hallazgo 1).
 *
 * - Guardado redactado, llega un candidato a original:
 *   - con la huella declarada y el mismo sobre: `sustituir`, aunque el código de redacción de hoy
 *     ya no lo reproduzca (revisión de Fable, M2);
 *   - compatible pero sin acreditar: `apartar`.
 * - Guardado un «original», llega su redacción:
 *   - si la nube declara otra huella para el original, lo guardado no se puede acreditar: la
 *     redacción acreditada pasa a vigente y lo guardado se aparta (`desplazar`; Fable, A2);
 *   - si declara la misma, o nada: `quedarse`.
 */
export function conciliarRedaccion(
  guardado: Suceso,
  llega: Suceso,
  contexto: { readonly originalDeclarado: string | undefined } = { originalDeclarado: undefined },
): 'quedarse' | 'sustituir' | 'apartar' | 'desplazar' | 'conflicto' {
  const declarado = contexto.originalDeclarado;
  const mismoSobre = COLUMNAS_FIJAS.every((c) => guardado[c] === llega[c]) && guardado.suceso_id === llega.suceso_id;
  if (declarado !== undefined && mismoSobre && llega.carga_sha256 === declarado && guardado.carga_sha256 !== declarado) {
    return 'sustituir';
  }
  if (esRedaccionDe(guardado, llega)) return 'apartar';
  if (esRedaccionDe(llega, guardado)) {
    return declarado !== undefined && declarado !== guardado.carga_sha256 ? 'desplazar' : 'quedarse';
  }
  return 'conflicto';
}

/** Los tipos de suceso que cambian la política de una ocurrencia: al subir uno, lo ya subido de
 * esa ocurrencia hay que volver a mirarlo (motor.ts, «redacción tardía»). */
export function cambiaPolitica(s: Suceso): boolean {
  if (s.sujeto_tipo !== 'ocurrencia') return false;
  try {
    return POLITICA in datosDe(s);
  } catch {
    return false;
  }
}
