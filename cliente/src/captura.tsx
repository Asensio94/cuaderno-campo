// La hoja de captura: lo que se abre cuando en el monte aparece algo.
//
// Tres reglas, las tres de uso y no de gusto:
//
// 1. Nada de lo que se apunta espera a «Guardar» para estar a salvo. Cada foto, el audio y la
//    nota van al borrador del aparato según llegan (borrador.ts), y la hoja lo dice. Si la
//    pantalla se apaga o Android mata la página, al volver sigue ahí.
// 2. Ningún dato es condición para guardar. Ni la posición, ni la foto, ni saber qué es: se
//    guarda lo que haya y lo demás se pone luego, en casa, con la guía.
// 3. Las tres entradas —foto, audio, nota— y «Guardar» están abajo, al alcance del pulgar.

import { useEffect, useMemo, useRef, useState } from 'react';

import { grabar, hayMicrofono } from './audio.ts';
import type { Grabadora } from './audio.ts';
import {
  describirElementos,
  estaVacio,
  guardarBorrador,
  borrarBorrador,
  posicionParaGuardar,
} from './borrador.ts';
import type { Borrador } from './borrador.ts';
import { anotar, salidaParaApuntar } from './campo.ts';
import { FormularioCaracteres } from './caracteres.tsx';
import type { EstadoGps } from './gps.ts';
import { reintentarGps } from './gps.ts';
import { Aviso, BuscadorTaxon, Contador, Hoja, Icono, Segmentos, hora } from './piezas.tsx';
import { versionArbol } from './taxones.ts';

export type ModoCaptura = 'foto' | 'audio' | 'texto';

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** Una URL de objeto por fichero, revocada cuando el fichero deja de estar. */
function useVistas(fotos: readonly Blob[]): readonly string[] {
  const cache = useRef(new Map<Blob, string>());
  const urls = useMemo(() => {
    const vivos = new Set(fotos);
    for (const [blob, url] of cache.current) {
      if (!vivos.has(blob)) {
        URL.revokeObjectURL(url);
        cache.current.delete(blob);
      }
    }
    return fotos.map((f) => {
      let url = cache.current.get(f);
      if (!url) {
        url = URL.createObjectURL(f);
        cache.current.set(f, url);
      }
      return url;
    });
  }, [fotos]);
  useEffect(
    () => () => {
      for (const url of cache.current.values()) URL.revokeObjectURL(url);
      cache.current.clear();
    },
    [],
  );
  return urls;
}

function AudioDeBorrador({ blob }: { blob: Blob }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return url ? <audio controls preload="metadata" src={url} /> : null;
}

/** La línea de la posición: qué se va a guardar, dicho antes de guardarlo. */
function LineaPosicion({
  gps,
  borrador,
  cambiar,
}: {
  gps: EstadoGps;
  borrador: Borrador;
  cambiar: (conPosicion: boolean) => void;
}) {
  const ahora = gps.clase === 'arreglo' ? gps.posicion : null;
  const p = posicionParaGuardar(borrador, ahora);
  let texto: React.ReactNode;
  let tono = 'flojo';
  if (!borrador.conPosicion) {
    texto = 'Sin lugar: esta observación se guarda sin posición.';
  } else if (p) {
    tono = p.precisionM <= 20 ? 'bien' : 'flojo';
    texto = (
      <>
        <strong>±{p.precisionM.toFixed(0)} m</strong>
        <span className="tenue">
          {ahora ? 'posición de ahora' : `última posición, de las ${hora(p.instante)}`}
        </span>
      </>
    );
  } else if (gps.clase === 'buscando') {
    texto = 'Buscando posición… Puedes guardar ya: si no llega, se guarda sin ella.';
  } else {
    texto = (
      <>
        Sin posición{gps.clase === 'error' ? ` (${gps.motivo})` : ''}: se guarda sin ella y la
        pones después.
      </>
    );
  }
  return (
    <div className={`gps captura ${tono}`}>
      <Icono n="pin" tam={18} />
      <span className="gps-texto">{texto}</span>
      {borrador.conPosicion && !p && gps.clase === 'error' && (
        <button type="button" className="enlace" onClick={reintentarGps}>
          Reintentar
        </button>
      )}
      <button
        type="button"
        className="enlace"
        aria-pressed={!borrador.conPosicion}
        onClick={() => cambiar(!borrador.conPosicion)}
      >
        {borrador.conPosicion ? 'No guardar el lugar' : 'Guardar el lugar'}
      </button>
    </div>
  );
}

export function HojaCaptura({
  inicial,
  modo,
  observador,
  gps,
  hecho,
  cancelar,
}: {
  /** El borrador con el que se abre: nuevo, con las fotos recién hechas, o el recuperado. */
  inicial: Borrador;
  /** Por dónde se entró: el audio empieza a grabar solo y el texto abre con el teclado. */
  modo?: ModoCaptura;
  observador: string;
  gps: EstadoGps;
  /** Guardada: la observación ya está en el registro de este aparato. */
  hecho: (ocurrenciaId: string) => void;
  /** Cerrada sin guardar: lo apuntado se queda como borrador. */
  cancelar: (quedaBorrador: boolean) => void;
}) {
  const [b, setB] = useState<Borrador>(inicial);
  const [local, setLocal] = useState<'vacio' | 'guardando' | 'ok' | 'fallo'>(
    estaVacio(inicial) ? 'vacio' : 'ok',
  );
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const enCurso = useRef(false);
  const nota = useRef<HTMLTextAreaElement>(null);
  const vistas = useVistas(b.fotos);

  // --- El borrador, al aparato -----------------------------------------------------------
  //
  // Las escrituras van en fila: una foto que tarda en escribirse no puede llegar después de la
  // nota que se tecleó más tarde y pisarla con el borrador viejo.
  const cola = useRef<Promise<void>>(Promise.resolve());
  const ultimo = useRef(b);
  ultimo.current = b;
  const cerrada = useRef(false);
  const persistir = (siguiente: Borrador) => {
    setLocal(estaVacio(siguiente) ? 'vacio' : 'guardando');
    cola.current = cola.current
      .then(() => (cerrada.current ? undefined : guardarBorrador(siguiente)))
      .then(
        () => {
          if (ultimo.current === siguiente) setLocal(estaVacio(siguiente) ? 'vacio' : 'ok');
        },
        () => setLocal('fallo'),
      );
  };
  const cambiar = (parche: Partial<Borrador>) => {
    setB((antes) => {
      const siguiente = { ...antes, ...parche };
      ultimo.current = siguiente;
      persistir(siguiente);
      return siguiente;
    });
  };
  // Lo que traía de fuera (las fotos del botón de la salida) aún no está en el aparato.
  useEffect(() => {
    if (!estaVacio(inicial)) persistir(inicial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // La última posición que hubo con la hoja abierta: si al guardar ya no hay arreglo, vale esa.
  // Viaja con el siguiente cambio del borrador; no se escribe el disco con cada arreglo.
  const arreglo = gps.clase === 'arreglo' ? gps.posicion : null;
  useEffect(() => {
    if (arreglo) setB((antes) => ({ ...antes, posicion: arreglo }));
  }, [arreglo]);

  // --- Grabación ---------------------------------------------------------------------------
  const grabadora = useRef<Grabadora | null>(null);
  const [grabando, setGrabando] = useState(false);
  const [segundos, setSegundos] = useState(0);
  const [nivel, setNivel] = useState(0);
  useEffect(() => {
    if (!grabando) return;
    const t = setInterval(() => {
      setSegundos(grabadora.current?.segundos() ?? 0);
      setNivel(grabadora.current?.nivel() ?? 0);
    }, 200);
    return () => clearInterval(t);
  }, [grabando]);
  const parar = async () => {
    const g = grabadora.current;
    if (!g) return;
    grabadora.current = null;
    setGrabando(false);
    try {
      const r = await g.parar();
      cambiar({
        sonido: { blob: r.blob, empezadaEn: r.empezadaEn, segundos: r.segundos, ajustes: r.ajustes },
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const empezar = async () => {
    setError(null);
    if (!hayMicrofono()) {
      setError(
        'Aquí no se graba: este navegador solo da el micrófono en https:// o en localhost. La nota y las fotos se guardan igual.',
      );
      return;
    }
    try {
      const g = await grabar(() => void parar());
      grabadora.current = g;
      setSegundos(0);
      setGrabando(true);
    } catch (e) {
      const texto = e instanceof Error ? e.message : String(e);
      setError(`No se pudo grabar: ${texto}. La nota y las fotos se guardan igual.`);
    }
  };
  // Si la hoja se cierra a media grabación, hay que soltar el micrófono.
  useEffect(
    () => () => {
      void grabadora.current?.descartar();
      grabadora.current = null;
    },
    [],
  );

  useEffect(() => {
    if (modo === 'audio' && !inicial.sonido) void empezar();
    if (modo === 'texto') nota.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // --- Guardar -----------------------------------------------------------------------------
  const guardar = async () => {
    // El estado de React tarda un pintado en desactivar el botón; dos toques seguidos caben en
    // ese hueco. La referencia los cierra, y `anotar` además es idempotente por identificador.
    if (enCurso.current) return;
    enCurso.current = true;
    setGuardando(true);
    setError(null);
    try {
      if (grabadora.current) await parar();
      const actual = ultimo.current;
      const posicion = posicionParaGuardar(actual, arreglo);
      const id = await anotar({
        id: actual.id,
        salidaId: await salidaParaApuntar(),
        observador,
        capturadoEn: actual.capturadoEn,
        posicion: posicion ?? undefined,
        comentario: actual.comentario.trim() || undefined,
        cuantos: actual.cuantos ?? undefined,
        caracteres: actual.caracteres,
        fotos: actual.fotos,
        sonido: actual.sonido
          ? {
              blob: actual.sonido.blob,
              empezadaEn: actual.sonido.empezadaEn,
              ajustes: actual.sonido.ajustes,
            }
          : undefined,
        hipotesis: actual.eleccion
          ? {
              nombre: actual.eleccion.nombre,
              taxon: actual.eleccion.taxon,
              versionArbol: actual.eleccion.taxon ? versionArbol() : undefined,
              aceptar: actual.eleccion.taxon !== undefined,
            }
          : undefined,
        sensibilidad: actual.sensibilidad,
      });
      // Solo cuando la observación está en el registro se suelta el borrador.
      cerrada.current = true;
      await cola.current.catch(() => undefined);
      await borrarBorrador();
      hecho(id);
    } catch (e) {
      enCurso.current = false;
      setGuardando(false);
      const texto = e instanceof Error ? e.message : String(e);
      setError(
        /quota|espacio|storage/i.test(texto)
          ? 'No queda sitio en el aparato y no se ha podido guardar. Lo apuntado sigue aquí: libera espacio y vuelve a pulsar Guardar.'
          : `No se ha podido guardar (${texto}). Lo apuntado sigue aquí; vuelve a intentarlo.`,
      );
    }
  };

  const anadirFotos = (lista: FileList | null) => {
    const nuevas = [...(lista ?? [])].filter((f) => f.size > 0);
    if (nuevas.length > 0) cambiar({ fotos: [...ultimo.current.fotos, ...nuevas] });
  };

  const resumen = describirElementos(b);
  const estado =
    local === 'fallo' ? (
      <p className="estado-local mal" role="alert">
        <Icono n="aviso" tam={18} />
        El aparato no deja guardar el borrador (¿sin sitio?). No cierres esta pantalla hasta
        pulsar Guardar.
      </p>
    ) : grabando ? (
      <p className="estado-local" role="status">
        Grabando. El audio entra en el borrador al parar; «Guardar» también lo para.
      </p>
    ) : local === 'vacio' ? (
      <p className="estado-local" role="status">
        Haz una foto, graba o escribe. No hace falta saber qué es.
      </p>
    ) : (
      <p className="estado-local bien" role="status">
        <Icono n="ok" tam={18} />
        {local === 'guardando' ? 'Guardando el borrador…' : 'Borrador guardado en este aparato'}
        {resumen && <span className="tenue"> · {resumen}</span>}
      </p>
    );

  return (
    <Hoja
      titulo="Nueva observación"
      cerrar={() => {
        cerrada.current = false;
        void cola.current.finally(() => cancelar(!estaVacio(ultimo.current)));
      }}
      pie={
        <>
          {error !== null && <Aviso tono="mal">{error}</Aviso>}
          <nav className="pulgar" aria-label="Apuntar">
            <label className="pulgar-boton">
              <Icono n="camara" tam={26} />
              <span>Foto</span>
              <input
                type="file"
                accept="image/*"
                capture="environment"
                data-captura="camara"
                onChange={(e) => {
                  anadirFotos(e.target.files);
                  e.target.value = '';
                }}
              />
            </label>
            {grabando ? (
              <button type="button" className="pulgar-boton grabando" onClick={() => void parar()}>
                <span className="punto" aria-hidden="true" />
                <span>
                  Grabando {mmss(segundos)}
                  <small>Toca para parar</small>
                </span>
              </button>
            ) : (
              <button
                type="button"
                className="pulgar-boton"
                onClick={() => void empezar()}
                disabled={b.sonido !== null || guardando}
              >
                <Icono n="micro" tam={26} />
                <span>{b.sonido ? 'Audio hecho' : 'Audio'}</span>
              </button>
            )}
            <button
              type="button"
              className="pulgar-boton principal"
              onClick={() => void guardar()}
              disabled={guardando || (estaVacio(b) && !grabando)}
            >
              <Icono n="ok" tam={26} />
              <span>{guardando ? 'Guardando…' : 'Guardar'}</span>
            </button>
          </nav>
        </>
      }
    >
      <p className="captura-hora tenue">
        {hora(b.capturadoEn)} · empezada a apuntar
      </p>
      {estado}
      <LineaPosicion gps={gps} borrador={b} cambiar={(conPosicion) => cambiar({ conPosicion })} />

      {grabando && (
        <div className="nivel-grabacion" aria-hidden="true">
          <span style={{ width: `${Math.min(100, Math.round(nivel * 300))}%` }} />
        </div>
      )}

      {b.fotos.length > 0 && (
        <ul className="tira-fotos" aria-label="Fotos de esta observación">
          {vistas.map((url, i) => (
            <li key={url}>
              <img src={url} alt={`Foto ${i + 1} de ${b.fotos.length}`} />
              <button
                type="button"
                className="icono quitar"
                aria-label={`Quitar la foto ${i + 1}`}
                onClick={() => cambiar({ fotos: b.fotos.filter((_, k) => k !== i) })}
              >
                <Icono n="cerrar" tam={18} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <label className="enlace de-galeria">
        Añadir fotos ya hechas
        <input
          type="file"
          accept="image/*"
          multiple
          hidden
          data-captura="galeria"
          onChange={(e) => {
            anadirFotos(e.target.files);
            e.target.value = '';
          }}
        />
      </label>

      {b.sonido && (
        <div className="audio-borrador">
          <AudioDeBorrador blob={b.sonido.blob} />
          <button
            type="button"
            className="icono"
            aria-label="Quitar el audio"
            onClick={() => cambiar({ sonido: null })}
          >
            <Icono n="cerrar" tam={18} />
          </button>
        </div>
      )}

      <label>
        <span>Nota</span>
        <textarea
          ref={nota}
          value={b.comentario}
          onChange={(e) => cambiar({ comentario: e.target.value })}
          rows={3}
          placeholder="Lo que ves, sin identificar todavía"
        />
      </label>

      <details className="plegable" open={b.eleccion !== null}>
        <summary>
          ¿Qué crees que es? <span className="tenue">Opcional</span>
        </summary>
        <BuscadorTaxon valor={b.eleccion} cambiar={(eleccion) => cambiar({ eleccion })} />
        <small>
          Una hipótesis no es una determinación: puedes dejarla sin identificar y volver con la
          guía.
        </small>
      </details>

      <details
        className="plegable"
        open={b.cuantos !== null || Object.keys(b.caracteres).length > 0 || b.sensibilidad !== 'publico'}
      >
        <summary>
          Más datos <span className="tenue">cuántos, caracteres, posición pública</span>
        </summary>
        <div className="campo">
          <span>Cuántos</span>
          <Contador valor={b.cuantos} cambiar={(cuantos) => cambiar({ cuantos })} />
        </div>
        <FormularioCaracteres valor={b.caracteres} cambiar={(caracteres) => cambiar({ caracteres })} />
        <div className="campo">
          <span>Posición pública</span>
          <Segmentos valor={b.sensibilidad} cambiar={(sensibilidad) => cambiar({ sensibilidad })} />
          <small>
            Solo afecta a lo que sale de este aparato (exportar, sincronizar). Aquí la coordenada
            se guarda tal cual.
          </small>
        </div>
      </details>
    </Hoja>
  );
}

/** El aviso de que hay una observación a medias, en el inicio y en la salida. */
export function AvisoBorrador({
  borrador,
  seguir,
  descartar,
}: {
  borrador: Borrador;
  seguir: () => void;
  descartar: () => void;
}) {
  const [confirmando, setConfirmando] = useState(false);
  return (
    <div className="aviso-borrador" role="status">
      <p>
        <strong>Tienes una observación a medias</strong>
        <span className="tenue">
          {' '}
          de las {hora(borrador.capturadoEn)}
          {describirElementos(borrador) ? ` · ${describirElementos(borrador)}` : ''}
        </span>
      </p>
      {confirmando ? (
        <div className="botones">
          <button type="button" className="secundario compacto" onClick={() => setConfirmando(false)}>
            No, conservarla
          </button>
          <button type="button" className="peligro compacto" onClick={descartar}>
            Sí, descartarla
          </button>
        </div>
      ) : (
        <div className="botones">
          <button type="button" className="fantasma compacto" onClick={() => setConfirmando(true)}>
            Descartar
          </button>
          <button type="button" className="primario compacto" onClick={seguir}>
            Seguir con ella
          </button>
        </div>
      )}
    </div>
  );
}
