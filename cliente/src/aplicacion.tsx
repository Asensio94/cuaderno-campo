// La captura y la consulta. Siete pantallas: alta, inicio, salida, observación, nota,
// detalle y series.
//
// Criterios, que aquí no son de gusto sino de uso: una sola acción principal por pantalla, y
// abajo, donde llega el pulgar; botones de 52 px porque se toca con guantes o con la mano
// mojada; el estado del GPS siempre visible mientras hay salida abierta; nada que dependa de la
// red; y ninguna confirmación del navegador (`prompt`, `confirm`), que en Android salen a medio
// tamaño y a veces detrás del teclado. Lo que hay que confirmar se confirma en la propia pantalla.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { esOtraPestana, nuevoId } from './almacen/cliente.ts';
import { borrarBorrador, guardarBorrador, leerBorrador, nuevoBorrador } from './borrador.ts';
import type { Borrador } from './borrador.ts';
import { AvisoBorrador, HojaCaptura } from './captura.tsx';
import type { ModoCaptura } from './captura.tsx';
import {
  almacen,
  aceptarIdentificacion,
  adjuntarMedio,
  anotarNota,
  revisarNota,
  asegurarPersistencia,
  cerrarSalida,
  enmendarSalida,
  fijarPosicion,
  recolocarOcurrencia,
  declararCuaderno,
  dispositivoId,
  enmendarOcurrencia,
  estado,
  libretaEntera as leerLibreta,
  fijarSensibilidad,
  limpiarCaracteres,
  iniciarSalida,
  lugares,
  proponerIdentificacion,
  rechazarIdentificacion,
  retractarOcurrencia,
} from './campo.ts';
import type {
  EntradaLibreta,
  NotaLibreta,
  EstadoCampo,
  Identificacion,
  Lugar,
  Nota,
  Observacion,
  PropiedadesDinamicas,
  Salida,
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
  Contador,
  ContextoPublico,
  Curvas,
  cuando,
  ETIQUETA,
  Gps,
  Hoja,
  Icono,
  Petirrojo,
  Segmentos,
  SiteFooter,
  dia,
  hora,
  inicioDe,
  plural,
  porcentaje,
} from './piezas.tsx';
import type { Eleccion } from './piezas.tsx';
import { PanelBirdnet } from './birdnet/panel.tsx';
import { ponerSol, solPuesto } from './sol.ts';
import { fragmentoDe } from './birdnet/logica.ts';
import { PantallaNube, resumenSinc, useEstadoSinc } from './pantalla-nube.tsx';
import { alRecibir, arrancar as arrancarSinc, avisarDeCambio, traerOriginal } from './sinc/servicio.ts';
import { configuracion as configuracionNube, vinculo as vinculoNube } from './sinc/sesion.ts';
import * as mudanza from './mudanza.ts';
import { describir as describirComprobacion } from './mudanza-logica.ts';
import { PanelImagen } from './imagen/panel.tsx';
import { PantallaMapa } from './pantalla-mapa.tsx';
import type { PuntoMapa } from './pantalla-mapa.tsx';
import { PantallaFicha } from './pantalla-ficha.tsx';
import { PantallaLibreta, guardarFiltros, leerFiltros } from './pantalla-libreta.tsx';
import type { Filtros } from './libreta.ts';
import { PantallaModelos } from './pantalla-modelos.tsx';
import { PantallaSeries } from './pantalla-series.tsx';
import type { SemillaSerie } from './pantalla-series.tsx';
import { asegurarTaxones, versionArbol } from './taxones.ts';
import { Visor, useMedio } from './visor.tsx';


function useUrlMedio(hash: string): string | null {
  return useMedio(hash).url;
}

function Miniatura({ hash, grande = false }: { hash: string; grande?: boolean }) {
  const url = useUrlMedio(hash);
  const clase = grande ? 'foto grande' : 'foto';
  return url ? <img className={clase} src={url} alt="" /> : <span className={`${clase} vacia`} />;
}

/** La foto en el detalle: se abre en el visor, donde se amplía y se compara con otra. En el
 * ordenador lo que hay al principio es la miniatura: el original se trae al pedirlo. */
function FotoGrande({ hash, numero, total, abrir }: { hash: string; numero: number; total: number; abrir: () => void }) {
  const [version, setVersion] = useState(0);
  const [trayendo, setTrayendo] = useState(false);
  const { url, origen } = useMedio(hash, version);
  return (
    <figure className="foto-grande">
      {url ? (
        <button
          type="button"
          className="abrir-foto"
          // El foco en la foto antes de abrir: al cerrar el visor se vuelve aquí, también en los
          // navegadores que no enfocan un botón al tocarlo.
          onClick={(e) => {
            e.currentTarget.focus();
            abrir();
          }}
          aria-label={`Ampliar la foto ${numero} de ${total}`}>
          <img className="foto grande" src={url} alt="" />
        </button>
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

/** Oír solo el trozo de un audio que apoya una predicción: del segundo `inicio` al `fin`, y se
 * para. El audio es el original, sin recortar ni tocar; aquí solo se mueve la aguja. */
function Fragmento({ hash, inicio, fin }: { hash: string; inicio: number; fin: number }) {
  const { url } = useMedio(hash);
  const audio = useRef<HTMLAudioElement>(null);
  const [sonando, setSonando] = useState(false);
  if (!url) return null;
  const tramo = `${String(inicio).replace('.', ',')}–${String(fin).replace('.', ',')} s`;
  return (
    <>
      <button
        type="button"
        className="secundario compacto"
        onClick={() => {
          const a = audio.current;
          if (!a) return;
          if (sonando) return a.pause();
          a.currentTime = inicio;
          void a.play().catch(() => setSonando(false));
        }}
      >
        <Icono n={sonando ? 'parar' : 'micro'} tam={18} />
        {sonando ? `Parar · ${tramo}` : `Oír el fragmento ${tramo}`}
      </button>
      <audio
        ref={audio}
        src={url}
        preload="auto"
        onPlay={() => setSonando(true)}
        onPause={() => setSonando(false)}
        onEnded={() => setSonando(false)}
        onTimeUpdate={(e) => {
          if (e.currentTarget.currentTime >= fin) e.currentTarget.pause();
        }}
      />
    </>
  );
}

/** «Cinclus cinclus_Mirlo acuático», como etiqueta BirdNET, dicho para leer. */
const legible = (etiqueta: string) => etiqueta.replace('_', ' · ');

/** Las hipótesis de una observación, de modelos y de personas: proponer con la guía y el motivo,
 * aceptar, descartar diciendo por qué, y el historial de quién hizo qué y cuándo. Nada se borra:
 * rectificar es descartar una y proponer otra. La confianza del modelo se muestra tal cual
 * (ADR §1.6), y una hipótesis no pasa a determinación si nadie la acepta. */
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
  const [referencia, setReferencia] = useState('');
  const [motivo, setMotivo] = useState('');
  const [descartando, setDescartando] = useState<{ id: string; motivo: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const correr = (p: Promise<unknown>) => {
    setOcupado(true);
    void p.then(
      () => {
        setOcupado(false);
        setNueva(false);
        setEleccion(null);
        setReferencia('');
        setMotivo('');
        setDescartando(null);
        hecho();
      },
      () => setOcupado(false),
    );
  };

  // Determinar es elegir del árbol y aceptar; escribir un nombre libre es proponer. Un literal sin
  // taxón aceptado sería una determinación que no se puede exportar como tal (restricción 3).
  const conTaxon = eleccion?.taxon !== undefined;
  const proponer = (aceptar: boolean) => {
    if (!eleccion) return;
    correr(
      proponerIdentificacion(observador, {
        ocurrenciaId: o.id,
        nombre: eleccion.nombre,
        taxon: eleccion.taxon,
        versionArbol: eleccion.taxon ? versionArbol() : undefined,
        referencia: referencia.trim() || undefined,
        observaciones: motivo.trim() || undefined,
        aceptar,
      }),
    );
  };

  const quien = (i: Identificacion) =>
    i.modeloVersion ? `${i.por} ${i.modeloVersion} · ${porcentaje(i.confianza)}` : i.por;
  const nombreDe = (i: Identificacion) => i.cientifico ?? i.literal;
  const vivas = o.identificaciones.filter((i) => i.estado !== 'rejected');
  const actos = o.identificaciones
    .flatMap((i) => i.actos.map((a) => ({ a, i })))
    .sort((x, y) => x.a.cuando.localeCompare(y.a.cuando));

  return (
    <section className="hipotesis">
      <div className="campo">
        <span>Identificación</span>
        {!o.determinacion && (
          <p className="tenue">
            {vivas.length === 0
              ? 'Sin identificar. Puede quedarse así: en la exportación sale como «unidentified».'
              : 'Sin determinar todavía: una hipótesis no cuenta como determinación hasta que alguien la acepta.'}
          </p>
        )}
        {o.identificaciones.length > 0 && (
          <ul>
            {o.identificaciones.map((i) => {
              const propuesta = i.motivoPropuesta ?? (i.estado === 'rejected' ? undefined : i.observaciones);
              const descarte = [...i.actos].reverse().find((a) => a.acto === 'rechazada');
              const sonido = i.medioId ? o.medios.find((m) => m.id === i.medioId && m.tipo === 'Sound') : undefined;
              const fragmento = sonido ? fragmentoDe(i.observaciones ?? i.motivoPropuesta) : null;
              const otras = (i.topK ?? []).filter((k) => k.etiqueta !== i.literal);
              const yaPropuestas = new Set(o.identificaciones.map((x) => x.literal));
              return (
                <li key={i.id} className={`hipotesis-fila ${i.estado}`}>
                  <div className="hipotesis-texto">
                    <span className="hipotesis-nombre">
                      <strong>
                        {i.calificador && `${i.calificador} `}
                        <i>{legible(nombreDe(i))}</i>
                      </strong>
                      {i.estado === 'accepted' && <span className="etiqueta bien">Determinación</span>}
                      {i.modeloVersion && <span className="etiqueta">Predicción de modelo</span>}
                      {i.estado === 'unverified' && <span className="etiqueta">Sin aceptar</span>}
                      {i.estado === 'rejected' && <span className="etiqueta mal">Descartada</span>}
                    </span>
                    {i.cientifico && i.literal !== i.cientifico && <span className="tenue">{i.literal}</span>}
                    <span className="tenue apunte">
                      {quien(i)}
                      {i.fecha ? ` · ${cuando(i.fecha)}` : ''}
                    </span>
                    {i.referencia && <span className="hipotesis-guia">{i.referencia}</span>}
                    {propuesta &&
                      (i.modeloVersion ? (
                        // Lo que dice un modelo de sí mismo es un dato técnico, no la razón de una persona.
                        <span className="tenue apunte">{propuesta}</span>
                      ) : (
                        <span className="hipotesis-motivo">«{propuesta}»</span>
                      ))}
                    {sonido && fragmento && i.estado !== 'rejected' && (
                      <span className="hipotesis-fragmento">
                        <Fragmento hash={sonido.hash} inicio={fragmento.inicio} fin={fragmento.fin} />
                      </span>
                    )}
                    {otras.length > 0 && i.estado !== 'rejected' && (
                      <div className="alternativas">
                        <span className="tenue apunte">Lo que el modelo puso detrás:</span>
                        <ul>
                          {otras.map((k) => (
                            <li key={k.etiqueta}>
                              <span>
                                <i>{legible(k.etiqueta)}</i> <span className="tenue">{porcentaje(k.confianza)}</span>
                              </span>
                              {!yaPropuestas.has(k.etiqueta) && !o.retractada && (
                                <button
                                  type="button"
                                  className="secundario compacto"
                                  disabled={ocupado}
                                  aria-label={`Proponer ${legible(k.etiqueta)}`}
                                  onClick={() =>
                                    correr(
                                      proponerIdentificacion(observador, {
                                        ocurrenciaId: o.id,
                                        nombre: k.etiqueta,
                                        observaciones: `Alternativa de ${i.por} ${i.modeloVersion ?? ''} con ${porcentaje(k.confianza)}`,
                                        aceptar: false,
                                      }),
                                    )
                                  }
                                >
                                  Proponer
                                </button>
                              )}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {i.estado === 'rejected' && (
                      <span className="tenue apunte">
                        Descartada{descarte ? ` el ${cuando(descarte.cuando)}` : ''}
                        {i.motivoDescarte ? `: «${i.motivoDescarte}»` : ''}
                      </span>
                    )}
                  </div>
                  {i.estado !== 'rejected' &&
                    !o.retractada &&
                    (descartando?.id === i.id ? (
                      <div className="hipotesis-descarte">
                        <label>
                          <span>Por qué se descarta</span>
                          <input
                            value={descartando.motivo}
                            onChange={(e) => setDescartando({ id: i.id, motivo: e.target.value })}
                            placeholder="Por qué se descarta (opcional)"
                            autoFocus
                          />
                        </label>
                        <div className="botones">
                          <button type="button" className="secundario compacto" onClick={() => setDescartando(null)}>
                            Volver
                          </button>
                          <button
                            type="button"
                            className="secundario compacto"
                            disabled={ocupado}
                            onClick={() => correr(rechazarIdentificacion(i.id, descartando.motivo.trim() || undefined))}
                          >
                            Descartar hipótesis
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="botones hipotesis-actos">
                        <button
                          type="button"
                          className="secundario compacto"
                          disabled={ocupado}
                          onClick={() => setDescartando({ id: i.id, motivo: '' })}
                        >
                          Descartar
                        </button>
                        {i.estado !== 'accepted' && (
                          <button
                            type="button"
                            className="secundario compacto"
                            disabled={ocupado}
                            onClick={() => correr(aceptarIdentificacion(i.id))}
                          >
                            <Icono n="ok" tam={18} />
                            Aceptar
                          </button>
                        )}
                      </div>
                    ))}
                </li>
              );
            })}
          </ul>
        )}
        {nueva ? (
          <div className="hipotesis-nueva">
            <BuscadorTaxon valor={eleccion} cambiar={setEleccion} autoFocus />
            <label>
              <span>Guía y página</span>
              <input
                value={referencia}
                onChange={(e) => setReferencia(e.target.value)}
                placeholder="Guía de campo, clave o lámina, con su página"
              />
            </label>
            <label>
              <span>Por qué</span>
              <textarea
                rows={2}
                value={motivo}
                onChange={(e) => setMotivo(e.target.value)}
                placeholder="Qué caracteres lo apoyan, y cuáles no encajan"
              />
            </label>
            <div className="botones">
              <button type="button" className="secundario" onClick={() => setNueva(false)}>
                Volver
              </button>
              <button
                type="button"
                className={conTaxon ? 'secundario' : 'primario'}
                disabled={!eleccion || ocupado}
                onClick={() => proponer(false)}
              >
                Guardar como hipótesis
              </button>
              {conTaxon && (
                <button type="button" className="primario" disabled={ocupado} onClick={() => proponer(true)}>
                  <Icono n="etiqueta" tam={18} />
                  Determinar
                </button>
              )}
            </div>
          </div>
        ) : (
          !o.retractada && (
            <button type="button" className="secundario" onClick={() => setNueva(true)}>
              <Icono n="etiqueta" tam={18} />
              Añadir hipótesis
            </button>
          )
        )}
        {actos.length > 0 && (
          <details className="plegable historial-plegable">
            <summary>
              Historial <small>{plural(actos.length, 'acto', 'actos')}</small>
            </summary>
            <ol className="historial">
              {actos.map(({ a, i }, k) => (
                <li key={`${a.identificacionId}-${a.acto}-${k}`}>
                  <span className="tenue apunte">{cuando(a.cuando)}</span>
                  <span>
                    {a.acto === 'propuesta' ? (
                      <>
                        {quien(i)} propuso <i>{nombreDe(i)}</i>.
                      </>
                    ) : (
                      <>
                        Se {a.acto === 'aceptada' ? 'aceptó' : 'descartó'} <i>{nombreDe(i)}</i> desde el aparato{' '}
                        <code>{a.aparato}</code>.
                      </>
                    )}
                    {a.acto === 'propuesta' && i.referencia ? ` ${i.referencia}.` : ''}
                    {a.motivo ? ` «${a.motivo}»` : ''}
                  </span>
                </li>
              ))}
            </ol>
          </details>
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

/** El modo de sol, a mano. Propuesta reversible: ver sol.ts. */
function InterruptorSol() {
  const [puesto, setPuesto] = useState(solPuesto);
  return (
    <section className="lista sol-interruptor">
      <button
        type="button"
        className="secundario"
        aria-pressed={puesto}
        onClick={() => {
          ponerSol(!puesto);
          setPuesto(!puesto);
        }}
      >
        <Icono n="sol" tam={18} />
        {puesto ? 'Modo de sol: puesto' : 'Modo de sol'}
      </button>
      <p className="tenue apunte">
        Negro sobre blanco, para leer con el sol de cara. Es de este aparato y se quita igual.
      </p>
    </section>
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
  registrar,
  avisoBorrador,
  libreta,
}: {
  campo: EstadoCampo;
  /** Hojear y buscar en el cuaderno entero. */
  libreta: () => void;
  nube: () => void;
  instalacion: Instalacion;
  abrir: () => void;
  ver: (id: string) => void;
  series: () => void;
  mapa: () => void;
  modelos: () => void;
  recargar: () => void;
  registrar: () => void;
  avisoBorrador: React.ReactNode;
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

      {/* Lo primero es apuntar. Sin salida abierta se abre una sola; el lugar se pone después. */}
      <button type="button" className="registrar" onClick={registrar}>
        <Icono n="mas" tam={24} />
        Registrar observación
      </button>
      {avisoBorrador}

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
            <span>Empezar una salida con su lugar</span>
            <input
              value={localidad}
              onChange={(e) => setLocalidad(e.target.value)}
              placeholder="Dónde: Vega de Pas, río Pandillo…"
              enterKeyHint="go"
            />
          </label>
          <button type="submit" className="secundario" disabled={empezando}>
            Empezar salida
          </button>
        </form>
      )}

      <button type="button" className="tarjeta series libreta-entrada" onClick={libreta}>
        <span className="tarjeta-texto">
          <span className="etiqueta">Libreta</span>
          <strong>Hojear y buscar en el cuaderno</strong>
          <span className="tenue">
            {plural(campo.salidas.reduce((n, s) => n + s.observaciones, 0), 'observación', 'observaciones')} en{' '}
            {plural(campo.salidas.length, 'salida', 'salidas')}
          </span>
        </span>
        <Icono n="flecha" />
      </button>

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

      <InterruptorSol />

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
        {o.latitud !== undefined && o.longitud !== undefined ? (
          <code className="donde">
            {o.latitud.toFixed(5)}, {o.longitud.toFixed(5)} · ±{(o.precisionM ?? 0).toFixed(0)} m
          </code>
        ) : (
          <span className="donde tenue">Sin posición</span>
        )}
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
  avisoBorrador,
  guardado,
}: {
  campo: EstadoCampo;
  gps: EstadoGps;
  volver: () => void;
  recargar: () => void;
  nuevaObservacion: (modo: ModoCaptura, fotos?: readonly Blob[]) => void;
  nuevaNota: () => void;
  abrirDetalle: (o: Observacion) => void;
  verMapa: () => void;
  avisoBorrador: React.ReactNode;
  guardado: React.ReactNode;
}) {
  const [cerrando, setCerrando] = useState(false);
  const [lugar, setLugar] = useState<string | null>(null);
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
      {lugar === null ? (
        <button type="button" className="enlace poner-lugar" onClick={() => setLugar(salida.localidad ?? '')}>
          <Icono n="lapiz" tam={16} />
          {salida.localidad ? 'Cambiar el lugar' : 'Poner lugar a esta salida'}
        </button>
      ) : (
        <form
          className="confirmar poner-lugar-hoja"
          onSubmit={(e) => {
            e.preventDefault();
            void enmendarSalida(salida.id, { localidad: lugar.trim() }).then(() => {
              setLugar(null);
              recargar();
            });
          }}
        >
          <label>
            <span>Dónde fue</span>
            <input value={lugar} onChange={(e) => setLugar(e.target.value)} placeholder="Hayedo de la Zamina, Vega de Pas…" autoFocus />
          </label>
          <div className="botones">
            <button type="button" className="secundario" onClick={() => setLugar(null)}>
              Volver
            </button>
            <button type="submit" className="primario" disabled={lugar.trim() === (salida.localidad ?? '')}>
              Guardar lugar
            </button>
          </div>
        </form>
      )}
      {abierta && <Gps gps={gps} />}
      {guardado}
      {avisoBorrador}

      {entradas.length === 0 ? (
        <div className="vacio grande">
          <Curvas tam={56} />
          <p>Nada apuntado todavía.</p>
          {abierta && (
            <p className="tenue">
              Empieza por una foto, un audio o unas palabras. La posición se guarda si la hay.
            </p>
          )}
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
          <div className="botones bajo-linea">
            <button type="button" className="fantasma" onClick={nuevaNota}>
              <Icono n="pluma" tam={18} />
              Nota de paisaje
            </button>
            <button type="button" className="fantasma cerrar-salida" onClick={() => setCerrando(true)}>
              Cerrar salida
            </button>
          </div>
        ))}

      {abierta && (
        <nav className="acciones pulgar" aria-label="Nueva observación">
          <label className="pulgar-boton">
            <Icono n="camara" tam={26} />
            <span>Foto</span>
            <input
              type="file"
              accept="image/*"
              capture="environment"
              data-captura="camara"
              onChange={(e) => {
                const fotos = [...(e.target.files ?? [])];
                e.target.value = '';
                if (fotos.length > 0) nuevaObservacion('foto', fotos);
              }}
            />
          </label>
          <button type="button" className="pulgar-boton" onClick={() => nuevaObservacion('audio')}>
            <Icono n="micro" tam={26} />
            <span>Audio</span>
          </button>
          <button type="button" className="pulgar-boton" onClick={() => nuevaObservacion('texto')}>
            <Icono n="pluma" tam={26} />
            <span>Texto</span>
          </button>
        </nav>
      )}
    </>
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

const aLocal = (iso?: string): string => {
  const d = iso ? new Date(iso) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  const dd = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${dd(d.getMonth() + 1)}-${dd(d.getDate())}T${dd(d.getHours())}:${dd(d.getMinutes())}`;
};
const decimal = (s: string): number => Number(s.trim().replace(',', '.'));

/** Corregir cuándo se vio, en qué salida va y dónde: lo que el móvil no supo o apuntó mal. La
 * posición va entera —latitud, longitud y la incertidumbre que tú declaras— o no va: el cuaderno
 * no se inventa unos metros. Cada cambio es otro suceso; lo anterior sigue en el registro. */
function CorregirCuandoDonde({
  o,
  salidaId,
  salidas,
  hecho,
  movida,
}: {
  o: Observacion;
  salidaId: string;
  salidas: readonly Salida[];
  hecho: () => void;
  movida: () => void;
}) {
  const [abierto, setAbierto] = useState(false);
  const [momento, setMomento] = useState('');
  const [salida, setSalida] = useState(salidaId);
  const [lat, setLat] = useState('');
  const [lon, setLon] = useState('');
  const [prec, setPrec] = useState('');
  const [fallo, setFallo] = useState('');
  const [ocupado, setOcupado] = useState(false);

  const abrir = () => {
    setMomento(aLocal(o.capturadoEn));
    setSalida(salidaId);
    setLat(o.latitud !== undefined ? String(o.latitud).replace('.', ',') : '');
    setLon(o.longitud !== undefined ? String(o.longitud).replace('.', ',') : '');
    setPrec(o.precisionM !== undefined ? String(Math.round(o.precisionM)) : '');
    setFallo('');
    setAbierto(true);
  };

  const guardar = async () => {
    const puestos = [lat, lon, prec].filter((x) => x.trim() !== '').length;
    let posicion: { latitud: number; longitud: number; precisionM: number } | null | undefined;
    if (puestos === 0) posicion = o.latitud !== undefined ? null : undefined;
    else if (puestos < 3) return setFallo('La posición va entera: latitud, longitud y los metros de incertidumbre. O ninguna de las tres.');
    else {
      const p = { latitud: decimal(lat), longitud: decimal(lon), precisionM: decimal(prec) };
      if (!(Math.abs(p.latitud) <= 90)) return setFallo('La latitud va entre −90 y 90, en grados decimales.');
      if (!(Math.abs(p.longitud) <= 180)) return setFallo('La longitud va entre −180 y 180, en grados decimales.');
      if (!(p.precisionM > 0)) return setFallo('La incertidumbre son metros, más de cero: cuánto puede haberse ido el punto.');
      const igual = p.latitud === o.latitud && p.longitud === o.longitud && p.precisionM === Math.round(o.precisionM ?? -1);
      posicion = igual ? undefined : p;
    }
    const cambioMomento = momento !== '' && momento !== aLocal(o.capturadoEn);
    const cambioSalida = salida !== salidaId;
    setOcupado(true);
    try {
      if (posicion !== undefined) await fijarPosicion(o.id, posicion);
      if (cambioMomento || cambioSalida) {
        await recolocarOcurrencia(o.id, {
          // En UTC, como la escribe la captura: las horas se ordenan como texto.
          ...(cambioMomento ? { capturadoEn: new Date(momento).toISOString() } : {}),
          ...(cambioSalida ? { salidaId: salida } : {}),
        });
      }
      setAbierto(false);
      if (cambioSalida) movida();
      else hecho();
    } catch (e) {
      setFallo(`No se ha podido guardar: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setOcupado(false);
    }
  };

  if (!abierto) {
    return (
      <button type="button" className="secundario corregir-donde" onClick={abrir}>
        <Icono n="lapiz" tam={18} />
        Corregir cuándo y dónde
      </button>
    );
  }
  return (
    <div className="confirmar corregir-donde">
      <label>
        <span>Cuándo se vio</span>
        <input type="datetime-local" value={momento} onChange={(e) => setMomento(e.target.value)} />
      </label>
      {salidas.length > 1 && (
        <label>
          <span>En qué salida va</span>
          <select value={salida} onChange={(e) => setSalida(e.target.value)}>
            {salidas.map((s) => (
              <option key={s.id} value={s.id}>
                {dia(s.fecha, true)} · {s.localidad || 'Salida sin lugar'}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="campo">
        <span>Posición</span>
        <div className="tres">
          <label>
            <span>Latitud</span>
            <input inputMode="decimal" value={lat} onChange={(e) => setLat(e.target.value)} placeholder="43,1552" />
          </label>
          <label>
            <span>Longitud</span>
            <input inputMode="decimal" value={lon} onChange={(e) => setLon(e.target.value)} placeholder="-3,7841" />
          </label>
          <label>
            <span>± metros</span>
            <input inputMode="numeric" value={prec} onChange={(e) => setPrec(e.target.value)} placeholder="150" aria-label="Incertidumbre en metros" />
          </label>
        </div>
        <small>
          Grados decimales, como los da un mapa. Los metros son cuánto puede haberse ido el punto: a ojo sobre
          un mapa, 100 o más.
        </small>
        {(lat || lon || prec) && (
          <button
            type="button"
            className="secundario compacto"
            onClick={() => {
              setLat('');
              setLon('');
              setPrec('');
            }}
          >
            Quitar la posición
          </button>
        )}
      </div>
      {fallo && <Aviso tono="mal">{fallo}</Aviso>}
      <div className="botones">
        <button type="button" className="secundario" onClick={() => setAbierto(false)}>
          Volver
        </button>
        <button type="button" className="primario" disabled={ocupado} onClick={() => void guardar()}>
          Guardar cuándo y dónde
        </button>
      </div>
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
  salidas,
  notas,
  abrirModelos,
  verFicha,
  cerrar,
  acoplada = false,
}: {
  /** Abierto desde la libreta: en el ordenador se pinta al lado de la lista, no encima. */
  acoplada?: boolean;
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
  /** Para pasar la observación a otra salida. */
  salidas: readonly Salida[];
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
  const [viendo, setViendo] = useState<number | null>(null);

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
    <Hoja titulo={o.capturadoEn ? `Observación · ${cuando(o.capturadoEn)}` : 'Observación'} cerrar={cerrar} pie={pie} clase={acoplada ? 'detalle acoplada' : 'detalle'}>
      {o.retractada && (
        <Aviso tono="mal">
          Retractada{o.motivoRetractacion ? `: ${o.motivoRetractacion}` : ''}. Sigue en el
          registro, tachada, como en un cuaderno de papel.
        </Aviso>
      )}

      <div className="detalle-medios">
      {o.fotos.length > 0 && (
        <div className="fotos grandes">
          {o.fotos.map((h, k) => (
            <FotoGrande key={h} hash={h} numero={k + 1} total={o.fotos.length} abrir={() => setViendo(k)} />
          ))}
        </div>
      )}
      {o.fotos.length > 0 && (
        <p className="ayuda fotos-ayuda">
          Toca una foto para ampliarla{o.fotos.length > 1 ? ' o compararla con otra' : ''}.
        </p>
      )}
      {viendo !== null && o.fotos.length > 0 && (
        <Visor fotos={o.fotos} inicial={Math.min(viendo, o.fotos.length - 1)} cerrar={() => setViendo(null)} />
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
      </div>

      <div className="detalle-ficha">

      <div className="datos">
        <div>
          <span className="tenue">Posición</span>
          {o.latitud !== undefined && o.longitud !== undefined ? (
            <code>
              {o.latitud.toFixed(5)}, {o.longitud.toFixed(5)}
            </code>
          ) : (
            <span>Sin posición</span>
          )}
        </div>
        {o.precisionM !== undefined && (
          <div>
            <span className="tenue">Incertidumbre</span>
            <code>±{o.precisionM.toFixed(0)} m</code>
          </div>
        )}
      </div>

      {!o.retractada && (
        <CorregirCuandoDonde o={o} salidaId={salidaId} salidas={salidas} hecho={refrescar} movida={hecho} />
      )}

      <ResumenCaracteres valor={o.caracteres} />

      <Hipotesis o={o} observador={observador} hecho={refrescar} />

      {determinada !== undefined && o.latitud !== undefined && o.longitud !== undefined && (
        <button
          type="button"
          className="secundario"
          onClick={() =>
            verSerie({
              taxonKey: determinada,
              latitud: o.latitud as number,
              longitud: o.longitud as number,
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
      </div>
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
  | { readonly tipo: 'observacion'; readonly inicial: Borrador; readonly modo?: ModoCaptura; readonly volverA?: 'inicio' | 'salida' }
  | { readonly tipo: 'nota' }
  | { readonly tipo: 'libreta' }
  /** `desde`: el detalle abierto desde la libreta vuelve a ella y se pinta a su lado. */
  | { readonly tipo: 'detalle'; readonly o: Observacion; readonly desde?: 'libreta' }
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
  // La observación a medias que quedó en el aparato, si la hay (borrador.ts).
  const [pendiente, setPendiente] = useState<Borrador | null>(null);
  useEffect(() => {
    void leerBorrador().then(setPendiente);
  }, []);
  // «Guardado en este aparato»: se dice al volver de guardar, y se va solo.
  const [reciente, setReciente] = useState<string | null>(null);
  useEffect(() => {
    if (reciente === null) return;
    const t = setTimeout(() => setReciente(null), 8000);
    return () => clearTimeout(t);
  }, [reciente]);
  const sinc = useEstadoSinc();
  const instalacion = useInstalacion();
  const [filtros, setFiltros] = useState<Filtros>(leerFiltros);
  const [hojas, setHojas] = useState<readonly EntradaLibreta[] | null>(null);
  const [paisajes, setPaisajes] = useState<readonly NotaLibreta[]>([]);
  /** La salida se abrió desde la libreta: «Volver» regresa a ella, con su búsqueda. */
  const [deLibreta, setDeLibreta] = useState(false);
  const enLibreta = pantalla.tipo === 'libreta' || (pantalla.tipo === 'detalle' && pantalla.desde === 'libreta');
  // La libreta se lee al entrar y cada vez que cambia el cuaderno (`campo` es nuevo tras recargar).
  useEffect(() => {
    if (!enLibreta) return;
    let vivo = true;
    void leerLibreta().then((l) => {
      if (!vivo) return;
      setHojas(l.hojas);
      setPaisajes(l.paisajes);
    });
    return () => {
      vivo = false;
    };
  }, [enLibreta, campo]);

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
      pantalla.tipo === 'observacion' ||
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

  // Abrir la captura. Si había una observación a medias, se sigue con ella: no hay dos
  // borradores, y lo que se añada ahora —unas fotos más— se le suma.
  const capturar = (modo?: ModoCaptura, fotos: readonly Blob[] = []) => {
    const base = pendiente ?? nuevoBorrador(nuevoId());
    const inicial = fotos.length > 0 ? { ...base, fotos: [...base.fotos, ...fotos] } : base;
    // Las fotos recién hechas van al aparato antes de pintar nada: es lo primero que no puede
    // perderse.
    if (fotos.length > 0) void guardarBorrador(inicial).catch(() => undefined);
    setReciente(null);
    setPantalla({ tipo: 'observacion', inicial, modo, volverA: pantalla.tipo === 'inicio' ? 'inicio' : 'salida' });
  };
  const avisoBorrador = pendiente && pantalla.tipo !== 'observacion' && (
    <AvisoBorrador
      borrador={pendiente}
      seguir={() => capturar()}
      descartar={() => {
        void borrarBorrador();
        setPendiente(null);
      }}
    />
  );
  const captura = pantalla.tipo === 'observacion' && (
    <HojaCaptura
      inicial={pantalla.inicial}
      modo={pantalla.modo}
      observador={campo.cuaderno.observador}
      gps={gps}
      hecho={(id) => {
        setPendiente(null);
        setReciente(id);
        setViendo(null);
        setPantalla({ tipo: 'salida' });
        recargar();
      }}
      cancelar={() => {
        void leerBorrador().then(setPendiente);
        setPantalla({ tipo: campo.salida === null ? 'inicio' : pantalla.volverA ?? 'salida' });
      }}
    />
  );
  const guardado = reciente !== null && (
    <p className="guardado" role="status">
      <Icono n="ok" tam={18} />
      <span>
        <strong>Guardado en este aparato.</strong>{' '}
        <span className="tenue">
          {configuracionNube() && vinculoNube() ? resumenSinc(sinc) : 'Sin cuenta: no sale de aquí.'}
        </span>
      </span>
    </p>
  );

  if (pantalla.tipo === 'libreta' || (pantalla.tipo === 'detalle' && pantalla.desde === 'libreta')) {
    const abierta = pantalla.tipo === 'detalle' ? pantalla.o : null;
    const aLibreta = () => {
      setPantalla({ tipo: 'libreta' });
      recargar();
    };
    // El detalle necesita la salida de su observación cargada (sus notas, sus hermanas): se
    // pide con `viendo` y se pinta cuando llega.
    const lista = abierta !== null && campo.salida?.id === abierta.salidaId;
    const o = abierta ? campo.observaciones.find((x) => x.id === abierta.id) ?? abierta : null;
    return (
      <>
        {aviso}
        <PantallaLibreta
          entradas={hojas}
          paisajes={paisajes}
          filtros={filtros}
          cambiar={(f) => {
            setFiltros(f);
            guardarFiltros(f);
          }}
          abierta={abierta?.id ?? null}
          abrir={(obs) => {
            setViendo(obs.salidaId);
            setPantalla({ tipo: 'detalle', o: obs, desde: 'libreta' });
          }}
          verSalida={(id) => {
            setViendo(id);
            setDeLibreta(true);
            setPantalla({ tipo: 'salida' });
          }}
          volver={() => {
            setViendo(null);
            setPantalla({ tipo: 'inicio' });
          }}
          registrar={() => {
            setPantalla({ tipo: 'inicio' });
            capturar(undefined);
          }}
          privacidad={configuracionNube() && vinculoNube() ? resumenSinc(sinc) : 'Solo en este aparato'}
        />
        {lista && o && campo.salida && pantalla.tipo === 'detalle' && (
          <Detalle
            key={o.id}
            acoplada
            o={o}
            observador={campo.cuaderno.observador}
            hecho={aLibreta}
            refrescar={recargar}
            verSerie={(semilla) => setPantalla({ tipo: 'series', semilla, volverA: 'salida' })}
            salidaId={campo.salida.id}
            salidas={campo.salidas}
            notas={campo.notas}
            abrirModelos={() => setPantalla({ tipo: 'modelos', volverA: 'salida' })}
            verFicha={(gbifKey, nombre) => setPantalla({ tipo: 'ficha', gbifKey, nombre, volverA: pantalla })}
            cerrar={() => setPantalla({ tipo: 'libreta' })}
          />
        )}
      </>
    );
  }

  if (pantalla.tipo === 'inicio' || campo.salida === null || (pantalla.tipo === 'observacion' && pantalla.volverA === 'inicio')) {
    return (
      <>
        {aviso}
        {captura}
        <Inicio
          registrar={() => capturar(undefined)}
          libreta={() => setPantalla({ tipo: 'libreta' })}
          avisoBorrador={avisoBorrador}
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
    setPantalla({ tipo: deLibreta ? 'libreta' : 'inicio' });
    setDeLibreta(false);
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
        nuevaObservacion={capturar}
        nuevaNota={() => setPantalla({ tipo: 'nota' })}
        avisoBorrador={avisoBorrador}
        guardado={guardado}
        abrirDetalle={(o) => setPantalla({ tipo: 'detalle', o })}
        verMapa={() => setPantalla({ tipo: 'mapa', volverA: 'salida' })}
      />
      {captura}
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
          salidas={campo.salidas}
          notas={campo.notas}
          abrirModelos={() => setPantalla({ tipo: 'modelos', volverA: 'salida' })}
          verFicha={(gbifKey, nombre) =>
            setPantalla({
              tipo: 'ficha',
              gbifKey,
              nombre,
              semilla:
                pantalla.o.latitud !== undefined && pantalla.o.longitud !== undefined
                  ? {
                      latitud: pantalla.o.latitud,
                      longitud: pantalla.o.longitud,
                      donde: `Aquí mismo (${hora(pantalla.o.capturadoEn) || 'esta observación'})`,
                    }
                  : undefined,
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
      observaciones.flatMap((o) =>
        o.latitud === undefined || o.longitud === undefined ? [] : [{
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
      }]),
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
