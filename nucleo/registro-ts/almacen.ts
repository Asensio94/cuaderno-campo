// Dónde vive el registro en el cliente. Gemelo de nucleo/registro/almacen.py (ADR-0001 §15.11).
//
// Las mismas reglas, escritas dos veces a propósito, igual que el pliegue. La de fondo:
//
//     min(hlc del lote) > ultimo_hlc de la proyección  →  incremental
//     en cualquier otro caso                           →  reconstrucción completa
//
// Aplicar un suceso encima de la proyección solo da lo mismo que replegar todo si es posterior,
// en HLC, a todo lo ya aplicado. Escribiendo en campo se cumple siempre: el HLC del propio
// dispositivo solo avanza. Al sincronizar con el otro teléfono llega pasado, y ahí el
// incremental daría una proyección distinta de la reconstruida, que es lo que P2 prohíbe.
//
// La reconstrucción no es un camino de excepción a evitar: es P4, y es lo que hace que la
// proyección sea una caché y no un segundo dato.
//
// No sabe sobre qué motor corre. Ver base-datos.ts.

import { ESQUEMA_SQLITE } from '../generado/esquema.ts';
import { CLASES_POR_NOMBRE, REGISTRO, TIPOS_POR_CLAVE } from '../generado/terminos.ts';
import type { CampoRegistro, ClaseRegistro } from '../generado/terminos.ts';
import type { BaseDatos, FilaSql, Valor } from './base-datos.ts';
import { Escritor } from './escritor.ts';
import { ANCHO_FISICO, MARGEN_ADELANTO_MS, Reloj, analizar } from './hlc.ts';
import { aplicar as aplicarMigraciones } from './migraciones.ts';
import {
  TERMINO_ESTADO_VERIFICACION,
  aColumnas,
  aplicar,
  claseDeTabla,
  mismoSuceso,
  persistentes,
  proyectar,
} from './pliegue.ts';
import type { Fila, Proyeccion } from './pliegue.ts';
import { canonicoValor, verificarHash, sha256Hex } from './suceso.ts';
import type { Suceso } from './suceso.ts';
import { claseDe } from './validacion.ts';

// 2: Identification.cdc:medioID (ADR §15.15). 3: Occurrence.dwc:dynamicProperties (§15.20).
// 4: la posición de una Occurrence deja de ser obligatoria (va entera o no va: `juntos`).
export const VERSION_PROYECCION = 4;

export const COLUMNAS_SUCESO = [
  'suceso_id',
  'cuaderno_id',
  'dispositivo_id',
  'hlc',
  'seq',
  'registrado_en',
  'tipo',
  'tipo_version',
  'sujeto_tipo',
  'sujeto_id',
  'carga',
  'carga_sha256',
  'anterior_sha256',
] as const;

/** El límite de parámetros por sentencia de SQLite es 999; 400 deja margen de sobra. */
const TROZO = 400;

export class ErrorAlmacen extends Error {}

/** Un suceso con el identificador de otro y distinto contenido. `conGuardado`: el otro ya estaba
 * en el registro (el número de apunte ya está ocupado y la cadena sigue intacta); si no, los dos
 * venían en el mismo lote. El rescate trata distinto un caso y otro (cliente/src/rescate.ts). */
export class ErrorConflicto extends ErrorAlmacen {
  readonly sucesoId: string;
  readonly conGuardado: boolean;
  constructor(mensaje: string, sucesoId: string, conGuardado: boolean) {
    super(mensaje);
    this.sucesoId = sucesoId;
    this.conGuardado = conGuardado;
  }
}

export interface Informe {
  readonly nuevos: number;
  readonly repetidos: number;
  readonly reconstruida: boolean;
  /** Sucesos guardados cuya carga se cambió por la que llegaba (ver `Conciliador`). Solo
   * aparece si hubo alguno. */
  readonly sustituidos?: number;
  /** Sucesos que llegaron con una carga que no se pudo acreditar y se guardaron aparte, sin
   * tocar lo vigente (ver `Decision`, `apartar`). Solo aparece si hubo alguno. */
  readonly apartados?: number;
}

/** Qué hacer con un suceso que llega con el identificador de uno guardado y otra carga.
 *
 * `quedarse`: lo guardado vale más; el que llega cuenta como repetido.
 * `apartar`: parece legítimo pero no se puede acreditar (por ejemplo, un «original» de un apunte
 * redactado cuya huella no es la que declaró quien lo redactó). No entra ni sustituye nada: se
 * guarda en `cdc_apartado` con su motivo, para que una persona decida. Nada se pierde.
 * `desplazar`: lo guardado es un «original» que no se puede acreditar (la nube declara otra
 * huella) y llega una versión acreditada: la que llega pasa a vigente por encima y lo guardado se
 * aparta. La tabla base no cambia (revisión de Fable, A2).
 * `sustituir`: el que llega es la versión completa de lo guardado. El registro no cambia —es
 * añadido y lo guardan dos disparadores—: la versión completa se guarda al lado, en
 * `cdc_original`, y las lecturas la toman de la vista `suceso_vigente`.
 * `conflicto`: corrupción o falsificación; la ingesta entera se para, como siempre.
 *
 * El núcleo no sabe por qué dos cargas pueden ser legítimamente distintas con un mismo
 * identificador: eso es de quien sincroniza (la redacción de posiciones de cliente/src/sinc/).
 * Sin conciliador, todo es `conflicto`, no se crea nada y el almacén es el gemelo exacto del de
 * Python. */
export type Decision = 'quedarse' | 'sustituir' | 'apartar' | 'desplazar' | 'conflicto';
/** `originalDeclarado`: si `guardado` bajó redactado de la nube, la huella de su original tal
 * como la declaró el servidor (`anadir`, opción `procedencia`). */
export type Conciliador = (
  guardado: Suceso,
  llega: Suceso,
  contexto: { readonly originalDeclarado: string | undefined },
) => Decision;

/** La superposición. Contabilidad local de este aparato, no un dato del cuaderno: por eso no es
 * una migración compartida con Python, que nunca recibe apuntes redactados. Tampoco se borra
 * nada de ella: deshacer marca `retirado_en`, y lo retirado puede volver. */
const SUPERPOSICION = `
CREATE TABLE IF NOT EXISTS "cdc_original" (
  suceso_id        TEXT NOT NULL REFERENCES suceso(suceso_id),
  carga            TEXT NOT NULL,
  carga_sha256     TEXT NOT NULL,
  sustituye_sha256 TEXT NOT NULL,
  guardado_en      TEXT NOT NULL,
  retirado_en      TEXT,
  -- 'original': un original acreditado encima de lo redactado (se puede deshacer).
  -- 'acreditada': la versión acreditada encima de un original falso en la base (no se deshace).
  clase            TEXT NOT NULL DEFAULT 'original',
  PRIMARY KEY (suceso_id, carga_sha256)
);
CREATE UNIQUE INDEX IF NOT EXISTS "cdc_original_vigente" ON "cdc_original" (suceso_id) WHERE retirado_en IS NULL;
-- La huella del original de cada apunte que bajó redactado, tal como la guardó el servidor. Es
-- la única prueba de que un «original» que llega después lo es de verdad: que redactarlo dé lo
-- mismo solo prueba que es compatible (dictamen de Codex, hallazgo 1).
CREATE TABLE IF NOT EXISTS "cdc_procedencia" (
  suceso_id       TEXT PRIMARY KEY,
  original_sha256 TEXT NOT NULL,
  anotado_en      TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS "cdc_apartado" (
  suceso_id    TEXT NOT NULL,
  carga        TEXT NOT NULL,
  carga_sha256 TEXT NOT NULL,
  motivo       TEXT NOT NULL,
  guardado_en  TEXT NOT NULL,
  PRIMARY KEY (suceso_id, carga_sha256)
);
CREATE VIEW IF NOT EXISTS "suceso_vigente" AS
  SELECT s.suceso_id, s.cuaderno_id, s.dispositivo_id, s.hlc, s.seq, s.registrado_en, s.tipo,
         s.tipo_version, s.sujeto_tipo, s.sujeto_id,
         COALESCE(o.carga, s.carga) AS carga,
         COALESCE(o.carga_sha256, s.carga_sha256) AS carga_sha256,
         s.anterior_sha256
    FROM suceso s
    LEFT JOIN "cdc_original" o ON o.suceso_id = s.suceso_id AND o.retirado_en IS NULL;
`;

export class Almacen {
  readonly bd: BaseDatos;
  private readonly conciliador: Conciliador | undefined;
  /** De dónde se leen los sucesos: el registro tal cual, o con la superposición encima. */
  private fuente = 'suceso';

  constructor(bd: BaseDatos, opciones: { conciliador?: Conciliador } = {}) {
    this.bd = bd;
    this.conciliador = opciones.conciliador;
  }

  static async abrir(bd: BaseDatos, opciones: { conciliador?: Conciliador } = {}): Promise<Almacen> {
    const almacen = new Almacen(bd, opciones);
    await almacen.crearSiHaceFalta();
    if (opciones.conciliador) {
      await bd.ejecutar(SUPERPOSICION);
      // Bases de laboratorio anteriores a la columna `clase`.
      const columnas = await bd.todas('PRAGMA table_info("cdc_original")');
      if (!columnas.some((c) => c.name === 'clase')) {
        await bd.ejecutar(`ALTER TABLE "cdc_original" ADD COLUMN clase TEXT NOT NULL DEFAULT 'original'`);
      }
    }
    // La fuente sale de lo que hay en la base, no de quién la abre: una base con superposición se
    // lee igual con o sin conciliador, y igual que desde Python (revisión de Fable, M4).
    const vista = await bd.una("SELECT 1 AS x FROM sqlite_master WHERE type = 'view' AND name = 'suceso_vigente'");
    if (vista) almacen.fuente = 'suceso_vigente';
    return almacen;
  }

  private async crearSiHaceFalta(): Promise<void> {
    const existe = await this.bd.una(
      "SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'suceso'",
    );
    if (!existe) {
      await this.bd.ejecutar(ESQUEMA_SQLITE);
      await this.bd.correr(
        'INSERT INTO proyeccion_meta (id, version, ultimo_hlc, reconstruido_en)' +
          ' VALUES (1, ?, NULL, ?)',
        [VERSION_PROYECCION, ahora()],
      );
      // El esquema generado ya sale con la forma final: las migraciones se anotan como puestas,
      // no se corren (migraciones.ts).
      await aplicarMigraciones(this.bd, true);
      return;
    }
    // Una base que ya existía puede venir de una versión anterior del esquema del registro. La
    // proyección se reconstruye sola; la tabla `suceso` no, y eso es dato irreversible.
    await aplicarMigraciones(this.bd, false);
    const meta = await this.bd.una('SELECT version FROM proyeccion_meta WHERE id = 1');
    if (!meta || meta.version !== VERSION_PROYECCION) await this.renovarProyeccion();
  }

  /** La forma de la proyección ha cambiado (una columna nueva, un índice): se tiran las tablas
   * `proy_*`, se vuelve a correr el DDL —idempotente— y se repliega el registro. El registro no
   * se toca: la proyección es una caché (P4), no hay nada que migrar. */
  private async renovarProyeccion(): Promise<void> {
    await this.bd.transaccion(async () => {
      for (const clase of REGISTRO.clases) {
        await this.bd.correr(`DROP TABLE IF EXISTS "${clase.tabla}"`);
      }
      await this.bd.ejecutar(ESQUEMA_SQLITE);
      await this.bd.correr(
        'INSERT OR IGNORE INTO proyeccion_meta (id, version, ultimo_hlc, reconstruido_en)' +
          ' VALUES (1, ?, NULL, ?)',
        [VERSION_PROYECCION, ahora()],
      );
      await this.reconstruirAqui();
    });
  }

  async cerrar(): Promise<void> {
    await this.bd.cerrar();
  }

  // --- Escritura ----------------------------------------------------------------------

  /** Un escritor que continúa donde lo dejó el dispositivo.
   *
   * El estado del reloj no necesita tabla propia: el último suceso del dispositivo ya lleva su
   * HLC. Un `seq` repetido o un HLC que retrocediese tras reiniciar el teléfono serían
   * corrupción del registro, no un fallo recuperable, así que el estado se recupera del propio
   * registro y no de un sitio que pueda desincronizarse de él. */
  async escritor(cuadernoId: string, dispositivoId: string): Promise<Escritor> {
    const ultimo = await this.bd.una(
      `SELECT hlc, seq, carga_sha256 FROM ${this.fuente} WHERE dispositivo_id = ? ORDER BY seq DESC LIMIT 1`,
      [dispositivoId],
    );
    const escritor = ultimo
      ? (() => {
          const marca = analizar(String(ultimo.hlc));
          return new Escritor(cuadernoId, dispositivoId, {
            seq: Number(ultimo.seq),
            reloj: new Reloj(dispositivoId, marca.fisicoMs, marca.contador),
            anteriorSha256: ultimo.carga_sha256 === null ? null : String(ultimo.carga_sha256),
          });
        })()
      : new Escritor(cuadernoId, dispositivoId);
    // Lo que se escriba aquí va después de todo lo que este aparato ya conoce, también de lo de
    // un aparato con el reloj adelantado: si no, una corrección hecha aquí perdería ante él
    // (revisión de Fable, I4). Es la regla de recepción del reloj híbrido. Con tope: una marca
    // más de un día por delante de este reloj no se adopta (N1), y tampoco tapa a las demás.
    const ahora = Date.now();
    const tope = String(ahora + MARGEN_ADELANTO_MS).padStart(ANCHO_FISICO, '0');
    const maximo = await this.bd.una(
      `SELECT MAX(hlc) AS m FROM ${this.fuente} WHERE substr(hlc, 1, ${ANCHO_FISICO}) <= ?`,
      [tope],
    );
    if (maximo?.m) escritor.reloj.recibir(String(maximo.m), ahora);
    return escritor;
  }

  /** Ingesta: verifica, inserta lo nuevo y pone la proyección al día.
   *
   * Devuelve qué hizo, porque el cliente necesita saber si la vista que tiene en la mano sigue
   * siendo válida. Todo dentro de una transacción: media ingesta escrita dejaría la proyección
   * diciendo una cosa y el registro otra. */
  async anadir(
    sucesos: readonly Suceso[],
    opciones: { verificar?: boolean; procedencia?: Readonly<Record<string, string>> } = {},
  ): Promise<Informe> {
    const lote = [...sucesos];
    if (!lote.length) return { nuevos: 0, repetidos: 0, reconstruida: false };
    if (opciones.verificar ?? true) {
      // ¿Me han entregado lo que dicen? Solo se puede desactivar para los sucesos que acaba de
      // emitir el escritor de este mismo proceso.
      for (const s of lote) await verificarHash(s);
    }

    return this.bd.transaccion(async () => {
      const procedencia = Object.entries(opciones.procedencia ?? {});
      if (procedencia.length && this.fuente !== 'suceso') {
        // Primero, para que el conciliador la vea ya en este mismo lote. La primera que llega
        // vale: el servidor no reescribe la de un apunte ya redactado.
        await this.bd.correrMuchas(
          'INSERT OR IGNORE INTO "cdc_procedencia" (suceso_id, original_sha256, anotado_en) VALUES (?, ?, ?)',
          procedencia.map(([id, sha]) => [id, sha, ahora()]),
        );
      }
      const { nuevos, sustituciones, apartados, desplazados } = await this.insertar(lote);
      if (apartados.length) await this.apartar(apartados);
      // Lo desplazado cuenta como sustituido, no como apartado: lo que se aparta es lo guardado.
      const repetidos = lote.length - nuevos.length - sustituciones.length - (apartados.length - desplazados.size);
      const extra = apartados.length ? { apartados: apartados.length } : {};
      if (sustituciones.length) {
        await this.sustituir(sustituciones, desplazados);
        // Cambió la carga de sucesos ya plegados: el incremental no sirve.
        await this.reconstruirAqui();
        return { nuevos: nuevos.length, repetidos, reconstruida: true, sustituidos: sustituciones.length, ...extra };
      }
      if (!nuevos.length) {
        return { nuevos: 0, repetidos, reconstruida: false, ...extra };
      }
      const reconstruida = await this.proyectarNuevos(nuevos);
      return { nuevos: nuevos.length, repetidos, reconstruida, ...extra };
    });
  }

  private async sustituir(pares: readonly (readonly [Suceso, Suceso])[], desplazados: ReadonlySet<string> = new Set()): Promise<void> {
    const cuando = ahora();
    for (const [guardado, llega] of pares) {
      const clase = desplazados.has(llega.suceso_id) ? 'acreditada' : 'original';
      // Lo vigente pasa a retirado y entra la versión nueva; si ya estuvo y se retiró, vuelve.
      await this.bd.correr(
        'UPDATE "cdc_original" SET retirado_en = ? WHERE suceso_id = ? AND retirado_en IS NULL',
        [cuando, guardado.suceso_id],
      );
      await this.bd.correr(
        'INSERT INTO "cdc_original" (suceso_id, carga, carga_sha256, sustituye_sha256, guardado_en, retirado_en, clase)' +
          ' VALUES (?, ?, ?, ?, ?, NULL, ?)' +
          ' ON CONFLICT (suceso_id, carga_sha256) DO UPDATE SET retirado_en = NULL, clase = excluded.clase',
        [llega.suceso_id, llega.carga, llega.carga_sha256, guardado.carga_sha256, cuando, clase],
      );
    }
  }

  private async apartar(lista: readonly (readonly [Suceso, string])[]): Promise<void> {
    await this.bd.correrMuchas(
      'INSERT OR IGNORE INTO "cdc_apartado" (suceso_id, carga, carga_sha256, motivo, guardado_en) VALUES (?, ?, ?, ?, ?)',
      lista.map(([s, motivo]) => [s.suceso_id, s.carga, s.carga_sha256, motivo, ahora()]),
    );
  }

  /** Lo apartado para revisar (ver `Decision`). */
  /** De lo que la nube declara de sus apuntes redactados, los que este almacén tiene en una
   * versión que no es ni el original declarado ni lo que hay en la nube: candidatos a
   * conciliar (segunda revisión de Fable, N4). Solo lee. */
  async porRevisar(
    declaraciones: readonly { suceso_id: string; original_sha256: string; carga_sha256: string }[],
  ): Promise<string[]> {
    const dudosos: string[] = [];
    for (let i = 0; i < declaraciones.length; i += 500) {
      const tanda = declaraciones.slice(i, i + 500);
      const filas = await this.bd.todas(
        `SELECT suceso_id, carga_sha256 FROM ${this.fuente} WHERE suceso_id IN (${tanda.map(() => '?').join(',')})`,
        tanda.map((d) => d.suceso_id),
      );
      const aqui = new Map(filas.map((f) => [String(f.suceso_id), String(f.carga_sha256)]));
      for (const d of tanda) {
        const sha = aqui.get(d.suceso_id);
        if (sha !== undefined && sha !== d.original_sha256 && sha !== d.carga_sha256) dudosos.push(d.suceso_id);
      }
    }
    return dudosos;
  }

  async apartados(): Promise<{ suceso_id: string; carga: string; carga_sha256: string; motivo: string }[]> {
    if (this.fuente === 'suceso') return [];
    return (await this.bd.todas('SELECT suceso_id, carga, carga_sha256, motivo FROM "cdc_apartado" ORDER BY guardado_en, suceso_id')).map(
      (f) => ({ suceso_id: String(f.suceso_id), carga: String(f.carga), carga_sha256: String(f.carga_sha256), motivo: String(f.motivo) }),
    );
  }

  /** Lo apartado que trae una copia: se guarda igual, sin tocar lo vigente. Solo si su carga
   * cuadra con su huella. */
  async guardarApartados(lista: readonly { suceso_id: string; carga: string; carga_sha256: string; motivo: string }[]): Promise<number> {
    if (this.fuente === 'suceso' || !lista.length) return 0;
    // Solo versiones de apuntes que este registro tiene, con su huella en regla y un motivo de
    // tamaño razonable: lo demás no es «otra versión de algo» sino texto suelto (N9).
    const validos: (typeof lista)[number][] = [];
    for (const a of lista) {
      if ((await sha256Hex(a.carga)) !== a.carga_sha256) continue;
      if (!(await this.bd.una('SELECT 1 AS x FROM suceso WHERE suceso_id = ?', [a.suceso_id]))) continue;
      validos.push({ ...a, motivo: a.motivo.slice(0, 500) });
    }
    await this.bd.transaccion(() =>
      this.bd.correrMuchas(
        'INSERT OR IGNORE INTO "cdc_apartado" (suceso_id, carga, carga_sha256, motivo, guardado_en) VALUES (?, ?, ?, ?, ?)',
        validos.map((a) => [a.suceso_id, a.carga, a.carga_sha256, a.motivo, ahora()]),
      ),
    );
    return validos.length;
  }

  /** Vuelve a leer el registro tal cual llegó: retira toda superposición vigente y repliega. No
   * borra nada; una restauración posterior la reactiva. Devuelve cuántas retiró. */
  async deshacerSustituciones(): Promise<number> {
    if (this.fuente === 'suceso') return 0;
    return this.bd.transaccion(async () => {
      // Solo los originales restaurados: lo acreditado encima de un original falso no se deshace,
      // porque deshacerlo volvería a enseñar lo falso.
      const ids = (await this.bd.todas(`SELECT suceso_id FROM "cdc_original" WHERE retirado_en IS NULL AND clase = 'original'`)).map((f) => String(f.suceso_id));
      const n = ids.length;
      if (!n) return 0;
      await this.bd.correr(`UPDATE "cdc_original" SET retirado_en = ? WHERE retirado_en IS NULL AND clase = 'original'`, [ahora()]);
      // Si debajo había una versión acreditada tapando un original falso, vuelve ella, no lo falso.
      for (const id of ids) {
        await this.bd.correr(
          `UPDATE "cdc_original" SET retirado_en = NULL WHERE rowid = (SELECT rowid FROM "cdc_original"` +
            ` WHERE suceso_id = ? AND clase = 'acreditada' ORDER BY guardado_en DESC LIMIT 1)`,
          [id],
        );
      }
      await this.reconstruirAqui();
      return n;
    });
  }

  /** Inserta los que no estaban. Los repetidos idénticos se ignoran (P3); un mismo
   * identificador con contenido distinto es corrupción y para la ingesta, salvo que el
   * conciliador lo reconozca (ver `Conciliador`). */
  private async insertar(lote: readonly Suceso[]): Promise<{
    nuevos: Suceso[];
    sustituciones: (readonly [Suceso, Suceso])[];
    apartados: (readonly [Suceso, string])[];
    desplazados: ReadonlySet<string>;
  }> {
    const existentes = new Map<string, Suceso>();
    const declarados = new Map<string, string>();
    for (const trozo of trozos(lote.map((s) => s.suceso_id), TROZO)) {
      const hueco = trozo.map(() => '?').join(',');
      for (const fila of await this.bd.todas(
        `SELECT * FROM ${this.fuente} WHERE suceso_id IN (${hueco})`,
        trozo,
      )) {
        const s = sucesoDeFila(fila);
        existentes.set(s.suceso_id, s);
      }
      if (this.fuente !== 'suceso') {
        for (const fila of await this.bd.todas(
          `SELECT suceso_id, original_sha256 FROM "cdc_procedencia" WHERE suceso_id IN (${hueco})`,
          trozo,
        )) declarados.set(String(fila.suceso_id), String(fila.original_sha256));
      }
    }
    const conciliar = (guardado: Suceso, llega: Suceso): Decision =>
      this.conciliador?.(guardado, llega, { originalDeclarado: declarados.get(guardado.suceso_id) }) ?? 'conflicto';

    const nuevos: Suceso[] = [];
    const vistos = new Map<string, Suceso>();
    const sustituciones = new Map<string, readonly [Suceso, Suceso]>();
    const apartados: (readonly [Suceso, string])[] = [];
    const desplazados = new Set<string>();
    const distinto = (s: Suceso, conGuardado: boolean): never => {
      throw new ErrorConflicto(
        `${s.suceso_id}: ya está en el registro con contenido distinto. ` +
          'El registro es añadido: esto es corrupción o falsificación, no un reintento.',
        s.suceso_id,
        conGuardado,
      );
    };
    const motivoDesplazado = 'original no acreditado: la nube declara otra huella';
    const motivoApartado = 'original sin procedencia acreditada';
    for (const s of lote) {
      const sustituido = sustituciones.get(s.suceso_id);
      const guardado = sustituido ? sustituido[1] : existentes.get(s.suceso_id);
      if (guardado !== undefined) {
        if (mismoSuceso(guardado, s)) continue;
        // Si en este mismo lote ya se aceptó un original, el siguiente se mide contra la fila
        // base (lo redactado): así solo puede ganar el que acredite la procedencia.
        const base = sustituido ? sustituido[0] : guardado;
        const decision = conciliar(base, s);
        if (decision === 'conflicto') distinto(s, true);
        if (decision === 'apartar') apartados.push([s, motivoApartado]);
        if (decision === 'sustituir') sustituciones.set(s.suceso_id, [base, s]);
        if (decision === 'desplazar') {
          desplazados.add(s.suceso_id);
          sustituciones.set(s.suceso_id, [base, s]);
          apartados.push([guardado, motivoDesplazado]);
        }
        continue;
      }
      const visto = vistos.get(s.suceso_id);
      if (visto !== undefined) {
        if (mismoSuceso(visto, s)) continue;
        // Dos versiones en el mismo lote. Para que el historial no dependa de cómo vinieron
        // agrupadas (hallazgo 2), se hace lo mismo que en dos llamadas «nube y luego copia»: a la
        // tabla base va la redactada y el original, si se acredita, a la superposición.
        // Se mira en los dos sentidos cuál es la redacción de cuál; el original, acreditado o no,
        // nunca va a la base (revisión de Fable, F2).
        const ida = conciliar(visto, s);
        if (ida === 'sustituir' || ida === 'apartar') {
          // `visto` es la redacción: se queda en la base.
          if (ida === 'sustituir') sustituciones.set(s.suceso_id, [visto, s]);
          else apartados.push([s, motivoApartado]);
          continue;
        }
        const vuelta = conciliar(s, visto);
        if (vuelta === 'sustituir' || vuelta === 'apartar') {
          // `s` es la redacción y `visto` su original: la base es `s`.
          vistos.set(s.suceso_id, s);
          nuevos[nuevos.indexOf(visto)] = s;
          if (vuelta === 'sustituir') sustituciones.set(s.suceso_id, [s, visto]);
          else apartados.push([visto, motivoApartado]);
          continue;
        }
        distinto(s, false);
      }
      vistos.set(s.suceso_id, s);
      nuevos.push(s);
    }

    await this.comprobarCadena(nuevos);
    await this.bd.correrMuchas(
      `INSERT INTO suceso (${COLUMNAS_SUCESO.join(',')})` +
        ` VALUES (${COLUMNAS_SUCESO.map(() => '?').join(',')})`,
      nuevos.map((s) => COLUMNAS_SUCESO.map((c) => s[c] as Valor)),
    );
    // Un par que se deshace a sí mismo (A→B y luego B→A en el mismo lote) no es sustitución.
    const reales = [...sustituciones.values()].filter(([antes, despues]) => !mismoSuceso(antes, despues));
    return { nuevos, sustituciones: reales, apartados, desplazados };
  }

  /** `seq` contiguo por dispositivo. Un hueco significa que falta un suceso, y sin él la
   * proyección sería plausible y falsa; peor, el cursor de sincronización daría por descargado
   * lo que no está. Se detecta al entrar, no al proyectar. */
  private async comprobarCadena(nuevos: readonly Suceso[]): Promise<void> {
    const porDispositivo = new Map<string, Suceso[]>();
    for (const s of nuevos) {
      const lista = porDispositivo.get(s.dispositivo_id);
      if (lista) lista.push(s);
      else porDispositivo.set(s.dispositivo_id, [s]);
    }
    for (const [dispositivo, sucesos] of porDispositivo) {
      sucesos.sort((a, b) => a.seq - b.seq);
      let esperado = (await this.cursor(dispositivo)) + 1;
      for (const s of sucesos) {
        if (s.seq !== esperado) {
          throw new ErrorAlmacen(
            `${dispositivo}: hueco en el registro, se esperaba seq ${esperado} ` +
              `y llegó ${s.seq} (${s.suceso_id})`,
          );
        }
        esperado += 1;
      }
    }
  }

  // --- Proyección ---------------------------------------------------------------------

  /** Pone la proyección al día. Devuelve si tuvo que reconstruirla entera. */
  private async proyectarNuevos(nuevos: readonly Suceso[]): Promise<boolean> {
    const ultimoHlc = await this.ultimoHlc();
    const minNuevo = nuevos.reduce((m, s) => (s.hlc < m ? s.hlc : m), nuevos[0].hlc);
    if (ultimoHlc !== null && minNuevo <= ultimoHlc) {
      // Ha llegado pasado: el incremental no daría lo mismo que replegar. P2 manda.
      await this.reconstruirAqui();  // ya estamos dentro de la transacción de la ingesta
      return true;
    }

    const estado = await this.subestado(nuevos);
    for (const suceso of [...nuevos].sort(compararHlc)) aplicar(estado, suceso);
    await this.escribir(estado);
    await this.fijarUltimoHlc(nuevos.reduce((m, s) => (s.hlc > m ? s.hlc : m), nuevos[0].hlc));
    return false;
  }

  /** Las filas que el lote puede llegar a tocar, y solo esas.
   *
   * El sujeto de cada suceso, más —si algún tipo del lote fija una determinación— la tabla de
   * identificaciones de los cuadernos implicados, porque aceptar una degrada las demás de la
   * misma ocurrencia. Qué tipos tienen ese efecto no es una lista escrita a mano: sale de
   * `fija`. Que el efecto no pueda salir del cuaderno lo garantiza §4.6, y es lo que mantiene
   * acotada esta carga. */
  private async subestado(nuevos: readonly Suceso[]): Promise<Proyeccion> {
    const estado: Proyeccion = {};
    for (const clase of REGISTRO.clases) estado[clase.tabla] = {};
    const porTabla = new Map<string, Set<string>>();
    let determinacion = false;
    for (const s of nuevos) {
      const tipo = TIPOS_POR_CLAVE[`${s.tipo}@${s.tipo_version}`];
      if (!tipo) throw new ErrorAlmacen(`no existe el tipo de suceso ${s.tipo} v${s.tipo_version}`);
      const clase = claseDe(tipo);
      const claves = porTabla.get(clase.tabla) ?? new Set<string>();
      claves.add(s.sujeto_id);
      porTabla.set(clase.tabla, claves);
      if (TERMINO_ESTADO_VERIFICACION in tipo.fija) determinacion = true;
    }

    for (const [tabla, claves] of porTabla) {
      for (const clave of claves) {
        const fila = await this.fila(tabla, clave);
        if (fila !== null) estado[tabla][clave] = fila;
      }
    }

    if (determinacion) {
      const clase = CLASES_POR_NOMBRE['Identification'];
      const cuadernos = new Set(nuevos.map((s) => s.cuaderno_id));
      for (const fila of await this.filas(clase.tabla)) {
        if (cuadernos.has(fila['cdc:cuadernoID'] as string)) {
          estado[clase.tabla][fila[clase.clave] as string] = fila;
        }
      }
    }
    return estado;
  }

  /** P4: tira la proyección y la vuelve a plegar desde el registro.
   *
   * No es una reparación excepcional. Es lo que hace que la proyección sea una caché y no un
   * dato: cualquier cambio en el pliegue —una regla nueva, un campo derivado— se aplica
   * corriendo esto, sin migración de datos, porque el registro no ha cambiado. */
  async reconstruir(): Promise<void> {
    // SQLite no anida transacciones, y esto se llama desde dentro de la ingesta y también
    // sola. Quién abre la transacción es del que llama, no una adivinanza de aquí.
    await this.bd.transaccion(() => this.reconstruirAqui());
  }

  private async reconstruirAqui(): Promise<void> {
    for (const clase of REGISTRO.clases) await this.bd.correr(`DELETE FROM "${clase.tabla}"`);
    await this.escribir(proyectar(await this.todos()));
    const fila = await this.bd.una('SELECT MAX(hlc) AS m FROM suceso');
    await this.fijarUltimoHlc((fila?.m ?? null) as string | null);
  }

  private async escribir(estado: Proyeccion): Promise<void> {
    for (const [tabla, filas] of Object.entries(estado)) {
      const valores = Object.values(filas);
      if (!valores.length) continue;
      const clase = claseDeTabla(tabla);
      const columnas = persistentes(clase).map((c) => c.columna);
      // Entrecomilladas: `references` y `format` son palabras reservadas, y el DDL generado
      // también las entrecomilla. Los nombres salen del registro, no de la entrada.
      const nombres = columnas.map((c) => `"${c}"`).join(',');
      const hueco = columnas.map(() => '?').join(',');
      await this.bd.correrMuchas(
        `INSERT OR REPLACE INTO "${tabla}" (${nombres}) VALUES (${hueco})`,
        valores.map((f) => Object.values(aColumnas(tabla, f)).map(aSqlite)),
      );
    }
  }

  private async ultimoHlc(): Promise<string | null> {
    const fila = await this.bd.una('SELECT ultimo_hlc FROM proyeccion_meta WHERE id = 1');
    return fila?.ultimo_hlc === undefined || fila.ultimo_hlc === null
      ? null
      : String(fila.ultimo_hlc);
  }

  private async fijarUltimoHlc(hlc: string | null): Promise<void> {
    await this.bd.correr(
      'UPDATE proyeccion_meta SET ultimo_hlc = ?, version = ?, reconstruido_en = ? WHERE id = 1',
      [hlc, VERSION_PROYECCION, ahora()],
    );
  }

  // --- Lectura ------------------------------------------------------------------------

  /** Todo el registro, en orden de HLC. Lo usa la reconstrucción. */
  async todos(): Promise<Suceso[]> {
    return (await this.bd.todas(`SELECT * FROM ${this.fuente} ORDER BY hlc, suceso_id`)).map(sucesoDeFila);
  }

  /** El último `seq` que tengo de ese dispositivo. Es el cursor de sincronización. */
  async cursor(dispositivoId: string): Promise<number> {
    const fila = await this.bd.una(
      'SELECT COALESCE(MAX(seq), 0) AS s FROM suceso WHERE dispositivo_id = ?',
      [dispositivoId],
    );
    return Number(fila?.s ?? 0);
  }

  /** Lo que le falta a otra réplica. Contiguo por construcción del `seq`. */
  async desde(dispositivoId: string, desdeSeq: number, limite = 1000): Promise<Suceso[]> {
    return (
      await this.bd.todas(
        `SELECT * FROM ${this.fuente} WHERE dispositivo_id = ? AND seq > ? ORDER BY seq LIMIT ?`,
        [dispositivoId, desdeSeq, limite],
      )
    ).map(sucesoDeFila);
  }

  async dispositivos(): Promise<string[]> {
    return (
      await this.bd.todas('SELECT DISTINCT dispositivo_id FROM suceso ORDER BY 1')
    ).map((f) => String(f.dispositivo_id));
  }

  async fila(tabla: string, clave: string): Promise<Fila | null> {
    const clase = claseDeTabla(tabla);
    const columna = persistentes(clase).find((c) => c.termino === clase.clave)?.columna;
    const fila = await this.bd.una(`SELECT * FROM "${tabla}" WHERE "${columna}" = ?`, [clave]);
    return fila === undefined ? null : leerFila(clase, fila);
  }

  async filas(tabla: string): Promise<Fila[]> {
    const clase = claseDeTabla(tabla);
    return (await this.bd.todas(`SELECT * FROM "${tabla}"`)).map((f) => leerFila(clase, f));
  }

  /** La proyección materializada, con la forma que devuelve el pliegue. Existe para que una
   * prueba pueda comparar las dos: si difieren, la ida y vuelta por SQLite no es exacta y la
   * reconstrucción daría algo distinto de lo que hay en las tablas. */
  async proyeccion(): Promise<Proyeccion> {
    const salida: Proyeccion = {};
    for (const clase of REGISTRO.clases) {
      salida[clase.tabla] = {};
      for (const fila of await this.filas(clase.tabla)) {
        salida[clase.tabla][fila[clase.clave] as string] = fila;
      }
    }
    return salida;
  }
}

// --- Conversión de tipos --------------------------------------------------------------

/** SQLite no tiene listas ni objetos ni booleanos. Las listas y objetos se guardan con la misma
 * serialización canónica que la carga de un suceso, para que no haya dos formas de escribir el
 * mismo JSON: si aquí se usase `JSON.stringify` a secas, la misma fila tendría un texto u otro
 * según el orden en que se hubiesen puesto las claves. */
function aSqlite(valor: unknown): Valor {
  if (Array.isArray(valor) || (valor !== null && typeof valor === 'object')) {
    return canonicoValor(valor);
  }
  if (typeof valor === 'boolean') return valor ? 1 : 0;
  if (valor === undefined) return null;
  return valor as Valor;
}

/** Reconstruye la fila del pliegue desde las columnas.
 *
 * SQLite no distingue booleano de entero ni guarda listas, así que el tipo lo pone el registro.
 * Sin esto, `proyeccion()` devolvería `0` donde el pliegue tiene `false` y una cadena donde
 * tiene una lista, y las dos proyecciones no serían comparables. */
function leerFila(clase: ClaseRegistro, fila: FilaSql): Fila {
  const salida: Fila = {};
  for (const campo of persistentes(clase) as readonly CampoRegistro[]) {
    const valor = fila[campo.columna];
    if (valor === null || valor === undefined) continue;
    if (campo.tipo === 'json') salida[campo.termino] = JSON.parse(String(valor));
    else if (campo.tipo === 'booleano') salida[campo.termino] = Boolean(valor);
    else if (campo.tipo === 'entero' || campo.tipo === 'real') salida[campo.termino] = Number(valor);
    else salida[campo.termino] = valor;
  }
  return salida;
}

function sucesoDeFila(fila: FilaSql): Suceso {
  return {
    suceso_id: String(fila.suceso_id),
    cuaderno_id: String(fila.cuaderno_id),
    dispositivo_id: String(fila.dispositivo_id),
    hlc: String(fila.hlc),
    seq: Number(fila.seq),
    registrado_en: String(fila.registrado_en),
    tipo: String(fila.tipo),
    tipo_version: Number(fila.tipo_version),
    sujeto_tipo: String(fila.sujeto_tipo),
    sujeto_id: String(fila.sujeto_id),
    carga: String(fila.carga),
    carga_sha256: String(fila.carga_sha256),
    anterior_sha256: fila.anterior_sha256 === null ? null : String(fila.anterior_sha256),
  };
}

function compararHlc(a: Suceso, b: Suceso): number {
  if (a.hlc !== b.hlc) return a.hlc < b.hlc ? -1 : 1;
  return a.suceso_id < b.suceso_id ? -1 : a.suceso_id > b.suceso_id ? 1 : 0;
}

function* trozos<T>(elementos: readonly T[], tamano: number): Generator<T[]> {
  for (let i = 0; i < elementos.length; i += tamano) yield elementos.slice(i, i + tamano);
}

function ahora(): string {
  return new Date().toISOString();
}
