// La captura y la consulta. Siete pantallas: alta, inicio, salida, observación, nota,
// detalle y series.
//
// Criterios, que aquí no son de gusto sino de uso: una sola acción principal por pantalla, y
// abajo, donde llega el pulgar; botones de 52 px porque se toca con guantes o con la mano
// mojada; el estado del GPS siempre visible mientras hay salida abierta; nada que dependa de la
// red; y ninguna confirmación del navegador (`prompt`, `confirm`), que en Android salen a medio
// tamaño y a veces detrás del teclado. Lo que hay que confirmar se confirma en la propia pantalla.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { esOtraPestana } from './almacen/cliente.ts';
import { grabar, hayMicrofono } from './audio.ts';
import type { Grabacion, Grabadora } from './audio.ts';
import {
  almacen,
  SENSIBILIDADES,
  aceptarIdentificacion,
  anotar,
  adjuntarMedio,
  anotarNota,
  revisarNota,
  asegurarPersistencia,
  cerrarSalida,
  declararCuaderno,
  dispositivoId,
  enmendarOcurrencia,
  estado,
  fijarSensibilidad,
  limpiarCaracteres,
  iniciarSalida,
  lugares,
  proponerIdentificacion,
  rechazarIdentificacion,
  retractarOcurrencia,
} from './campo.ts';
import type {
  EstadoCampo,
  Identificacion,
  Lugar,
  Nota,
  Observacion,
  PropiedadesDinamicas,
  Sensibilidad,
} from './campo.ts';
import { FormularioCaracteres, ResumenCaracteres, gruposApuntados } from './caracteres.tsx';
import { actualizarAhora, useVersion } from './actualizar.ts';
import { exportarCopia, importarCopia } from './copia.ts';
import { describirDescartes, describirDivergencias } from './rescate.ts';
import type { Restaurada } from './copia.ts';
import { useGps } from './gps.ts';
import type { EstadoGps } from './gps.ts';
import { useInstalacion } from './instalar.ts';
import type { Instalacion } from './instalar.ts';
import {
  Aviso,
  BuscadorTaxon,
  ContextoPublico,
  Curvas,
  Gps,
  Hoja,
  Icono,
  Petirrojo,
  SiteFooter,
  dia,
  hora,
  inicioDe,
  plural,
  porcentaje,
} from './piezas.tsx';
import type { Eleccion } from './piezas.tsx';
import { PanelBirdnet } from './birdnet/panel.tsx';
import { PantallaNube, resumenSinc, useEstadoSinc } from './pantalla-nube.tsx';
import { alRecibir, arrancar as arrancarSinc, avisarDeCambio, medioVisible, traerOriginal } from './sinc/servicio.ts';
import { configuracion as configuracionNube, vinculo as vinculoNube } from './sinc/sesion.ts';
import * as mudanza from './mudanza.ts';
import { describir as describirComprobacion } from './mudanza-logica.ts';
import { PanelImagen } from './imagen/panel.tsx';
import { PantallaMapa } from './pantalla-mapa.tsx';
import type { PuntoMapa } from './pantalla-mapa.tsx';
import { PantallaFicha } from './pantalla-ficha.tsx';
import { PantallaModelos } from './pantalla-modelos.tsx';
import { PantallaSeries } from './pantalla-series.tsx';
import type { SemillaSerie } from './pantalla-series.tsx';
import { asegurarTaxones, versionArbol } from './taxones.ts';

const ETIQUETA: Record<Sensibilidad, string> = {
  publico: 'Pública',
  difuso_1km: 'Difusa 1 km',
  difuso_10km: 'Difusa 10 km',
  retenido: 'Retenida',
};

/** Una URL de objeto para un medio, revocada al desmontar o al cambiar de hash. Lo mejor que
 * haya en el aparato: el fichero propio, el original bajado de la nube o su miniatura
 * (sinc/servicio.ts). `origen` dice cuál, para ofrecer traer el original. */
function useMedio(hash: string, version = 0): { url: string | null; origen: 'local' | 'nube' | 'mini' | null } {
  const [medio, setMedio] = useState<{ url: string | null; origen: 'local' | 'nube' | 'mini' | null }>({ url: null, origen: null });
  useEffect(() => {
    let vivo = true;
    let actual: string | null = null;
    void medioVisible(hash).then((m) => {
      if (!vivo) return;
      actual = m ? URL.createObjectURL(m.fichero) : null;
      setMedio({ url: actual, origen: m?.origen ?? null });
    });
    return () => {
      vivo = false;
      if (actual) URL.revokeObjectURL(actual);
    };
  }, [hash, version]);
  return medio;
}

function useUrlMedio(hash: string): string | null {
  return useMedio(hash).url;
}

function Miniatura({ hash, grande = false }: { hash: string; grande?: boolean }) {
  const url = useUrlMedio(hash);
  const clase = grande ? 'foto grande' : 'foto';
  return url ? <img className={clase} src={url} alt="" /> : <span className={`${clase} vacia`} />;
}

/** La foto en el detalle. En el ordenador lo que hay al principio es la miniatura: el original
 * se trae al pedirlo, que es cuando se va a mirar con la guía al lado. */
function FotoGrande({ hash }: { hash: string }) {
  const [version, setVersion] = useState(0);
  const [trayendo, setTrayendo] = useState(false);
  const { url, origen } = useMedio(hash, version);
  return (
    <figure className="foto-grande">
      {url ? (
        <a href={url} target="_blank" rel="noopener noreferrer">
          <img className="foto grande" src={url} alt="Foto de la observación" />
        </a>
      ) : (
        <span className="foto grande vacia" />
      )}
      {(origen === 'mini' || origen === null) && configuracionNube() && (
        <figcaption>
          <button
            type="button"
            className="enlace"
            disabled={trayendo}
            onClick={() => {
              setTrayendo(true);
              void traerOriginal(hash).finally(() => {
                setTrayendo(false);
                setVersion((n) => n + 1);
              });
            }}
          >
            {trayendo ? 'Trayendo…' : origen === 'mini' ? 'Miniatura. Traer la foto entera' : 'La foto no está en este aparato. Traerla'}
          </button>
        </figcaption>
      )}
    </figure>
  );
}

function Sonido({ hash }: { hash: string }) {
  const [version, setVersion] = useState(0);
  const { url } = useMedio(hash, version);
  if (url) return <audio controls preload="metadata" src={url} />;
  if (!configuracionNube()) return null;
  return (
    <button type="button" className="enlace" onClick={() => void traerOriginal(hash).then(() => setVersion((n) => n + 1))}>
      El audio no está en este aparato. Traerlo
    </button>
  );
}

const mmss = (s: number) =>
  `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** Grabar un sonido en la hoja de observación: parado, grabando o hecho. La grabación no se
 * guarda hasta que se guarda la observación; si se cierra la hoja, se pierde, como la foto. */
function Grabador({
  sonido,
  cambiar,
}: {
  sonido: Grabacion | null;
  cambiar: (g: Grabacion | null) => void;
}) {
  const grabadora = useRef<Grabadora | null>(null);
  const [grabando, setGrabando] = useState(false);
  const [segundos, setSegundos] = useState(0);
  const [nivel, setNivel] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!grabando) return;
    const t = setInterval(() => {
      setSegundos(grabadora.current?.segundos() ?? 0);
      setNivel(grabadora.current?.nivel() ?? 0);
    }, 200);
    return () => clearInterval(t);
  }, [grabando]);

  useEffect(() => {
    if (!sonido) {
      setUrl(null);
      return;
    }
    const u = URL.createObjectURL(sonido.blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [sonido]);

  // Si la hoja se cierra a media grabación, hay que soltar el micrófono.
  useEffect(
    () => () => {
      void grabadora.current?.descartar();
      grabadora.current = null;
    },
    [],
  );

  const parar = async () => {
    const g = grabadora.current;
    if (!g) return;
    grabadora.current = null;
    setGrabando(false);
    try {
      cambiar(await g.parar());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const empezar = async () => {
    setError(null);
    try {
      const g = await grabar(() => void parar());
      grabadora.current = g;
      setSegundos(0);
      setGrabando(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  // Sin `mediaDevices` el botón no puede hacer nada, pero esfumarse sin decirlo es el fallo del
  // mapa mudo otra vez: parece que el cuaderno no graba, y lo que pasa es que el navegador no da
  // micrófono fuera de un contexto seguro. Vale la pena el aviso aunque casi nadie lo vea.
  if (!hayMicrofono())
    return (
      <div className="grabador">
        <Aviso tono="flojo">
          Aquí no se graba: este navegador solo da el micrófono en un contexto seguro,{' '}
          <code>https://</code> o <code>localhost</code>. Instalado desde la dirección de siempre,
          sí.
        </Aviso>
      </div>
    );

  return (
    <div className="grabador">
      {grabando ? (
        <div className="grabando">
          <span className="punto" />
          <span className="tiempo">{mmss(segundos)}</span>
          <span className="nivel">
            <span style={{ width: `${Math.min(100, Math.round(nivel * 300))}%` }} />
          </span>
          <button type="button" className="secundario compacto" onClick={() => void parar()}>
            <Icono n="parar" tam={18} />
            Parar
          </button>
        </div>
      ) : sonido ? (
        <div className="hecho">
          {url && <audio controls preload="metadata" src={url} />}
          <button
            type="button"
            className="icono"
            onClick={() => cambiar(null)}
            aria-label="Quitar el sonido"
          >
            <Icono n="cerrar" tam={18} />
          </button>
        </div>
      ) : (
        <button type="button" className="secundario" onClick={() => void empezar()}>
          <Icono n="micro" tam={20} />
          Grabar sonido
        </button>
      )}
      {error !== null && <Aviso tono="mal">{error}</Aviso>}
    </div>
  );
}

/** Las hipótesis de una observación, de modelos y de personas, con aceptar y rechazar; y la
 * entrada de una determinación nueva. La confianza del modelo se muestra tal cual (ADR §1.6). */
function Hipotesis({
  o,
  observador,
  hecho,
}: {
  o: Observacion;
  observador: string;
  hecho: () => void;
}) {
  const [nueva, setNueva] = useState(false);
  const [eleccion, setEleccion] = useState<Eleccion | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const correr = (p: Promise<unknown>) => {
    setOcupado(true);
    void p.then(
      () => {
        setOcupado(false);
        setNueva(false);
        setEleccion(null);
        hecho();
      },
      () => setOcupado(false),
    );
  };

  // Determinar es elegir del árbol; escribir un texto libre es proponer. Un literal sin taxón
  // aceptado sería una determinación que no se puede exportar como tal (restricción 3): entra
  // como hipótesis y se acepta con el botón de aceptar, que es un acto aparte y visible.
  const conTaxon = eleccion?.taxon !== undefined;
  const determinar = () => {
    if (!eleccion) return;
    correr(
      proponerIdentificacion(observador, {
        ocurrenciaId: o.id,
        nombre: eleccion.nombre,
        taxon: eleccion.taxon,
        versionArbol: eleccion.taxon ? versionArbol() : undefined,
        aceptar: conTaxon,
      }),
    );
  };

  const quien = (i: Identificacion) =>
    i.modeloVersion ? `${i.por} ${i.modeloVersion} · ${porcentaje(i.confianza)}` : i.por;

  return (
    <section className="hipotesis">
      <div className="campo">
        <span>Identificación</span>
        {o.identificaciones.length === 0 && !nueva && (
          <p className="tenue">Sin determinar. Sale como «unidentified» en la exportación.</p>
        )}
        {o.identificaciones.length > 0 && (
          <ul>
            {o.identificaciones.map((i) => (
              <li key={i.id} className={`hipotesis-fila ${i.estado}`}>
                <span className="hipotesis-texto">
                  <strong>
                    {i.calificador && `${i.calificador} `}
                    <i>{i.cientifico ?? i.literal}</i>
                  </strong>
                  {i.cientifico && i.literal !== i.cientifico && (
                    <span className="tenue">{i.literal}</span>
                  )}
                  <span className="tenue menudo">{quien(i)}</span>
                </span>
                {i.estado === 'rejected' ? (
                  <span className="etiqueta mal">Rechazada</span>
                ) : (
                  <span className="botones compactos">
                    {i.estado === 'accepted' && <span className="etiqueta bien">Aceptada</span>}
                    <button
                      type="button"
                      className="icono"
                      disabled={ocupado || o.retractada}
                      onClick={() => correr(rechazarIdentificacion(i.id))}
                      aria-label="Rechazar"
                    >
                      <Icono n="cerrar" tam={18} />
                    </button>
                    {i.estado !== 'accepted' && (
                      <button
                        type="button"
                        className="icono"
                        disabled={ocupado || o.retractada}
                        onClick={() => correr(aceptarIdentificacion(i.id))}
                        aria-label="Aceptar"
                      >
                        <Icono n="ok" tam={18} />
                      </button>
                    )}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
        {nueva ? (
          <>
            <BuscadorTaxon valor={eleccion} cambiar={setEleccion} autoFocus />
            <div className="botones">
              <button type="button" className="secundario" onClick={() => setNueva(false)}>
                Volver
              </button>
              <button
                type="button"
                className="primario"
                disabled={!eleccion || ocupado}
                onClick={determinar}
              >
                <Icono n="etiqueta" tam={18} />
                {conTaxon ? 'Determinar' : 'Proponer'}
              </button>
            </div>
          </>
        ) : (
          !o.retractada && (
            <button
              type="button"
              className="secundario compacto"
              onClick={() => setNueva(true)}
            >
              <Icono n="etiqueta" tam={18} />
              {o.determinacion ? 'Otra determinación' : 'Determinar'}
            </button>
          )
        )}
      </div>
    </section>
  );
}

// --- Copia de seguridad -----------------------------------------------------------------

const tamano = (bytes: number) =>
  bytes < 1_000_000
    ? `${Math.max(1, Math.round(bytes / 1000))} KB`
    : `${(bytes / 1_000_000).toFixed(bytes < 10_000_000 ? 1 : 0)} MB`;

function describirRestauracion(r: Restaurada): string {
  const partes = [
    `${plural(r.sucesosNuevos, 'suceso nuevo', 'sucesos nuevos')}` +
      (r.sucesosRepetidos ? ` (${r.sucesosRepetidos} ya estaban)` : ''),
  ];
  if (r.sucesosRecuperados) {
    partes.push(
      `${plural(r.sucesosRecuperados, 'apunte recupera', 'apuntes recuperan')} la posición exacta o los datos de la foto que la nube no guarda`,
    );
  }
  if (r.sucesosApartados) {
    partes.push(
      `${plural(r.sucesosApartados, 'apunte apartado', 'apuntes apartados')} para revisar: traían una posición o unos datos de foto que no se pueden acreditar como los originales, y se ha dejado lo que había`,
    );
  }
  if (r.mediosGuardados || r.mediosYaEstaban) {
    partes.push(
      `${plural(r.mediosGuardados, 'medio guardado', 'medios guardados')}` +
        (r.mediosYaEstaban ? ` (${r.mediosYaEstaban} ya estaban)` : ''),
    );
  }
  if (r.mediosCorruptos) {
    partes.push(`${plural(r.mediosCorruptos, 'medio dañado', 'medios dañados')} sin guardar`);
  }
  const cuaderno = {
    este: '',
    adoptado: ' Este aparato es ahora un dispositivo de ese cuaderno.',
    otro: ' Son de otro cuaderno: quedan en el registro pero no se muestran.',
    varios: ' La copia traía varios cuadernos.',
    ninguno: '',
  }[r.cuaderno];
  return `Restaurados ${partes.join(', ')}.${cuaderno}${describirDescartes(r.descartes)}${describirDivergencias(r.divergencias)}`;
}

/** El botón de restaurar con su selector de fichero escondido. Sirve en el alta —un teléfono
 * nuevo o reinstalado— y en el inicio. */
function Restaurador({
  className,
  hecho,
  fallo,
  children,
}: {
  className: string;
  hecho: (r: Restaurada) => void;
  fallo: (mensaje: string) => void;
  children: React.ReactNode;
}) {
  const entrada = useRef<HTMLInputElement>(null);
  const [ocupado, setOcupado] = useState(false);
  return (
    <>
      <button
        type="button"
        className={className}
        disabled={ocupado}
        onClick={() => entrada.current?.click()}
      >
        {children}
      </button>
      <input
        ref={entrada}
        type="file"
        accept=".zip,.jsonl,application/zip,application/x-ndjson"
        hidden
        onChange={(e) => {
          const fichero = e.target.files?.[0];
          e.target.value = '';
          if (!fichero) return;
          setOcupado(true);
          importarCopia(fichero)
            .then(hecho, (error: unknown) =>
              fallo(error instanceof Error ? error.message : String(error)),
            )
            .finally(() => setOcupado(false));
        }}
      />
    </>
  );
}

function CopiaSeguridad({ nombre, recargar }: { nombre: string; recargar: () => void }) {
  const [ocupado, setOcupado] = useState(false);
  const [mensaje, setMensaje] = useState<{ tono: 'bien' | 'mal' | 'flojo'; texto: string } | null>(
    null,
  );

  const guardar = () => {
    setOcupado(true);
    setMensaje(null);
    exportarCopia(nombre)
      .then((r) => {
        if (r.destino === 'cancelada') return;
        const faltan = r.faltantes ? ` Faltaban ${r.faltantes} medios en este aparato.` : '';
        setMensaje({
          tono: r.faltantes ? 'flojo' : 'bien',
          texto:
            `${r.nombre} · ${tamano(r.bytes)} · ${plural(r.sucesos, 'suceso', 'sucesos')} y ` +
            `${plural(r.medios, 'medio', 'medios')}` +
            (r.destino === 'descargada' ? ', en Descargas.' : '.') +
            faltan,
        });
      })
      .catch((error: unknown) =>
        setMensaje({ tono: 'mal', texto: error instanceof Error ? error.message : String(error) }),
      )
      .finally(() => setOcupado(false));
  };

  return (
    <section className="lista copia">
      <h2>Copia de seguridad</h2>
      <p className="tenue">
        El registro entero con sus fotos y sonidos, en un ZIP. Compártelo a Drive o guárdalo donde
        quieras. Restaurar no borra nada: añade lo que falte.
      </p>
      <div className="botones">
        <button type="button" className="secundario" disabled={ocupado} onClick={guardar}>
          <Icono n="descargar" tam={18} />
          {ocupado ? 'Empaquetando…' : 'Guardar copia'}
        </button>
        <Restaurador
          className="secundario"
          hecho={(r) => {
            setMensaje({ tono: r.mediosCorruptos ? 'flojo' : 'bien', texto: describirRestauracion(r) });
            recargar();
          }}
          fallo={(texto) => setMensaje({ tono: 'mal', texto })}
        >
          Restaurar…
        </Restaurador>
      </div>
      <label className="enlace comprobar-copia">
        Comprobar una copia contra este aparato…
        <input
          type="file"
          accept=".zip,application/zip"
          hidden
          onChange={(e) => {
            const fichero = e.target.files?.[0];
            e.target.value = '';
            if (!fichero) return;
            setOcupado(true);
            setMensaje(null);
            mudanza
              .comprobar(fichero)
              .then((c) =>
                setMensaje({
                  tono: c.completa ? 'bien' : 'flojo',
                  texto: (c.completa ? 'Todo lo de la copia está en este aparato. ' : 'A este aparato le falta parte de la copia: restaúrala otra vez. ') + describirComprobacion(c),
                }),
              )
              .catch((error: unknown) => setMensaje({ tono: 'mal', texto: error instanceof Error ? error.message : String(error) }))
              .finally(() => setOcupado(false));
          }}
        />
      </label>
      {mensaje && <Aviso tono={mensaje.tono}>{mensaje.texto}</Aviso>}
    </section>
  );
}

/** Una versión nueva de la aplicación. Solo en el inicio: ahí no hay nada a medio escribir. */
/** Una lectora puede apuntar en su aparato (es su cuaderno de campo), pero eso no sube nunca:
 * que lo sepa antes de escribir, no después (relevo-gemini/B, G-B-01). */
function AvisoSoloLectura() {
  useEstadoSinc(); // el papel puede cambiar en cualquier ciclo
  if (vinculoNube()?.rol !== 'lector') return null;
  return (
    <p className="aviso" role="status">
      Este cuaderno lo compartieron contigo para ver. Lo que apuntes aquí se queda en este aparato y no
      sube a la nube.
    </p>
  );
}

function AvisoVersion() {
  const version = useVersion();
  const [ocupado, setOcupado] = useState(false);
  if (version === 'al_dia') return null;
  if (version === 'cambiada_en_otra_pestana') {
    return (
      <p className="aviso" role="status">
        La aplicación se ha actualizado en otra pestaña.{' '}
        <button type="button" className="enlace" onClick={() => location.reload()}>
          Recargar esta
        </button>
      </p>
    );
  }
  return (
    <p className="ayuda" role="status">
      Hay una versión nueva de la aplicación. Se pondrá sola la próxima vez que abras el cuaderno;
      lo apuntado no cambia.{' '}
      <button
        type="button"
        className="enlace"
        disabled={ocupado}
        onClick={() => {
          setOcupado(true);
          void actualizarAhora().finally(() => setOcupado(false));
        }}
      >
        {ocupado ? 'Actualizando…' : 'Actualizar ahora'}
      </button>
    </p>
  );
}

/** El aviso de mudanza, solo en la dirección antigua y solo si la construcción trae la nueva.
 * No redirige: explica, pide la copia primero y deja esta dirección como estaba. */
function AvisoMudanza({ nombre }: { nombre: string }) {
  const nuevo = mudanza.destino();
  const [paso, setPaso] = useState(mudanza.paso());
  const [ocupado, setOcupado] = useState(false);
  if (!nuevo) return null;
  const poner = (p: mudanza.Paso) => {
    mudanza.marcar(p);
    setPaso(p);
  };
  if (paso === 'hecha') {
    return (
      <p className="ayuda">
        Dijiste que ya tienes el cuaderno en <a href={nuevo}>{new URL(nuevo).host}</a>. Aquí no se ha
        borrado nada: esta dirección sigue sirviendo de rescate.{' '}
        <button type="button" className="enlace" onClick={() => poner('aviso')}>
          Volver a ver los pasos
        </button>
      </p>
    );
  }
  return (
    <section className="tarjeta destacada" aria-label="Cambio de dirección">
      <strong>El cuaderno cambia de dirección</strong>
      <p>
        A partir de ahora se usa en <strong>{new URL(nuevo).host}</strong>. Lo que has apuntado
        vive en este navegador y <strong>no se muda solo</strong>: hay que llevarlo en una copia.
        Esta dirección seguirá funcionando y aquí no se borra nada.
      </p>
      <ol>
        <li>
          Guarda una copia desde aquí.{' '}
          <button
            type="button"
            className="secundario compacto"
            disabled={ocupado}
            onClick={() => {
              setOcupado(true);
              void exportarCopia(nombre)
                .then((r) => {
                  if (r.destino !== 'cancelada') poner('copiada');
                })
                .finally(() => setOcupado(false));
            }}
          >
            {ocupado ? 'Empaquetando…' : paso === 'copiada' ? 'Guardar otra copia' : 'Guardar copia'}
          </button>
        </li>
        <li>
          {paso === 'copiada' ? (
            <>
              Abre <a href={nuevo} target="_blank" rel="noopener noreferrer">{nuevo}</a>, instálala y
              elige «Restaurar una copia».
            </>
          ) : (
            'Después, abre la dirección nueva y restaura esa copia allí (el enlace aparece al guardar la copia).'
          )}
        </li>
        <li>Allí, «Comprobar una copia contra este aparato» te dice si ha llegado todo.</li>
      </ol>
      {paso === 'copiada' && (
        <button type="button" className="enlace" onClick={() => poner('hecha')}>
          Ya lo tengo en la dirección nueva
        </button>
      )}
    </section>
  );
}

function Contador({
  valor,
  cambiar,
}: {
  valor: number | null;
  cambiar: (v: number | null) => void;
}) {
  const n = valor ?? 0;
  return (
    <div className="contador">
      <button
        type="button"
        onClick={() => cambiar(n <= 1 ? null : n - 1)}
        disabled={valor === null}
        aria-label="Uno menos"
      >
        −
      </button>
      <input
        inputMode="numeric"
        pattern="[0-9]*"
        value={valor === null ? '' : String(valor)}
        placeholder="—"
        onChange={(e) => {
          const v = Number.parseInt(e.target.value, 10);
          cambiar(Number.isInteger(v) && v > 0 ? v : null);
        }}
        aria-label="Cuántos"
      />
      <button type="button" onClick={() => cambiar(n + 1)} aria-label="Uno más">
        +
      </button>
    </div>
  );
}

function Segmentos({ valor, cambiar }: { valor: Sensibilidad; cambiar: (v: Sensibilidad) => void }) {
  return (
    <div className="segmentos" role="radiogroup" aria-label="Posición pública">
      {SENSIBILIDADES.map((s) => (
        <button
          key={s}
          type="button"
          role="radio"
          aria-checked={valor === s}
          className={valor === s ? 'activo' : undefined}
          onClick={() => cambiar(s)}
        >
          {ETIQUETA[s]}
        </button>
      ))}
    </div>
  );
}

// --- Alta -------------------------------------------------------------------------------

function Alta({ hecho, nube }: { hecho: () => void; nube: () => void }) {
  const [nombre, setNombre] = useState('');
  const [observador, setObservador] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [restauracion, setRestauracion] = useState<{ tono: 'mal' | 'flojo'; texto: string } | null>(
    null,
  );

  return (
    <form
      className="alta"
      onSubmit={(e) => {
        e.preventDefault();
        setGuardando(true);
        void declararCuaderno(nombre.trim(), observador.trim()).then(hecho);
      }}
    >
      <Curvas />
      <h1 className="marca-titulo">
        <Petirrojo />
        Cuaderno <i>de campo</i>
      </h1>
      <p className="lema">Observaciones con posición, foto y hora. Sin cobertura.</p>

      <p className="restaurar">
        ¿Ya tenías un cuaderno?{' '}
        <Restaurador
          className="enlace"
          hecho={(r) => {
            if (r.cuaderno === 'adoptado') hecho();
            else
              setRestauracion({
                tono: 'flojo',
                texto:
                  r.cuaderno === 'varios'
                    ? 'La copia trae varios cuadernos y este aparato solo puede ser de uno. Abre uno nuevo o restaura una copia de un solo cuaderno.'
                    : 'La copia no trae ningún cuaderno declarado.',
              });
          }}
          fallo={(texto) => setRestauracion({ tono: 'mal', texto })}
        >
          Restaurar una copia
        </Restaurador>
      </p>
      {restauracion && <Aviso tono={restauracion.tono}>{restauracion.texto}</Aviso>}
      {configuracionNube() && (
        <p className="restaurar">
          ¿Lo tienes en tu cuenta?{' '}
          <button type="button" className="enlace" onClick={nube}>
            Traerlo de la nube
          </button>
        </p>
      )}

      <label>
        <span>Nombre del cuaderno</span>
        <input
          value={nombre}
          onChange={(e) => setNombre(e.target.value)}
          placeholder="Cuaderno del Pas"
          required
          autoFocus
        />
      </label>
      <label>
        <span>Observador</span>
        <input
          value={observador}
          onChange={(e) => setObservador(e.target.value)}
          placeholder="Tu nombre"
          required
        />
        <small>
          Va en <code>recordedBy</code> de cada observación y de él sale el identificador de este
          aparato. No se cambia después.
        </small>
      </label>
      <button type="submit" className="primario" disabled={guardando}>
        Abrir cuaderno
      </button>
    </form>
  );
}

// --- Inicio: las salidas ----------------------------------------------------------------

function Inicio({
  campo,
  instalacion,
  abrir,
  ver,
  series,
  mapa,
  modelos,
  nube,
  recargar,
}: {
  campo: EstadoCampo;
  nube: () => void;
  instalacion: Instalacion;
  abrir: () => void;
  ver: (id: string) => void;
  series: () => void;
  mapa: () => void;
  modelos: () => void;
  recargar: () => void;
}) {
  const [localidad, setLocalidad] = useState('');
  const [empezando, setEmpezando] = useState(false);
  const sinc = useEstadoSinc();
  const cuaderno = campo.cuaderno;
  const pasadas = campo.salidas.filter((s) => s.cerrada);
  if (!cuaderno) return null;

  return (
    <>
      <header className="cabecera">
        <div>
          <p className="kicker">
            Cuaderno <i>de campo</i>
          </p>
          <h1>
            <Petirrojo />
            {cuaderno.nombre}
          </h1>
          <p className="lema">
            {cuaderno.observador} · <code>{dispositivoId()}</code>
          </p>
        </div>
        {instalacion.disponible && (
          <button
            type="button"
            className="secundario compacto"
            onClick={() => void instalacion.instalar()}
          >
            <Icono n="descargar" tam={18} />
            Instalar
          </button>
        )}
      </header>

      <AvisoVersion />
      <AvisoSoloLectura />
      <AvisoMudanza nombre={cuaderno.nombre} />

      {campo.abierta ? (
        <button type="button" className="tarjeta abierta" onClick={abrir}>
          <span className="tarjeta-texto">
            <span className="etiqueta bien">Salida abierta</span>
            <strong>{campo.abierta.localidad || 'Sin lugar'}</strong>
            <span className="tenue">
              {dia(campo.abierta.fecha)} · {plural(campo.abierta.observaciones, 'obs.', 'obs.')} ·{' '}
              {plural(campo.abierta.notas, 'nota', 'notas')}
            </span>
          </span>
          <Icono n="flecha" />
        </button>
      ) : (
        <form
          className="tarjeta nueva"
          onSubmit={(e) => {
            e.preventDefault();
            setEmpezando(true);
            void iniciarSalida({ localidad: localidad.trim() || undefined }).then(abrir);
          }}
        >
          <label>
            <span>Nueva salida</span>
            <input
              value={localidad}
              onChange={(e) => setLocalidad(e.target.value)}
              placeholder="Dónde: Vega de Pas, río Pandillo…"
              enterKeyHint="go"
            />
          </label>
          <button type="submit" className="primario" disabled={empezando}>
            <Icono n="mas" tam={20} />
            Empezar salida
          </button>
        </form>
      )}

      <button type="button" className="tarjeta series" onClick={series}>
        <span className="tarjeta-texto">
          <span className="etiqueta">Series</span>
          <strong>¿Qué he visto aquí, y cuándo?</strong>
          <span className="tenue">Un taxón, un radio y una ventana de tiempo</span>
        </span>
        <Icono n="flecha" />
      </button>

      <button type="button" className="tarjeta series" onClick={mapa}>
        <span className="tarjeta-texto">
          <span className="etiqueta">Mapa</span>
          <strong>¿Dónde he estado?</strong>
          <span className="tenue">Sin cobertura, con el mapa metido en el aparato</span>
        </span>
        <Icono n="flecha" />
      </button>

      <button type="button" className="tarjeta series" onClick={modelos}>
        <span className="tarjeta-texto">
          <span className="etiqueta">Modelos y fichas</span>
          <strong>Oír los audios y mirar las fotos aquí</strong>
          <span className="tenue">BirdNET+ V3.0, PlantCLEF y FungiTastic en el aparato, sin cobertura; y la ficha de cada especie</span>
        </span>
        <Icono n="flecha" />
      </button>

      <button type="button" className="tarjeta series" onClick={nube}>
        <span className="tarjeta-texto">
          <span className="etiqueta">Cuenta y sincronización</span>
          <strong>Verlo también en el ordenador, y compartirlo</strong>
          <span className="tenue">{resumenSinc(sinc)}</span>
        </span>
        <Icono n="flecha" />
      </button>

      <section className="lista">
        <h2>Salidas anteriores</h2>
        {pasadas.length === 0 ? (
          <p className="vacio">Todavía ninguna. La primera salida cerrada aparecerá aquí.</p>
        ) : (
          <ul>
            {pasadas.map((s) => (
              <li key={s.id}>
                <button type="button" className="fila" onClick={() => ver(s.id)}>
                  <span className="fecha">{dia(s.fecha, true)}</span>
                  <span className="fila-texto">
                    <strong>{s.localidad || 'Sin lugar'}</strong>
                    <span className="tenue">
                      {plural(s.observaciones, 'obs.', 'obs.')} ·{' '}
                      {plural(s.notas, 'nota', 'notas')}
                    </span>
                  </span>
                  <Icono n="flecha" tam={18} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <CopiaSeguridad nombre={cuaderno.nombre} recargar={recargar} />

      <p className="pie">
        <a href="#/conformidad">Diagnóstico del almacén</a>
        {instalacion.instalada && <span className="tenue"> · instalada</span>}
      </p>

      <SiteFooter />
    </>
  );
}

// --- La salida: línea de tiempo ---------------------------------------------------------

type Entrada =
  | { readonly clase: 'obs'; readonly cuando: string; readonly o: Observacion }
  | { readonly clase: 'nota'; readonly cuando: string; readonly n: Nota };

function entrelazar(observaciones: readonly Observacion[], notas: readonly Nota[]): Entrada[] {
  const entradas: Entrada[] = [
    ...observaciones.map((o) => ({ clase: 'obs' as const, cuando: o.capturadoEn ?? '', o })),
    ...notas.map((n) => ({ clase: 'nota' as const, cuando: n.escritaEn ?? '', n })),
  ];
  // Lo último arriba: en el monte lo que se mira es lo que se acaba de apuntar.
  return entradas.sort((a, b) => b.cuando.localeCompare(a.cuando));
}

/** La hipótesis que representa a una observación sin determinar en un listado: la de la persona
 * antes que la de un modelo —es lo que escribió quien estaba mirando— y, entre modelos, la de más
 * confianza. Una rechazada no representa nada. */
function masSenalada(ids: readonly Identificacion[]): Identificacion | undefined {
  const vivas = ids.filter((i) => i.estado !== 'rejected');
  return (
    vivas.find((i) => !i.modeloVersion) ??
    vivas.reduce<Identificacion | undefined>(
      (mejor, i) =>
        mejor === undefined || (i.confianza ?? 0) > (mejor.confianza ?? 0) ? i : mejor,
      undefined,
    )
  );
}

function TarjetaObservacion({
  o,
  desde,
  abrir,
}: {
  o: Observacion;
  desde: string;
  abrir: () => void;
}) {
  const propuesta = o.determinacion ? undefined : masSenalada(o.identificaciones);
  return (
    <li className={`entrada ${o.retractada ? 'retractada' : ''}`}>
      <button type="button" className="entrada-boton" onClick={abrir}>
        <span className="entrada-fila">
          <span className="hora">{hora(o.capturadoEn, desde)}</span>
          {o.cuantos !== undefined && <span className="etiqueta">{o.cuantos} ej.</span>}
          {gruposApuntados(o.caracteres).map((g) => (
            <span key={g} className="etiqueta">
              {g}
            </span>
          ))}
          {o.sensibilidad !== 'publico' && (
            <span className="etiqueta candado">
              <Icono n="candado" tam={13} />
              {ETIQUETA[o.sensibilidad]}
            </span>
          )}
          {o.sonidos.length > 0 && (
            <span className="etiqueta">
              <Icono n="micro" tam={13} />
              Sonido
            </span>
          )}
          {o.retractada && <span className="etiqueta mal">Retractada</span>}
        </span>
        {o.determinacion ? (
          <>
            <span className="que nombre">
              <i>{o.determinacion.cientifico ?? o.determinacion.literal}</i>
            </span>
            {o.comentario && <span className="que tenue">{o.comentario}</span>}
          </>
        ) : (
          <>
            {/* Sin determinar no es sin nada que decir: si hay hipótesis, la tarjeta enseña el
                nombre que se escribió o que propuso el modelo, con la marca de que nadie lo ha
                aceptado. Antes solo salía la cuenta, y quien apuntó «petirrojo» no lo veía. */}
            {propuesta && (
              <span className="que nombre propuesta">
                <i>{propuesta.cientifico ?? propuesta.literal}</i>
                <span className="etiqueta">sin aceptar</span>
              </span>
            )}
            <span className={`que ${o.comentario ? '' : 'tenue'}`}>
              {o.comentario || 'Sin comentario'}
            </span>
            {o.identificaciones.length > 1 && (
              <span className="que tenue">
                y {plural(o.identificaciones.length - 1, 'hipótesis más', 'hipótesis más')}
              </span>
            )}
          </>
        )}
        {o.fotos.length > 0 && (
          <span className="fotos">
            {o.fotos.map((h) => (
              <Miniatura key={h} hash={h} />
            ))}
          </span>
        )}
        <code className="donde">
          {o.latitud.toFixed(5)}, {o.longitud.toFixed(5)} · ±{o.precisionM.toFixed(0)} m
        </code>
      </button>
    </li>
  );
}

function TarjetaNota({ n, desde }: { n: Nota; desde: string }) {
  return (
    <li className="entrada nota">
      <div className="entrada-fila">
        <span className="hora">{hora(n.escritaEn, desde)}</span>
        <span className="etiqueta">
          <Icono n="pluma" tam={13} />
          Nota
        </span>
      </div>
      <p className="que">{n.cuerpo}</p>
      <ContextoPublico texto={n.cuerpo} />
    </li>
  );
}

function PantallaSalida({
  campo,
  gps,
  volver,
  recargar,
  nuevaObservacion,
  nuevaNota,
  abrirDetalle,
  verMapa,
}: {
  campo: EstadoCampo;
  gps: EstadoGps;
  volver: () => void;
  recargar: () => void;
  nuevaObservacion: () => void;
  nuevaNota: () => void;
  abrirDetalle: (o: Observacion) => void;
  verMapa: () => void;
}) {
  const [cerrando, setCerrando] = useState(false);
  const salida = campo.salida;
  if (!salida) return null;
  const abierta = !salida.cerrada;
  const entradas = entrelazar(campo.observaciones, campo.notas);

  return (
    <>
      <header className="barra">
        <button type="button" className="icono" onClick={volver} aria-label="Volver">
          <Icono n="atras" />
        </button>
        <div className="barra-texto">
          <h1>{salida.localidad || 'Salida'}</h1>
          <span className="tenue">
            {dia(salida.fecha)}
            {abierta ? '' : ' · cerrada'}
          </span>
        </div>
        <button type="button" className="icono" onClick={verMapa} aria-label="Ver en el mapa">
          <Icono n="pin" />
        </button>
      </header>
      <AvisoSoloLectura />
      {abierta && <Gps gps={gps} />}

      {entradas.length === 0 ? (
        <div className="vacio grande">
          <Curvas tam={56} />
          <p>Nada apuntado todavía.</p>
          {abierta && <p className="tenue">Con posición, la observación se guarda con ella.</p>}
        </div>
      ) : (
        <ul className="linea">
          {entradas.map((e) =>
            e.clase === 'obs' ? (
              <TarjetaObservacion
                key={e.o.id}
                o={e.o}
                desde={salida.fecha}
                abrir={() => abrirDetalle(e.o)}
              />
            ) : (
              <TarjetaNota key={e.n.id} n={e.n} desde={salida.fecha} />
            ),
          )}
        </ul>
      )}

      {abierta &&
        (cerrando ? (
          <div className="confirmar">
            <p>
              ¿Cerrar la salida? Quedará fechada desde las {hora(inicioDe(salida.fecha))} hasta
              ahora.
            </p>
            <div className="botones">
              <button type="button" className="secundario" onClick={() => setCerrando(false)}>
                Seguir
              </button>
              <button
                type="button"
                className="peligro"
                onClick={() => {
                  void cerrarSalida(salida.id, salida.fecha).then(() => {
                    setCerrando(false);
                    recargar();
                    volver();
                  });
                }}
              >
                Cerrar salida
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            className="fantasma cerrar-salida"
            onClick={() => setCerrando(true)}
          >
            Cerrar salida
          </button>
        ))}

      {abierta && (
        <nav className="acciones">
          <button type="button" className="secundario" onClick={nuevaNota}>
            <Icono n="pluma" tam={20} />
            Nota
          </button>
          <button type="button" className="primario" onClick={nuevaObservacion}>
            <Icono n="mas" tam={22} />
            Observación
          </button>
        </nav>
      )}
    </>
  );
}

// --- Hoja: observación ------------------------------------------------------------------

function HojaObservacion({
  salidaId,
  observador,
  gps,
  hecho,
  cancelar,
}: {
  salidaId: string;
  observador: string;
  gps: EstadoGps;
  hecho: () => void;
  cancelar: () => void;
}) {
  const [eleccion, setEleccion] = useState<Eleccion | null>(null);
  const [comentario, setComentario] = useState('');
  const [cuantos, setCuantos] = useState<number | null>(null);
  const [foto, setFoto] = useState<File | null>(null);
  const [sonido, setSonido] = useState<Grabacion | null>(null);
  const [vista, setVista] = useState<string | null>(null);
  const [sensibilidad, setSensibilidad] = useState<Sensibilidad>('publico');
  const [caracteres, setCaracteres] = useState<PropiedadesDinamicas>({});
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!foto) {
      setVista(null);
      return;
    }
    const u = URL.createObjectURL(foto);
    setVista(u);
    return () => URL.revokeObjectURL(u);
  }, [foto]);

  const hayArreglo = gps.clase === 'arreglo';

  const guardar = () => {
    if (gps.clase !== 'arreglo') return;
    setGuardando(true);
    setError(null);
    void anotar({
      salidaId,
      observador,
      posicion: gps.posicion,
      comentario: comentario.trim() || undefined,
      cuantos: cuantos ?? undefined,
      caracteres,
      foto: foto ?? undefined,
      sonido: sonido
        ? { blob: sonido.blob, empezadaEn: sonido.empezadaEn, ajustes: sonido.ajustes }
        : undefined,
    })
      .then(async (id) => {
        // Una elección del árbol sí es una determinación humana y se acepta de una vez: quien
        // mira es quien identifica. Un texto libre no. «Petirrojo» no es un nombre científico y
        // sin taxón no hay nada que aceptar, así que entra como hipótesis y se acepta a mano
        // cuando alguien la resuelva (restricción 3). Es lo que ya decía el buscador.
        if (eleccion) {
          await proponerIdentificacion(observador, {
            ocurrenciaId: id,
            nombre: eleccion.nombre,
            taxon: eleccion.taxon,
            versionArbol: eleccion.taxon ? versionArbol() : undefined,
            aceptar: eleccion.taxon !== undefined,
          });
        }
        if (sensibilidad !== 'publico') await fijarSensibilidad(id, sensibilidad);
      })
      .then(hecho, (e: unknown) => {
        setGuardando(false);
        setError(e instanceof Error ? e.message : String(e));
      });
  };

  return (
    <Hoja
      titulo="Observación"
      cerrar={cancelar}
      sinGuardar={eleccion !== null || comentario.trim() !== '' || cuantos !== null || foto !== null || sonido !== null || Object.keys(caracteres).length > 0}
      pie={
        <>
          {error !== null && <Aviso tono="mal">{error}</Aviso>}
          {!hayArreglo && (
            <p className="ayuda">
              Sin posición no se guarda una observación: la incertidumbre de la coordenada es
              obligatoria y no se inventa. Si no llega el arreglo, apunta una nota.
            </p>
          )}
          <button
            type="button"
            className="primario"
            disabled={!hayArreglo || guardando}
            onClick={guardar}
          >
            <Icono n="ok" tam={20} />
            {guardando ? 'Guardando…' : 'Guardar observación'}
          </button>
        </>
      }
    >
      <Gps gps={gps} grande />

      <div className="campo">
        <span>Qué es</span>
        <BuscadorTaxon valor={eleccion} cambiar={setEleccion} autoFocus />
      </div>

      <label>
        <span>Qué ves</span>
        <textarea
          value={comentario}
          onChange={(e) => setComentario(e.target.value)}
          rows={2}
          placeholder="Bajo el puente, cantando…"
        />
      </label>

      <Grabador sonido={sonido} cambiar={setSonido} />

      <div className="dos">
        <div className="campo">
          <span>Cuántos</span>
          <Contador valor={cuantos} cambiar={setCuantos} />
        </div>
        <label className={`tesela ${vista ? 'con-foto' : ''}`}>
          <input
            type="file"
            accept="image/*"
            capture="environment"
            onChange={(e) => setFoto(e.target.files?.[0] ?? null)}
          />
          {vista ? (
            <img src={vista} alt="" />
          ) : (
            <>
              <Icono n="camara" tam={26} />
              <span>Foto</span>
            </>
          )}
        </label>
      </div>

      <FormularioCaracteres valor={caracteres} cambiar={setCaracteres} />

      <div className="campo">
        <span>Posición pública</span>
        <Segmentos valor={sensibilidad} cambiar={setSensibilidad} />
        <small>
          Solo afecta a la exportación y a la sincronización; aquí la coordenada se guarda tal
          cual. Para nidos de rapaces, orquídeas y lo que no deba salir con precisión.
        </small>
      </div>
    </Hoja>
  );
}

// --- Hoja: nota -------------------------------------------------------------------------

function HojaNota({
  salidaId,
  hecho,
  cancelar,
}: {
  salidaId: string;
  hecho: () => void;
  cancelar: () => void;
}) {
  const [cuerpo, setCuerpo] = useState('');
  const [guardando, setGuardando] = useState(false);
  return (
    <Hoja
      titulo="Nota"
      cerrar={cancelar}
      sinGuardar={cuerpo.trim() !== ''}
      pie={
        <button
          type="button"
          className="primario"
          disabled={!cuerpo.trim() || guardando}
          onClick={() => {
            setGuardando(true);
            void anotarNota({ salidaId, cuerpo: cuerpo.trim() }).then(hecho);
          }}
        >
          <Icono n="ok" tam={20} />
          Guardar nota
        </button>
      }
    >
      <label>
        <span>Texto</span>
        <textarea
          value={cuerpo}
          onChange={(e) => setCuerpo(e.target.value)}
          rows={7}
          placeholder="Sin arreglo bajo el hayedo. Dos mirlos cantando aguas arriba…"
          autoFocus
        />
        <small>Una nota no exige posición: cuelga de la salida, que sí tiene lugar y fecha.</small>
      </label>
    </Hoja>
  );
}

// --- Hoja: detalle de una observación ---------------------------------------------------

/** Los taxones con clave de GBIF que nombra la observación: la determinación primero, luego las
 * hipótesis, sin repetir. Son los que pueden tener ficha (§15.22). */
function taxonesNombrados(o: Observacion): { gbifKey: number; nombre: string }[] {
  const vistos = new Set<number>();
  const lista: { gbifKey: number; nombre: string }[] = [];
  const meter = (gbifKey: number | undefined, nombre: string | undefined) => {
    if (gbifKey === undefined || vistos.has(gbifKey)) return;
    vistos.add(gbifKey);
    lista.push({ gbifKey, nombre: nombre ?? String(gbifKey) });
  };
  meter(o.determinacion?.gbifKey, o.determinacion?.cientifico);
  for (const i of o.identificaciones) meter(i.gbifKey, i.cientifico ?? i.literal);
  return lista;
}

/** Las notas de una observación: lo que se escribe después, con la guía al lado. Se añaden y
 * se reescriben; cada cambio es otro suceso y el anterior sigue en el registro. */
function NotasDeObservacion({ o, notas, salidaId, hecho }: { o: Observacion; notas: readonly Nota[]; salidaId: string; hecho: () => void }) {
  const suyas = notas.filter((n) => n.ocurrenciaId === o.id);
  const [nueva, setNueva] = useState('');
  const [editando, setEditando] = useState<{ id: string; texto: string } | null>(null);
  return (
    <div className="campo notas-obs">
      <span>Notas de esta observación</span>
      {suyas.map((n) =>
        editando?.id === n.id ? (
          <div key={n.id}>
            <textarea rows={3} value={editando.texto} onChange={(e) => setEditando({ id: n.id, texto: e.target.value })} />
            <button type="button" className="secundario compacto" disabled={!editando.texto.trim()} onClick={() => void revisarNota(n.id, editando.texto.trim()).then(() => { setEditando(null); hecho(); })}>
              Guardar
            </button>
          </div>
        ) : (
          <p key={n.id} className="que">
            {n.cuerpo}{' '}
            <button type="button" className="enlace" onClick={() => setEditando({ id: n.id, texto: n.cuerpo })}>
              Reescribir
            </button>
          </p>
        ),
      )}
      <textarea rows={2} value={nueva} onChange={(e) => setNueva(e.target.value)} placeholder="Lo que dice la guía, dudas, qué mirar la próxima vez…" />
      <button type="button" className="secundario compacto" disabled={!nueva.trim()} onClick={() => void anotarNota({ salidaId, cuerpo: nueva.trim(), ocurrenciaId: o.id }).then(() => { setNueva(''); hecho(); })}>
        Añadir nota
      </button>
    </div>
  );
}

function Detalle({
  o,
  observador,
  hecho,
  refrescar,
  verSerie,
  salidaId,
  notas,
  abrirModelos,
  verFicha,
  cerrar,
}: {
  o: Observacion;
  /** Las notas de la salida; aquí se enseñan las que cuelgan de esta observación. */
  notas: readonly Nota[];
  observador: string;
  /** Tras una corrección o una retractación: se vuelve a la salida. */
  hecho: () => void;
  /** Tras aceptar, rechazar o proponer una hipótesis: se recarga y se sigue aquí, que es donde
   * se están mirando las hipótesis. */
  refrescar: () => void;
  /** «Esto, ¿cuándo más lo he visto aquí?». Solo con determinación resuelta contra GBIF: sin
   * clave no hay subárbol que recorrer, y una serie por texto libre no es una serie. */
  verSerie: (s: SemillaSerie) => void;
  /** La salida a la que pertenece: `dwc:eventID` de las señales que deje BirdNET. */
  salidaId: string;
  abrirModelos: () => void;
  /** La ficha de un taxón que nombra la observación: la determinación o una hipótesis. */
  verFicha: (gbifKey: number, nombre: string) => void;
  cerrar: () => void;
}) {
  const [comentario, setComentario] = useState(o.comentario ?? '');
  const [cuantos, setCuantos] = useState<number | null>(o.cuantos ?? null);
  const [sensibilidad, setSensibilidad] = useState<Sensibilidad>(o.sensibilidad);
  const [caracteres, setCaracteres] = useState<PropiedadesDinamicas>(o.caracteres ?? {});
  const [retractando, setRetractando] = useState(false);
  const [motivo, setMotivo] = useState('');
  const [guardando, setGuardando] = useState(false);

  const determinada = o.determinacion?.gbifKey;
  const cambioTexto = comentario.trim() !== (o.comentario ?? '');
  const cambioCuantos = cuantos !== (o.cuantos ?? null);
  const cambioSensibilidad = sensibilidad !== o.sensibilidad;
  // Los dos lados pasan por `limpiarCaracteres`, que escribe las claves en el orden del
  // vocabulario: así la comparación no depende de cómo vinieran ordenadas del almacén.
  const caracteresLimpios = limpiarCaracteres(caracteres);
  const cambioCaracteres =
    JSON.stringify(caracteresLimpios ?? null) !== JSON.stringify(o.caracteres ?? null);
  const hayCambios = cambioTexto || cambioCuantos || cambioSensibilidad || cambioCaracteres;

  const guardar = async () => {
    setGuardando(true);
    if (cambioTexto || cambioCuantos || cambioCaracteres) {
      await enmendarOcurrencia(o.id, {
        ...(cambioTexto ? { comentario: comentario.trim() } : {}),
        ...(cambioCuantos ? { cuantos } : {}),
        ...(cambioCaracteres ? { caracteres: caracteresLimpios ?? null } : {}),
      });
    }
    if (cambioSensibilidad) await fijarSensibilidad(o.id, sensibilidad);
    hecho();
  };

  const pie = o.retractada ? undefined : retractando ? (
    <div className="confirmar">
      <label>
        <span>¿Por qué se retracta?</span>
        <input
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
          placeholder="Era un mirlo común, no acuático"
          autoFocus
        />
      </label>
      <div className="botones">
        <button type="button" className="secundario" onClick={() => setRetractando(false)}>
          Volver
        </button>
        <button
          type="button"
          className="peligro"
          disabled={!motivo.trim() || guardando}
          onClick={() => {
            setGuardando(true);
            void retractarOcurrencia(o.id, motivo.trim()).then(hecho);
          }}
        >
          <Icono n="tachar" tam={18} />
          Retractar
        </button>
      </div>
    </div>
  ) : (
    <div className="botones">
      <button type="button" className="fantasma" onClick={() => setRetractando(true)}>
        Retractar
      </button>
      <button
        type="button"
        className="primario"
        disabled={!hayCambios || guardando}
        onClick={() => void guardar()}
      >
        <Icono n="lapiz" tam={18} />
        Guardar corrección
      </button>
    </div>
  );

  return (
    <Hoja titulo={hora(o.capturadoEn) || 'Observación'} cerrar={cerrar} pie={pie}>
      {o.retractada && (
        <Aviso tono="mal">
          Retractada{o.motivoRetractacion ? `: ${o.motivoRetractacion}` : ''}. Sigue en el
          registro, tachada, como en un cuaderno de papel.
        </Aviso>
      )}

      {o.fotos.length > 0 && (
        <div className="fotos grandes">
          {o.fotos.map((h) => (
            <FotoGrande key={h} hash={h} />
          ))}
        </div>
      )}
      {!o.retractada && (
        <label className="secundario compacto otra-foto">
          <Icono n="mas" tam={18} />
          {o.fotos.length > 0 ? 'Añadir otra foto' : 'Añadir una foto'}
          <input
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => {
              const fichero = e.target.files?.[0];
              e.target.value = '';
              if (fichero) void adjuntarMedio(o.id, fichero).then(refrescar);
            }}
          />
        </label>
      )}

      {o.sonidos.length > 0 && (
        <div className="sonidos">
          {o.sonidos.map((h) => (
            <Sonido key={h} hash={h} />
          ))}
        </div>
      )}

      <PanelBirdnet o={o} salidaId={salidaId} hecho={refrescar} abrirModelos={abrirModelos} />
      <PanelImagen o={o} salidaId={salidaId} hecho={refrescar} abrirModelos={abrirModelos} />

      <div className="datos">
        <div>
          <span className="tenue">Posición</span>
          <code>
            {o.latitud.toFixed(5)}, {o.longitud.toFixed(5)}
          </code>
        </div>
        <div>
          <span className="tenue">Incertidumbre</span>
          <code>±{o.precisionM.toFixed(0)} m</code>
        </div>
      </div>

      <ResumenCaracteres valor={o.caracteres} />

      <Hipotesis o={o} observador={observador} hecho={refrescar} />

      {determinada !== undefined && (
        <button
          type="button"
          className="secundario"
          onClick={() =>
            verSerie({
              taxonKey: determinada,
              latitud: o.latitud,
              longitud: o.longitud,
              donde: `Aquí mismo (${hora(o.capturadoEn) || 'esta observación'})`,
            })
          }
        >
          <Icono n="etiqueta" tam={18} />
          Ver la serie de {o.determinacion?.cientifico ?? 'esto'}
        </button>
      )}

      {taxonesNombrados(o).length > 0 && (
        <div className="fichas-enlaces">
          {taxonesNombrados(o).map((t) => (
            <button
              key={t.gbifKey}
              type="button"
              className="secundario"
              onClick={() => verFicha(t.gbifKey, t.nombre)}
            >
              <Icono n="flecha" tam={18} />
              Ficha de <em>{t.nombre}</em>
            </button>
          ))}
        </div>
      )}

      <fieldset disabled={o.retractada}>
        <label>
          <span>Qué viste</span>
          <textarea value={comentario} onChange={(e) => setComentario(e.target.value)} rows={3} />
        </label>
        <ContextoPublico texto={o.comentario} />
        <NotasDeObservacion o={o} notas={notas} salidaId={salidaId} hecho={refrescar} />
        <div className="campo">
          <span>Cuántos</span>
          <Contador valor={cuantos} cambiar={setCuantos} />
        </div>
        <FormularioCaracteres valor={caracteres} cambiar={setCaracteres} />
        <div className="campo">
          <span>Posición pública</span>
          <Segmentos valor={sensibilidad} cambiar={setSensibilidad} />
        </div>
      </fieldset>

      <p className="ayuda">
        Corregir no borra nada: se añade un suceso con el cambio y el original queda en el
        registro.
      </p>
    </Hoja>
  );
}

// --- Atascado ---------------------------------------------------------------------------

function Atascado({ motivo, reintentar }: { motivo: string; reintentar: () => void }) {
  return (
    <div className="atascado">
      <Icono n="aviso" tam={40} />
      <h2>El cuaderno no abre</h2>
      {motivo === 'otra-pestana' ? (
        <p>
          Sigue abierto en otra pestaña o ventana de este navegador y no lo ha soltado. Pulsa
          «Reintentar» para volver a pedírselo; si no basta, cierra la otra.
        </p>
      ) : (
        <p>{motivo}</p>
      )}
      <p className="ayuda">No se ha perdido nada: el registro sigue en disco sin tocar.</p>
      <button type="button" className="primario" onClick={reintentar}>
        Reintentar
      </button>
    </div>
  );
}

/** Esta pestaña ha soltado el cuaderno porque se abrió en otra (o en la aplicación instalada). */
function Cedido() {
  return (
    <div className="atascado">
      <Icono n="aviso" tam={40} />
      <h2>El cuaderno está abierto en otra ventana</h2>
      <p>
        Lo has abierto en otra pestaña o en la aplicación instalada, y solo puede estar en un
        sitio a la vez. Sigue allí, o tráelo aquí.
      </p>
      <p className="ayuda">No se ha perdido nada: lo apuntado está guardado.</p>
      <button type="button" className="primario" onClick={() => location.reload()}>
        Usar aquí
      </button>
    </div>
  );
}

// --- La aplicación ----------------------------------------------------------------------

type Pantalla =
  | { readonly tipo: 'auto' }
  | { readonly tipo: 'inicio' }
  | { readonly tipo: 'salida' }
  | { readonly tipo: 'observacion' }
  | { readonly tipo: 'nota' }
  | { readonly tipo: 'detalle'; readonly o: Observacion }
  | {
      readonly tipo: 'series';
      readonly semilla?: SemillaSerie;
      /** A dónde se vuelve al cerrar: se llega desde el inicio y desde una observación. */
      readonly volverA: 'inicio' | 'salida';
    }
  | { readonly tipo: 'mapa'; readonly volverA: 'inicio' | 'salida' }
  | { readonly tipo: 'modelos'; readonly volverA: 'inicio' | 'salida' }
  | { readonly tipo: 'nube' }
  | {
      readonly tipo: 'ficha';
      readonly gbifKey: number;
      readonly nombre: string;
      readonly semilla?: { latitud: number; longitud: number; donde: string };
      /** La pantalla de la que se vino, tal cual: una ficha se abre desde un detalle y se
       * vuelve a ese detalle. */
      readonly volverA: Pantalla;
    };

export function Aplicacion() {
  const [campo, setCampo] = useState<EstadoCampo | null>(null);
  const [viendo, setViendo] = useState<string | null>(null);
  const [pantalla, setPantalla] = useState<Pantalla>({ tipo: 'auto' });
  const [persistente, setPersistente] = useState(true);
  const [fallo, setFallo] = useState<string | null>(null);
  const [cedido, setCedido] = useState(false);
  useEffect(() => almacen.alCeder(() => setCedido(true)), []);
  const instalacion = useInstalacion();

  const recargar = useCallback(() => {
    // Cada recarga viene de haber apuntado algo o de haber recibido algo: se avisa a la
    // sincronización, que sube dentro de unos segundos si el cuaderno está vinculado.
    avisarDeCambio();
    void estado(viendo ?? undefined).then(
      (e) => {
        setCampo(e);
        setFallo(null);
      },
      (error: unknown) => {
        // Un botón que no responde y no dice nada es lo peor que puede hacer esto en campo.
        setFallo(
          esOtraPestana(error)
            ? 'otra-pestana'
            : error instanceof Error
              ? error.message
              : String(error),
        );
      },
    );
  }, [viendo]);
  useEffect(recargar, [recargar]);
  // Lo que baje de la nube se ve sin tocar nada.
  useEffect(() => alRecibir(recargar), [recargar]);
  useEffect(() => {
    arrancarSinc();
    void asegurarPersistencia().then(setPersistente);
    // El árbol de Aves se carga en SQLite la primera vez; que no sea al escribir la primera
    // letra en el buscador. Si falla, el buscador lo reintenta él.
    void asegurarTaxones().catch(() => undefined);
  }, []);

  // El GPS solo corre con una salida abierta —es lo que más batería gasta de todo esto, y con el
  // cuaderno cerrado no hay nada a lo que colgarle una posición—, mientras se consulta una serie
  // centrada en «aquí», que sin posición no tiene centro, o con el mapa abierto, donde saber
  // dónde estoy es justamente para lo que se abre.
  const gps = useGps(
    campo?.abierta != null ||
      pantalla.tipo === 'series' ||
      pantalla.tipo === 'mapa' ||
      pantalla.tipo === 'modelos' ||
      pantalla.tipo === 'ficha',
  );

  if (cedido) return <Cedido />;
  if (fallo !== null) {
    return (
      <Atascado
        motivo={fallo}
        reintentar={() => {
          // Volver a pedir el relevo, por si la otra pestaña no oyó el primero.
          almacen.pedirRelevo();
          recargar();
        }}
      />
    );
  }
  if (campo === null) return <p className="cargando">Abriendo el cuaderno…</p>;
  if (pantalla.tipo === 'nube') {
    return (
      <PantallaNube
        nombreCuaderno={campo.cuaderno?.nombre ?? null}
        observador={campo.cuaderno?.observador ?? ''}
        cerrar={() => {
          setPantalla({ tipo: campo.cuaderno ? 'inicio' : 'auto' });
          recargar();
        }}
      />
    );
  }
  if (campo.cuaderno === null) return <Alta hecho={recargar} nube={() => setPantalla({ tipo: 'nube' })} />;

  // Al arrancar con una salida abierta se entra directamente en ella: es a lo que se viene.
  if (pantalla.tipo === 'auto') {
    setPantalla({ tipo: campo.abierta ? 'salida' : 'inicio' });
    return null;
  }

  if (pantalla.tipo === 'mapa') {
    const volver = pantalla.volverA;
    const cerrar = () => setPantalla({ tipo: volver });
    return volver === 'salida' && campo.salida !== null ? (
      <MapaDeSalida
        campo={campo}
        gps={gps}
        cerrar={cerrar}
        abrirDetalle={(o) => setPantalla({ tipo: 'detalle', o })}
      />
    ) : (
      <MapaDelCuaderno
        gps={gps}
        cerrar={cerrar}
        verSalida={(id) => {
          setViendo(id);
          setPantalla({ tipo: 'salida' });
        }}
      />
    );
  }

  if (pantalla.tipo === 'ficha') {
    const { gbifKey, nombre, semilla, volverA } = pantalla;
    return (
      <PantallaFicha
        gbifKey={gbifKey}
        nombre={nombre}
        semilla={semilla}
        verSerie={(s) => setPantalla({ tipo: 'series', semilla: s, volverA: 'salida' })}
        abrirModelos={() => setPantalla({ tipo: 'modelos', volverA: 'salida' })}
        cerrar={() => setPantalla(volverA)}
      />
    );
  }

  if (pantalla.tipo === 'modelos') {
    const volver = pantalla.volverA;
    return <PantallaModelos cerrar={() => setPantalla({ tipo: volver })} />;
  }

  if (pantalla.tipo === 'series') {
    const volver = pantalla.volverA;
    return (
      <PantallaSeries
        gps={gps}
        semilla={pantalla.semilla}
        cerrar={() => setPantalla({ tipo: volver })}
        verSalida={(id) => {
          setViendo(id);
          setPantalla({ tipo: 'salida' });
        }}
      />
    );
  }

  const aviso = !persistente && (
    <Aviso tono="flojo">
      El navegador no garantiza el cuaderno: puede borrarlo si el teléfono se queda sin espacio.
      Instálalo en la pantalla de inicio.
    </Aviso>
  );

  if (pantalla.tipo === 'inicio' || campo.salida === null) {
    return (
      <>
        {aviso}
        <Inicio
          campo={campo}
          instalacion={instalacion}
          abrir={() => {
            setViendo(null);
            setPantalla({ tipo: 'salida' });
            recargar();
          }}
          ver={(id) => {
            setViendo(id);
            setPantalla({ tipo: 'salida' });
          }}
          series={() => setPantalla({ tipo: 'series', volverA: 'inicio' })}
          mapa={() => setPantalla({ tipo: 'mapa', volverA: 'inicio' })}
          modelos={() => setPantalla({ tipo: 'modelos', volverA: 'inicio' })}
          nube={() => setPantalla({ tipo: 'nube' })}
          recargar={recargar}
        />
      </>
    );
  }

  const salida = campo.salida;
  const volver = () => {
    setViendo(null);
    setPantalla({ tipo: 'inicio' });
    recargar();
  };
  const alGuardar = () => {
    setPantalla({ tipo: 'salida' });
    recargar();
  };

  return (
    <>
      {aviso}
      <PantallaSalida
        campo={campo}
        gps={gps}
        volver={volver}
        recargar={recargar}
        nuevaObservacion={() => setPantalla({ tipo: 'observacion' })}
        nuevaNota={() => setPantalla({ tipo: 'nota' })}
        abrirDetalle={(o) => setPantalla({ tipo: 'detalle', o })}
        verMapa={() => setPantalla({ tipo: 'mapa', volverA: 'salida' })}
      />
      {pantalla.tipo === 'observacion' && (
        <HojaObservacion
          salidaId={salida.id}
          observador={campo.cuaderno.observador}
          gps={gps}
          hecho={alGuardar}
          cancelar={() => setPantalla({ tipo: 'salida' })}
        />
      )}
      {pantalla.tipo === 'nota' && (
        <HojaNota
          salidaId={salida.id}
          hecho={alGuardar}
          cancelar={() => setPantalla({ tipo: 'salida' })}
        />
      )}
      {pantalla.tipo === 'detalle' && (
        <Detalle
          // La observación fresca tras recargar; la de la pantalla es la foto de cuando se abrió.
          o={campo.observaciones.find((x) => x.id === pantalla.o.id) ?? pantalla.o}
          observador={campo.cuaderno.observador}
          hecho={alGuardar}
          refrescar={recargar}
          verSerie={(semilla) => setPantalla({ tipo: 'series', semilla, volverA: 'salida' })}
          salidaId={campo.salida.id}
          notas={campo.notas}
          abrirModelos={() => setPantalla({ tipo: 'modelos', volverA: 'salida' })}
          verFicha={(gbifKey, nombre) =>
            setPantalla({
              tipo: 'ficha',
              gbifKey,
              nombre,
              semilla: {
                latitud: pantalla.o.latitud,
                longitud: pantalla.o.longitud,
                donde: `Aquí mismo (${hora(pantalla.o.capturadoEn) || 'esta observación'})`,
              },
              volverA: pantalla,
            })
          }
          cerrar={() => setPantalla({ tipo: 'salida' })}
        />
      )}
    </>
  );
}

// --- Los dos mapas ----------------------------------------------------------------------
//
// El mapa es la misma pantalla con puntos distintos: dentro de una salida, sus observaciones;
// desde el inicio, dónde ha estado el cuaderno. Se separan en dos envoltorios porque cada uno
// consigue sus puntos de un sitio, y `PantallaMapa` no tiene que saber de cuál.

function etiquetaDe(o: Observacion): string {
  const d = o.determinacion ?? masSenalada(o.identificaciones);
  if (d) return d.cientifico ?? d.literal;
  return 'Sin identificar';
}

function MapaDeSalida({
  campo,
  gps,
  cerrar,
  abrirDetalle,
}: {
  campo: EstadoCampo;
  gps: EstadoGps;
  cerrar: () => void;
  abrirDetalle: (o: Observacion) => void;
}) {
  const observaciones = campo.observaciones;
  const puntos = useMemo<PuntoMapa[]>(
    () =>
      observaciones.map((o) => ({
        id: o.id,
        latitud: o.latitud,
        longitud: o.longitud,
        precisionM: o.precisionM,
        etiqueta: etiquetaDe(o),
        // La determinación aceptada y una hipótesis suelta no son lo mismo, y en el mapa
        // tampoco: se dice cuál de las dos se está mirando.
        detalle:
          `${hora(o.capturadoEn)}` +
          (o.determinacion
            ? ' · determinación aceptada'
            : o.identificaciones.length > 0
              ? ` · ${plural(o.identificaciones.length, 'hipótesis', 'hipótesis')}`
              : '') +
          (o.cuantos !== undefined ? ` · ${o.cuantos}` : ''),
        retractada: o.retractada,
      })),
    [observaciones],
  );
  return (
    <PantallaMapa
      gps={gps}
      puntos={puntos}
      titulo={campo.salida?.localidad || 'La salida'}
      cerrar={cerrar}
      abrirPunto={(id) => {
        const o = observaciones.find((x) => x.id === id);
        if (o) abrirDetalle(o);
      }}
    />
  );
}

function MapaDelCuaderno({
  gps,
  cerrar,
  verSalida,
}: {
  gps: EstadoGps;
  cerrar: () => void;
  verSalida: (id: string) => void;
}) {
  const [sitios, setSitios] = useState<Lugar[]>([]);
  useEffect(() => {
    void lugares().then(setSitios, () => setSitios([]));
  }, []);
  const puntos = useMemo<PuntoMapa[]>(
    () =>
      sitios.map((l) => ({
        id: l.salidaId,
        latitud: l.latitud,
        longitud: l.longitud,
        etiqueta: l.localidad || dia(l.fecha, true),
        detalle: `${dia(l.fecha)} · ${plural(l.observaciones, 'observación', 'observaciones')}`,
      })),
    [sitios],
  );
  return (
    <PantallaMapa
      gps={gps}
      puntos={puntos}
      titulo="El cuaderno en el mapa"
      cerrar={cerrar}
      abrirPunto={verSalida}
    />
  );
}
