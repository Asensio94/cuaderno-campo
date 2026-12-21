// La libreta: el cuaderno entero, por salidas, para hojearlo y buscar en él. En el móvil es una
// lista; en el ordenador la lista se queda a la izquierda y la observación se abre a su lado.
// Lo que se busca y se filtra se conserva al abrir una observación, al cerrarla y al salir y
// volver: quien está repasando «setas sin identificar» no quiere volver a decirlo cada vez.
import { useEffect, useMemo } from 'react';

import type { EntradaLibreta, NotaLibreta, Observacion } from './campo.ts';
import { gruposApuntados } from './caracteres.tsx';
import {
  FILTROS_VACIOS,
  SIN_LUGAR,
  contarFiltros,
  filtrar,
  gruposDe,
  lugaresDe,
  type Ficha,
  type Filtros,
  type Medio,
} from './libreta.ts';
import { Curvas, Icono, dia, hora, inicioDe, plural } from './piezas.tsx';
import { useMedio } from './visor.tsx';

const CLAVE = 'cdc:libreta-filtros';

/** Los filtros de la sesión: sobreviven a cambiar de pantalla y a recargar, no a cerrar la pestaña. */
export function leerFiltros(): Filtros {
  try {
    const crudo = sessionStorage.getItem(CLAVE);
    return crudo ? { ...FILTROS_VACIOS, ...(JSON.parse(crudo) as Partial<Filtros>) } : FILTROS_VACIOS;
  } catch {
    return FILTROS_VACIOS;
  }
}
export function guardarFiltros(f: Filtros): void {
  try {
    sessionStorage.setItem(CLAVE, JSON.stringify(f));
  } catch {
    // Sin sitio o sin permiso: los filtros viven lo que viva la pantalla.
  }
}

/** El día de una marca, en la hora de este aparato: `cdc:capturadoEn` va en UTC, y una
 * observación de las 00:30 de aquí no es del día anterior. */
function diaLocal(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  const dd = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${dd(d.getMonth() + 1)}-${dd(d.getDate())}`;
}

function aFicha({ o, salida, notas }: EntradaLibreta): Ficha {
  const nombres = o.identificaciones.flatMap((i) => [i.literal, i.cientifico, i.referencia, i.motivoPropuesta, i.motivoDescarte]);
  return {
    id: o.id,
    salidaId: salida.id,
    cuando: diaLocal(o.capturadoEn ?? inicioDe(salida.fecha)),
    lugar: salida.localidad ?? '',
    texto: [o.comentario, ...notas, ...nombres].filter(Boolean).join(' '),
    grupos: gruposApuntados(o.caracteres),
    fotos: o.fotos.length,
    audios: o.sonidos.length,
    determinada: o.determinacion !== undefined,
    conPosicion: o.latitud !== undefined,
  };
}

const idNota = (n: NotaLibreta) => `nota:${n.nota.id}`;

function aFichaNota(n: NotaLibreta): Ficha {
  return {
    id: idNota(n),
    salidaId: n.salida.id,
    cuando: diaLocal(n.nota.escritaEn ?? inicioDe(n.salida.fecha)),
    lugar: n.salida.localidad ?? '',
    texto: n.nota.cuerpo,
    grupos: [],
    fotos: 0,
    audios: 0,
    determinada: true,
    conPosicion: true,
    nota: true,
  };
}

/** Lo que hay en una salida, de las dos clases, para ponerlo en una sola lista por hora. */
type Renglon = { readonly e: EntradaLibreta; readonly n?: undefined } | { readonly n: NotaLibreta; readonly e?: undefined };
const momento = (r: Renglon): number => {
  const iso = r.e ? (r.e.o.capturadoEn ?? inicioDe(r.e.salida.fecha)) : (r.n.nota.escritaEn ?? inicioDe(r.n.salida.fecha));
  const t = Date.parse(iso);
  return Number.isNaN(t) ? 0 : t;
};

const SIN_PORTADA = (
  <span className="libreta-portada vacia" aria-hidden="true">
    <Curvas tam={28} />
  </span>
);

/** La portada de una salida: su primera foto, mientras no se pueda elegir otra. */
function Portada({ hash }: { hash: string }) {
  const { url } = useMedio(hash);
  return url ? <img className="libreta-portada" src={url} alt="" /> : SIN_PORTADA;
}

function Mini({ hash }: { hash: string }) {
  const { url } = useMedio(hash);
  return url ? <img className="libreta-mini" src={url} alt="" /> : <span className="libreta-mini" />;
}

const MEDIOS: readonly (readonly [Medio, string])[] = [
  ['foto', 'Con foto'],
  ['audio', 'Con audio'],
  ['sin', 'Sin foto ni audio'],
];

export function PantallaLibreta({
  entradas,
  paisajes,
  filtros,
  cambiar,
  abierta,
  abrir,
  verSalida,
  volver,
  registrar,
  privacidad,
}: {
  /** `null` mientras se lee. */
  entradas: readonly EntradaLibreta[] | null;
  /** Las notas de paisaje: van en la lista, por su hora, y no cuentan como observaciones. */
  paisajes: readonly NotaLibreta[];
  filtros: Filtros;
  cambiar: (f: Filtros) => void;
  /** La observación que está abierta al lado, si la hay. */
  abierta: string | null;
  abrir: (o: Observacion) => void;
  verSalida: (id: string) => void;
  volver: () => void;
  registrar: () => void;
  /** Si el cuaderno sale o no de este aparato, dicho en una línea. */
  privacidad: string;
}) {
  // En el ordenador la lista se arrima a la izquierda y deja sitio al detalle (estilo.css).
  useEffect(() => {
    document.body.classList.add('con-libreta');
    return () => document.body.classList.remove('con-libreta');
  }, []);

  const fichas = useMemo(() => [...(entradas ?? []).map(aFicha), ...paisajes.map(aFichaNota)], [entradas, paisajes]);
  const visibles = useMemo(() => new Set(filtrar(fichas, filtros).map((f) => f.id)), [fichas, filtros]);
  const grupos = useMemo(() => {
    const renglones: Renglon[] = [
      ...(entradas ?? []).filter((e) => visibles.has(e.o.id)).map((e) => ({ e })),
      ...paisajes.filter((n) => visibles.has(idNota(n))).map((n) => ({ n })),
    ];
    renglones.sort((a, b) => momento(b) - momento(a));
    const porSalida = new Map<string, Renglon[]>();
    for (const r of renglones) {
      const salida = (r.e ?? r.n).salida.id;
      const lista = porSalida.get(salida);
      if (lista) lista.push(r);
      else porSalida.set(salida, [r]);
    }
    return [...porSalida.values()];
  }, [entradas, paisajes, visibles]);

  const activos = contarFiltros(filtros);
  const total = fichas.length;
  const observaciones = (entradas ?? []).length;
  const observacionesVisibles = (entradas ?? []).filter((e) => visibles.has(e.o.id)).length;
  const notasVisibles = paisajes.filter((n) => visibles.has(idNota(n))).length;
  const poner = (parche: Partial<Filtros>) => cambiar({ ...filtros, ...parche });
  const lugares = lugaresDe(fichas);
  const gruposHay = gruposDe(fichas);
  const masAbierto = Boolean(filtros.desde || filtros.hasta || filtros.grupo || filtros.lugar);

  return (
    <div className="libreta">
      <header className="barra">
        <button type="button" className="icono" onClick={volver} aria-label="Volver">
          <Icono n="atras" />
        </button>
        <div className="barra-texto">
          <h1>Libreta</h1>
          <span className="tenue">
            <Icono n="candado" tam={13} /> {privacidad}
          </span>
        </div>
      </header>

      {entradas === null ? (
        <p className="cargando">Abriendo la libreta…</p>
      ) : total === 0 ? (
        <div className="vacio grande">
          <Curvas tam={56} />
          <p>Todavía no hay nada apuntado.</p>
          <p className="tenue">Lo que registres aparecerá aquí, por salidas, con sus fotos.</p>
          <button type="button" className="primario" onClick={registrar}>
            <Icono n="mas" tam={18} />
            Registrar observación
          </button>
        </div>
      ) : (
        <>
          <div className="libreta-buscar">
            <input
              type="search"
              value={filtros.texto}
              onChange={(e) => poner({ texto: e.target.value })}
              placeholder="Buscar: láminas, mirlo, Vega de Pas…"
              aria-label="Buscar en la libreta"
              autoComplete="off"
              enterKeyHint="search"
            />
          </div>
          <div className="libreta-chips" role="group" aria-label="Filtros">
            <button type="button" aria-pressed={filtros.pendiente} onClick={() => poner({ pendiente: !filtros.pendiente })}>
              Sin identificar
            </button>
            {MEDIOS.map(([valor, etiqueta]) => (
              <button
                key={valor}
                type="button"
                aria-pressed={filtros.medio === valor}
                onClick={() => poner({ medio: filtros.medio === valor ? '' : valor })}
              >
                {etiqueta}
              </button>
            ))}
            <button type="button" aria-pressed={filtros.sinPosicion} onClick={() => poner({ sinPosicion: !filtros.sinPosicion })}>
              Sin posición
            </button>
          </div>
          <details className="plegable libreta-mas" open={masAbierto || undefined}>
            <summary>
              Más filtros <small>fecha, lugar y grupo</small>
            </summary>
            <div className="libreta-mas-cuerpo">
              <label>
                <span>Desde</span>
                <input type="date" value={filtros.desde} max={filtros.hasta || undefined} onChange={(e) => poner({ desde: e.target.value })} />
              </label>
              <label>
                <span>Hasta</span>
                <input type="date" value={filtros.hasta} min={filtros.desde || undefined} onChange={(e) => poner({ hasta: e.target.value })} />
              </label>
              <label>
                <span>Lugar</span>
                <select aria-label="Lugar" value={filtros.lugar} onChange={(e) => poner({ lugar: e.target.value })}>
                  <option value="">Cualquiera</option>
                  {lugares.map((l) => (
                    <option key={l} value={l}>
                      {l === SIN_LUGAR ? 'Salidas sin lugar' : l}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>Grupo</span>
                <select aria-label="Grupo" value={filtros.grupo} onChange={(e) => poner({ grupo: e.target.value })} disabled={gruposHay.length === 0}>
                  <option value="">{gruposHay.length === 0 ? 'Ninguno apuntado todavía' : 'Cualquiera'}</option>
                  {gruposHay.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </details>

          <p className="libreta-cuenta" role="status">
            <span>
              {activos === 0
                ? plural(observaciones, 'observación', 'observaciones')
                : `${observacionesVisibles} de ${plural(observaciones, 'observación', 'observaciones')}`}
              {notasVisibles > 0 && ` · ${plural(notasVisibles, 'nota de paisaje', 'notas de paisaje')}`}
            </span>
            {activos > 0 && (
              <button type="button" className="secundario compacto" onClick={() => cambiar(FILTROS_VACIOS)}>
                Quitar filtros
              </button>
            )}
          </p>

          {grupos.length === 0 ? (
            <div className="vacio grande">
              <p>Nada con estos filtros.</p>
              <p className="tenue">Prueba con menos palabras o quita alguno.</p>
              <button type="button" className="secundario" onClick={() => cambiar(FILTROS_VACIOS)}>
                Quitar filtros
              </button>
            </div>
          ) : (
            grupos.map((grupo) => {
              const { salida } = grupo[0].e ?? grupo[0].n;
              const portada = grupo.find((r) => r.e && r.e.o.fotos.length > 0)?.e?.o.fotos[0];
              return (
                <section key={salida.id} className="libreta-grupo">
                  <header className="libreta-salida">
                    {portada ? <Portada hash={portada} /> : SIN_PORTADA}
                    <div className="libreta-salida-texto">
                      <h2>{salida.localidad || 'Salida sin lugar'}</h2>
                      <span className="tenue">
                        {dia(salida.fecha, true)} · {plural(salida.observaciones, 'obs.', 'obs.')}
                        {salida.cerrada ? '' : ' · abierta'}
                      </span>
                    </div>
                    <button type="button" className="secundario compacto" onClick={() => verSalida(salida.id)}>
                      Abrir salida
                    </button>
                  </header>
                  <ul>
                    {grupo.map((renglon) => {
                      if (renglon.n) {
                        const { nota } = renglon.n;
                        return (
                          <li key={idNota(renglon.n)}>
                            <button type="button" className="libreta-fila nota" onClick={() => verSalida(salida.id)}>
                              <span className="libreta-hora">{hora(nota.escritaEn, salida.fecha)}</span>
                              <span className="libreta-fila-texto">
                                <span className="que">{nota.cuerpo}</span>
                                <span className="libreta-marcas">
                                  <span className="etiqueta">Nota de paisaje</span>
                                </span>
                              </span>
                            </button>
                          </li>
                        );
                      }
                      const { o } = renglon.e;
                      const propuesta = o.identificaciones.find((i) => i.estado !== 'rejected' && !i.modeloVersion) ??
                        o.identificaciones.find((i) => i.estado !== 'rejected');
                      const nombre = o.determinacion ?? propuesta;
                      return (
                        <li key={o.id}>
                          <button
                            type="button"
                            className={`libreta-fila ${o.retractada ? 'retractada' : ''}`}
                            aria-current={abierta === o.id ? 'true' : undefined}
                            onClick={() => abrir(o)}
                          >
                            <span className="libreta-hora">{hora(o.capturadoEn, salida.fecha)}</span>
                            <span className="libreta-fila-texto">
                              {nombre && (
                                <span className="que nombre">
                                  <i>{nombre.cientifico ?? nombre.literal}</i>
                                </span>
                              )}
                              <span className={o.comentario ? 'que' : 'que tenue'}>{o.comentario || 'Sin comentario'}</span>
                              <span className="libreta-marcas">
                                {!o.determinacion && <span className="etiqueta">{propuesta ? 'Hipótesis sin aceptar' : 'Sin identificar'}</span>}
                                {o.sonidos.length > 0 && (
                                  <span className="etiqueta">
                                    <Icono n="micro" tam={13} />
                                    Sonido
                                  </span>
                                )}
                                {o.fotos.length > 1 && <span className="etiqueta">{o.fotos.length} fotos</span>}
                                {o.latitud === undefined && <span className="etiqueta">Sin posición</span>}
                                {o.retractada && <span className="etiqueta mal">Retractada</span>}
                              </span>
                            </span>
                            {o.fotos.length > 0 && <Mini hash={o.fotos[0]} />}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              );
            })
          )}
        </>
      )}
      {total > 0 && abierta === null && (
        <aside className="libreta-hueco" aria-hidden="true">
          <Curvas tam={72} />
          <p>Elige una observación para verla aquí.</p>
        </aside>
      )}
    </div>
  );
}
