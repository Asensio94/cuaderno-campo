// El lado de acá del trabajador: una llamada por método, y las promesas resueltas por id.
//
// La interfaz nunca toca SQLite. Todo lo que sabe del registro entra y sale por aquí.
//
// `conectar` da un almacén por nombre, y cada nombre es una base distinta en OPFS. Son dos: el
// cuaderno de verdad y el de la prueba de conformidad. Compartir base sería meter el corpus de
// pruebas —treinta y cinco sucesos de dos dispositivos inventados— en el registro añadido del
// que van a salir los datos reales, y de un registro añadido no se quita nada.

import type { Peticion, Respuesta } from './worker.ts';
import type { Informe } from '../../../nucleo/registro-ts/almacen.ts';
import type { Fila, Proyeccion } from '../../../nucleo/registro-ts/pliegue.ts';
import type { Suceso } from '../../../nucleo/registro-ts/suceso.ts';
import type { ConsultaSerie, PuntoSerie, Taxon } from '../../../nucleo/registro-ts/taxones.ts';

export class ErrorAlmacenRemoto extends Error {}

export interface Escrito {
  readonly suceso: Suceso;
  readonly informe: Informe;
}

export interface AlmacenRemoto {
  /** Escribe un suceso y lo añade, en un solo paso y dentro del trabajador (ver worker.ts). */
  escribir(
    cuadernoId: string,
    dispositivoId: string,
    tipo: string,
    sujetoId: string,
    carga: Record<string, unknown>,
  ): Promise<Escrito>;
  anadir(sucesos: readonly Suceso[], opciones?: { verificar?: boolean; procedencia?: Readonly<Record<string, string>> }): Promise<Informe>;
  reconstruir(): Promise<void>;
  proyeccion(): Promise<Proyeccion>;
  todos(): Promise<Suceso[]>;
  apartados(): Promise<{ suceso_id: string; carga: string; carga_sha256: string; motivo: string }[]>;
  guardarApartados(lista: readonly { suceso_id: string; carga: string; carga_sha256: string; motivo: string }[]): Promise<number>;
  porRevisar(declaraciones: readonly { suceso_id: string; original_sha256: string; carga_sha256: string }[]): Promise<string[]>;
  filas(tabla: string): Promise<Fila[]>;
  fila(tabla: string, clave: string): Promise<Fila | null>;
  cursor(dispositivoId: string): Promise<number>;
  desde(dispositivoId: string, seq: number, limite?: number): Promise<Suceso[]>;
  dispositivos(): Promise<string[]>;
  /** Pide a cualquier otra pestaña o ventana que tenga este cuaderno abierto que lo suelte. */
  pedirRelevo(): void;
  /** Avisa cuando esta pestaña ha soltado el cuaderno porque otra lo ha pedido. Devuelve cómo
   * dejar de escuchar. */
  alCeder(aviso: () => void): () => void;
  /** El árbol local de taxones y las series (nucleo/registro-ts/taxones.ts). */
  versionTaxones(): Promise<string | null>;
  cargarTaxones(tsv: string, version: string): Promise<number>;
  buscarTaxones(texto: string, limite?: number): Promise<Taxon[]>;
  taxon(key: number): Promise<Taxon | null>;
  serie(consulta: ConsultaSerie): Promise<PuntoSerie[]>;
}

export function conectar(nombre: string): AlmacenRemoto {
  let siguienteId = 1;
  const pendientes = new Map<number, { ok: (v: unknown) => void; falla: (e: Error) => void }>();

  // El nombre del trabajador es el del cuaderno: el trabajador lo lee de `self.name` y con él
  // decide su directorio de OPFS. Así no hace falta un mensaje de apertura que hubiera que
  // mandar antes que ningún otro, con el riesgo de que alguna vez no se mandase.
  const trabajador = new Worker(new URL('./worker.ts', import.meta.url), {
    type: 'module',
    name: nombre,
  });

  trabajador.addEventListener('message', (suceso: MessageEvent<Respuesta>) => {
    const { id, valor, error } = suceso.data;
    const pendiente = pendientes.get(id);
    if (!pendiente) return;
    pendientes.delete(id);
    if (error === undefined) pendiente.ok(valor);
    else pendiente.falla(new ErrorAlmacenRemoto(error));
  });

  // --- Relevo entre pestañas ---------------------------------------------------------------
  // El almacén toma sus ficheros en exclusiva: dos pestañas (o la aplicación instalada y una
  // pestaña de Chrome, que en Android comparten almacén) no pueden tenerlo a la vez. Antes, la
  // segunda se quedaba en «El cuaderno no abre» y había que encontrar y cerrar la primera, que
  // en un teléfono puede estar escondida en segundo plano. Ahora la que se abre pide el relevo
  // y la que ya estaba lo suelta: deja acabar lo que tenía encolado, cierra su trabajador (eso
  // libera los ficheros) y lo dice en pantalla. Manda la última que se abre, que es la que la
  // persona tiene delante.
  // Solo en una página: fuera de ella (las pruebas en Node) no hay otra pestaña a la que pedir nada.
  const enPagina = typeof document !== 'undefined';
  const canal = enPagina && typeof BroadcastChannel === 'function' ? new BroadcastChannel(`cdc-almacen-${nombre}`) : null;
  let cedido = false;
  const avisos = new Set<() => void>();
  const MOTIVO_CEDIDO = 'el cuaderno se ha abierto en otra pestaña o ventana';

  function pedirRelevo(): void {
    canal?.postMessage({ tipo: 'relevo' });
  }

  canal?.addEventListener('message', (suceso: MessageEvent<{ tipo?: string }>) => {
    if (suceso.data?.tipo !== 'relevo' || cedido) return;
    cedido = true;
    // Lo encolado termina antes (las peticiones van de una en una y `vaciar` es la última);
    // si el trabajador no contesta en tres segundos, se cierra igual: una transacción a medias
    // la deshace SQLite al abrir.
    const soltar = () => {
      trabajador.terminate();
      const error = new ErrorAlmacenRemoto(MOTIVO_CEDIDO);
      for (const [id, pendiente] of pendientes) {
        pendientes.delete(id);
        pendiente.falla(error);
      }
      for (const aviso of avisos) aviso();
    };
    const limite = new Promise<void>((r) => setTimeout(r, 3000));
    void Promise.race([llamarYa('vaciar').catch(() => undefined), limite]).then(soltar);
  });

  // Una página que el navegador precarga sin enseñarla no le quita el cuaderno a la que sí se ve.
  if (enPagina) {
    const precargando = (document as Document & { prerendering?: boolean }).prerendering === true;
    if (precargando) document.addEventListener('prerenderingchange', pedirRelevo, { once: true });
    else pedirRelevo();
  }

  function llamarYa<T>(metodo: string, ...args: unknown[]): Promise<T> {
    const id = siguienteId++;
    return new Promise<T>((resolver, rechazar) => {
      pendientes.set(id, { ok: resolver as (v: unknown) => void, falla: rechazar });
      trabajador.postMessage({ id, metodo, args } satisfies Peticion);
    });
  }

  trabajador.addEventListener('error', (suceso) => {
    // Si el trabajador se cae, todo lo pendiente se queda colgado para siempre. Mejor que la
    // interfaz se entere: en campo, un botón que no responde y no dice nada es lo peor.
    const error = new ErrorAlmacenRemoto(`el almacén se cayó: ${suceso.message}`);
    for (const [id, pendiente] of pendientes) {
      pendientes.delete(id);
      pendiente.falla(error);
    }
  });

  function llamar<T>(metodo: string, ...args: unknown[]): Promise<T> {
    if (cedido) return Promise.reject(new ErrorAlmacenRemoto(MOTIVO_CEDIDO));
    return llamarYa<T>(metodo, ...args);
  }

  return {
    escribir: (cuadernoId, dispositivoId, tipo, sujetoId, carga) =>
      llamar('escribir', cuadernoId, dispositivoId, tipo, sujetoId, carga),
    anadir: (sucesos, opciones) => llamar('anadir', sucesos, opciones),
    reconstruir: () => llamar('reconstruir'),
    proyeccion: () => llamar('proyeccion'),
    todos: () => llamar('todos'),
    apartados: () => llamar('apartados'),
    porRevisar: (declaraciones) => llamar('porRevisar', declaraciones),
    guardarApartados: (lista) => llamar('guardarApartados', lista),
    filas: (tabla) => llamar('filas', tabla),
    fila: (tabla, clave) => llamar('fila', tabla, clave),
    cursor: (dispositivoId) => llamar('cursor', dispositivoId),
    desde: (dispositivoId, seq, limite) => llamar('desde', dispositivoId, seq, limite),
    dispositivos: () => llamar('dispositivos'),
    pedirRelevo,
    alCeder: (aviso) => {
      avisos.add(aviso);
      return () => avisos.delete(aviso);
    },
    versionTaxones: () => llamar('versionTaxones'),
    cargarTaxones: (tsv, version) => llamar('cargarTaxones', tsv, version),
    buscarTaxones: (texto, limite) => llamar('buscarTaxones', texto, limite),
    taxon: (key) => llamar('taxon', key),
    serie: (consulta) => llamar('serie', consulta),
  };
}

/** ¿El almacén no abre porque el cuaderno ya está abierto en otro sitio?
 *
 * `AccessHandlePoolVFS` pide `createSyncAccessHandle` sobre sus ficheros y los toma en
 * exclusiva; una segunda pestaña del mismo origen se estrella al abrir. Es el precio, aceptado
 * en el ADR, de tener SQLite síncrono sobre OPFS. Lo que no es aceptable es que la interfaz se
 * quede en «abriendo el cuaderno…» para siempre sin decir por qué. */
export function esOtraPestana(error: unknown): boolean {
  const mensaje = error instanceof Error ? error.message : String(error);
  return /Access Handle|createSyncAccessHandle|NoModificationAllowed/i.test(mensaje);
}

/** Identificador de entidad: v4, no v7 (ver `nuevoId` del escritor). */
export const nuevoId = (): string => crypto.randomUUID();
