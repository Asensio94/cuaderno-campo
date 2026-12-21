// Las piezas de las que están hechas las pantallas: iconos, fechas, avisos, la hoja a
// pantalla completa, el chip del GPS y el buscador de taxones.
//
// Están aquí y no en `aplicacion.tsx` porque las usan varias pantallas —la captura, las series
// y, cuando llegue, el mapa—, y porque ninguna sabe nada del cuaderno: reciben lo que pintan.
// Todo lo que toca sucesos vive en `campo.ts`; todo lo que decide qué pantalla se ve, en
// `aplicacion.tsx`.

import { useEffect, useRef, useState } from 'react';

import { edadSegundos, reintentarGps } from './gps.ts';
import { apilar, reservar } from './pila-hojas.ts';
import type { EstadoGps } from './gps.ts';
import { SENSIBILIDADES } from './campo.ts';
import type { Sensibilidad } from './campo.ts';
import { asegurarTaxones, buscarTaxones } from './taxones.ts';
import type { Taxon } from './taxones.ts';

/** Iconos de trazo, en línea. Sin fuente de iconos: sería una dependencia más y una petición de
 * red que en el Pas no llega. */
const TRAZOS = {
  camara: 'M4 8h3l2-3h6l2 3h3v11H4z M12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
  pluma: 'M20 4c-6 0-11 4-13 10l-3 6 6-3c6-2 10-7 10-13z M4 20l7-7',
  mas: 'M12 5v14M5 12h14',
  menos: 'M5 12h14',
  cerrar: 'M6 6l12 12M18 6L6 18',
  atras: 'M15 5l-7 7 7 7',
  flecha: 'M9 5l7 7-7 7',
  pin: 'M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z M12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  aviso: 'M12 3l10 18H2z M12 10v4.5 M12 17.5v.5',
  descargar: 'M12 4v11 M7 10l5 5 5-5 M4 19h16',
  ok: 'M5 12l5 5L20 7',
  lapiz: 'M4 20l4-1L19 8l-3-3L5 16z M14 7l3 3',
  tachar: 'M4 12h16 M8 6h8 M8 18h8',
  candado: 'M6 11h12v9H6z M9 11V8a3 3 0 0 1 6 0v3',
  micro: 'M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3z M6 11a6 6 0 0 0 12 0 M12 17v4 M9 21h6',
  parar: 'M7 7h10v10H7z',
  sol: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1',
  etiqueta: 'M3 12l9-9h9v9l-9 9z M16.5 7.5v.01',
} as const;

export function Icono({ n, tam = 22 }: { n: keyof typeof TRAZOS; tam?: number }) {
  return (
    <svg
      width={tam}
      height={tam}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={TRAZOS[n]} />
    </svg>
  );
}

/** El motivo del icono de la aplicación —curvas de nivel—, para las pantallas vacías. */
export function Curvas({ tam = 72 }: { tam?: number }) {
  return (
    <svg className="curvas" width={tam} height={tam} viewBox="0 0 100 100" aria-hidden="true">
      <path d="M50 12c22-2 38 12 37 34-1 20-17 36-38 38S10 68 13 46c2-20 17-33 37-34z" />
      <path d="M50 24c15-1 27 9 26 24s-12 27-27 28-27-9-26-25 12-26 27-27z" />
      <path d="M50 36c9-1 16 5 16 14s-8 17-17 17-15-6-15-15 7-16 16-16z" />
      <circle cx="50" cy="52" r="3.5" />
    </svg>
  );
}

const DIA = new Intl.DateTimeFormat('es', { weekday: 'long', day: 'numeric', month: 'long' });
const DIA_CORTO = new Intl.DateTimeFormat('es', { day: 'numeric', month: 'short' });

/** El principio de un `eventDate`, que al cerrar la salida es un intervalo `inicio/fin`. */
export const inicioDe = (fecha: string) => fecha.split('/')[0];

export function dia(iso: string, corto = false): string {
  const d = new Date(inicioDe(iso));
  if (Number.isNaN(d.getTime())) return iso;
  const s = (corto ? DIA_CORTO : DIA).format(d);
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** La hora de una entrada. Con `desde` —el `eventDate` de la salida— lleva el dia por delante
 * cuando la entrada cae en otro dia natural: una salida crepuscular pasa de medianoche y un
 * «02:14» a secas la coloca doce horas antes de donde estuvo. */
export function hora(iso?: string, desde?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (!desde) return hm;
  const arranque = new Date(inicioDe(desde));
  if (Number.isNaN(arranque.getTime()) || d.toDateString() === arranque.toDateString()) return hm;
  return `${DIA_CORTO.format(d)} ${hm}`;
}

/** Día y hora de un acto: «21 dic, 18:04». Con el año si no es el de hoy. */
export function cuando(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const anno = d.getFullYear() === new Date().getFullYear() ? '' : ` ${d.getFullYear()}`;
  return `${DIA_CORTO.format(d)}${anno}, ${hora(iso)}`;
}

export const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

export function Gps({ gps, grande = false }: { gps: EstadoGps; grande?: boolean }) {
  const [, redibujar] = useState(0);
  useEffect(() => {
    // La edad del arreglo envejece sola; sin esto el chip diría «hace 0 s» para siempre.
    const t = setInterval(() => redibujar((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);

  const clase = grande ? 'gps grande' : 'gps';
  if (gps.clase === 'apagado') {
    return (
      <div className={`${clase} apagado`}>
        <Icono n="pin" tam={18} />
        <span>GPS apagado</span>
      </div>
    );
  }
  if (gps.clase === 'buscando') {
    return (
      <div className={`${clase} buscando`}>
        <span className="pulso" />
        <span>Buscando posición…</span>
      </div>
    );
  }
  if (gps.clase === 'error') {
    return (
      <div className={`${clase} mal`}>
        <Icono n="aviso" tam={18} />
        <span>GPS: {gps.motivo}</span>
        <button type="button" className="enlace" onClick={reintentarGps}>
          Reintentar
        </button>
      </div>
    );
  }

  const edad = edadSegundos(gps.posicion);
  const fino = gps.posicion.precisionM <= 20 && edad <= 30;
  return (
    <div className={`${clase} ${fino ? 'bien' : 'flojo'}`}>
      <Icono n="pin" tam={18} />
      <strong>±{gps.posicion.precisionM.toFixed(0)} m</strong>
      <span className="tenue">hace {edad} s</span>
      {grande && (
        <code>
          {gps.posicion.latitud.toFixed(5)}, {gps.posicion.longitud.toFixed(5)}
          {gps.posicion.altitudM !== undefined && ` · ${gps.posicion.altitudM.toFixed(0)} m`}
        </code>
      )}
    </div>
  );
}

/** Lo que el observador dice que es: un taxón del árbol local, o texto libre si no lo encuentra.
 * El nombre es siempre lo escrito o elegido; el taxón, solo cuando se eligió de la lista. */
export interface Eleccion {
  readonly nombre: string;
  readonly taxon?: Taxon;
}

export function BuscadorTaxon({
  valor,
  cambiar,
  autoFocus = false,
}: {
  valor: Eleccion | null;
  cambiar: (e: Eleccion | null) => void;
  autoFocus?: boolean;
}) {
  const [texto, setTexto] = useState(valor?.nombre ?? '');
  const [sugerencias, setSugerencias] = useState<Taxon[]>([]);
  const [abierto, setAbierto] = useState(false);
  // La primera carga del árbol en SQLite tarda unos segundos; mientras, «no está en el árbol»
  // sería mentira.
  const [listo, setListo] = useState(false);
  useEffect(() => {
    let vivo = true;
    void asegurarTaxones().then(
      () => {
        if (vivo) setListo(true);
      },
      () => {
        if (vivo) setListo(true);
      },
    );
    return () => {
      vivo = false;
    };
  }, []);

  // Cuando la elección viene de fuera —una serie que arranca desde una determinación ya
  // escrita—, el cuadro de texto tiene que decir lo mismo que el chip de debajo. Solo con taxón
  // elegido: mientras se escribe, quien manda es el teclado.
  const elegido = valor?.taxon;
  useEffect(() => {
    if (elegido) setTexto(elegido.nombre);
  }, [elegido]);

  useEffect(() => {
    if (valor?.taxon || texto.trim().length < 2) {
      setSugerencias([]);
      return;
    }
    let vivo = true;
    const t = setTimeout(() => {
      void buscarTaxones(texto).then(
        (r) => {
          if (vivo) setSugerencias(r);
        },
        () => {
          if (vivo) setSugerencias([]);
        },
      );
    }, 120);
    return () => {
      vivo = false;
      clearTimeout(t);
    };
  }, [texto, valor?.taxon]);

  const elegir = (t: Taxon) => {
    setTexto(t.nombre);
    setAbierto(false);
    cambiar({ nombre: t.nombre, taxon: t });
  };

  return (
    <div className="buscador">
      <input
        value={texto}
        onChange={(e) => {
          const v = e.target.value;
          setTexto(v);
          setAbierto(true);
          cambiar(v.trim() ? { nombre: v.trim() } : null);
        }}
        onFocus={() => setAbierto(true)}
        placeholder="Mirlo acuático, Cinclus, petirrojo…"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        autoFocus={autoFocus}
        aria-label="Qué es"
      />
      {valor?.taxon && (
        <p className="elegido">
          <Icono n="ok" tam={16} />
          <i>{valor.taxon.nombre}</i>
          {valor.taxon.vernaculoEs && <span className="tenue">{valor.taxon.vernaculoEs}</span>}
          {valor.taxon.rango !== 'species' && <span className="etiqueta">{valor.taxon.rango}</span>}
        </p>
      )}
      {abierto && !valor?.taxon && sugerencias.length > 0 && (
        <ul className="sugerencias" role="listbox">
          {sugerencias.map((t) => (
            <li key={t.key} role="option" aria-selected={false}>
              <button type="button" onClick={() => elegir(t)}>
                <span>
                  <i>{t.nombre}</i>
                  {t.rango !== 'species' && <span className="etiqueta">{t.rango}</span>}
                </span>
                {(t.vernaculoEs || t.vernaculoEn) && (
                  <span className="tenue">{t.vernaculoEs ?? t.vernaculoEn}</span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
      {valor && !valor.taxon && texto.trim().length >= 2 && sugerencias.length === 0 && (
        <small>
          {listo
            ? 'No está en el árbol local, que por ahora es el de Aves. Se guarda tal cual, como hipótesis con el nombre que has escrito.'
            : 'Cargando el árbol de Aves…'}
        </small>
      )}
    </div>
  );
}

export const porcentaje = (x?: number) => (x === undefined ? '' : `${Math.round(x * 100)} %`);

export function Aviso({
  tono,
  children,
}: {
  tono: 'mal' | 'flojo' | 'bien';
  children: React.ReactNode;
}) {
  return (
    // Lo que sale mal se anuncia en cuanto aparece; lo demás, cuando el lector acabe (G-E-07).
    <div className={`aviso ${tono}`} role={tono === 'mal' ? 'alert' : 'status'}>
      <Icono n={tono === 'bien' ? 'ok' : 'aviso'} tam={20} />
      <div>{children}</div>
    </div>
  );
}

/** Una hoja a pantalla completa: cabecera fija, cuerpo que se desplaza, pie fijo con la acción
 * principal. Es la forma que tienen todas las pantallas de escribir algo. */
const ENFOCABLES =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Una hoja es un diálogo: el foco entra al abrirla, Tab no se sale de ella, Escape la cierra y
 * al cerrarla el foco vuelve a donde estaba (relevo-gemini/E, G-E-02). Con algo apuntado sin
 * guardar (`sinGuardar`), Escape pregunta antes: una tecla suelta no borra una observación. */
export function Hoja({
  titulo,
  cerrar,
  pie,
  children,
  sinGuardar = false,
  clase,
}: {
  titulo: string;
  /** Una clase más para la hoja: el detalle se abre a dos columnas en el ordenador. */
  clase?: string;
  cerrar: () => void;
  pie?: React.ReactNode;
  children: React.ReactNode;
  sinGuardar?: boolean;
}) {
  const caja = useRef<HTMLDivElement>(null);
  // Su sitio en la pila, en el orden en que se pintan (pila-hojas.ts).
  const [orden] = useState(reservar);
  const estado = useRef({ cerrar, sinGuardar });
  estado.current = { cerrar, sinGuardar };
  useEffect(() => {
    const antes = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const el = caja.current;
    const apilada = apilar(orden);
    if (el && !el.contains(document.activeElement)) el.focus();
    const tecla = (e: KeyboardEvent) => {
      // Con dos hojas abiertas, solo la de arriba (hallazgo 8 de Codex).
      if (!el || !apilada.arriba()) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        const { cerrar: c, sinGuardar: s } = estado.current;
        if (!s || window.confirm('¿Cerrar sin guardar lo apuntado?')) c();
        return;
      }
      if (e.key !== 'Tab') return;
      const dentro = [...el.querySelectorAll<HTMLElement>(ENFOCABLES)].filter((x) => x.offsetParent !== null);
      if (dentro.length === 0) {
        e.preventDefault();
        el.focus();
        return;
      }
      const primero = dentro[0];
      const ultimo = dentro[dentro.length - 1];
      const activo = document.activeElement;
      if (!el.contains(activo)) {
        e.preventDefault();
        (e.shiftKey ? ultimo : primero).focus();
      } else if (e.shiftKey && (activo === primero || activo === el)) {
        e.preventDefault();
        ultimo.focus();
      } else if (!e.shiftKey && activo === ultimo) {
        e.preventDefault();
        primero.focus();
      }
    };
    document.addEventListener('keydown', tecla);
    return () => {
      document.removeEventListener('keydown', tecla);
      apilada.quitar();
      if (antes && document.contains(antes)) antes.focus();
    };
  }, []);
  return (
    <div className={clase ? `hoja ${clase}` : 'hoja'} role="dialog" aria-modal="true" aria-label={titulo} ref={caja} tabIndex={-1}>
      <header className="hoja-cabecera">
        <h2>{titulo}</h2>
        <button type="button" className="icono" onClick={cerrar} aria-label="Cerrar">
          <Icono n="cerrar" />
        </button>
      </header>
      <div className="hoja-cuerpo">{children}</div>
      {pie && <footer className="hoja-pie">{pie}</footer>}
    </div>
  );
}

// Common footer of the Terra Aperta projects: a link back to the hub, then its twelve projects in the
// hub's menu order. This notebook is not one of them, so none is marked as the current page.
// External links: they only load with coverage, like any link.
const HUB = 'https://asensio94.github.io/terra-aperta/';
const SIBLINGS: readonly (readonly [href: string, name: string])[] = [
  ['https://asensio94.github.io/sub-nocte/', 'Sub Nocte'],
  ['https://asensio94.github.io/vigia-incendios/', 'Vigía de incendios'],
  ['https://asensio94.github.io/centinela-natura/', 'Centinela Natura'],
  ['https://asensio94.github.io/estado-iba/', 'Estado de las IBA'],
  ['https://asensio94.github.io/riesgo-tendidos-aves/', 'Riesgo de tendidos para aves'],
  ['https://asensio94.github.io/observatorio-alegaciones/', 'Observatorio de alegaciones'],
  ['https://asensio94.github.io/grafo-promotores/', 'Grafo de promotores'],
  ['https://asensio94.github.io/vigilancia-humedales/', 'Vigilancia de humedales'],
  ['https://asensio94.github.io/caudal-ecologico/', 'Caudal ecológico'],
  ['https://asensio94.github.io/acuiferos-francia/', 'Acuíferos de Francia'],
  ['https://asensio94.github.io/depuracion-y-bano/', 'Depuración y baño'],
  ['https://asensio94.github.io/zona-inundable/', 'Construir en zona inundable'],
];

// --- Terra Aperta: el contexto público que pegas tú -----------------------------------------
//
// El intercambio entre las dos aplicaciones va en un solo sentido y lo hace la persona
// (design/03-fieldbook.md, ESPECIFICACION.md §Intercambio): copia en Terra Aperta la cita de un
// territorio y su edición, y si quiere la pega en una nota o en «Qué viste». Aquí solo se
// reconoce esa dirección en el texto y se enseña como contexto, con su enlace. Nada sale del
// cuaderno hacia Terra Aperta —ni fotos, ni audios, ni taxones, ni notas, ni coordenadas— y el
// cuaderno no pide nada a su red: el enlace se abre fuera, sin referente, solo si hay cobertura.

const TERRA_LUGARES = `${HUB}lugares/`;
const CITA_TERRA = /https:\/\/asensio94\.github\.io\/terra-aperta\/[^\s<>"'«»()[\]]*/g;

/** Las direcciones de Terra Aperta que hay en un texto, sin repetir y sin la puntuación final. */
export function citasDeTerra(texto: string | undefined): string[] {
  if (!texto) return [];
  const vistas = new Set<string>();
  for (const m of texto.matchAll(CITA_TERRA)) vistas.add(m[0].replace(/[.,;:]+$/, ''));
  return [...vistas];
}

/** «Lugar es-pas», «Edición 2026-12-19, r1»: lo que dice la dirección, para no enseñarla cruda. */
export function describirCita(url: string): string {
  const ruta = url.slice(HUB.length).replace(/[?#].*$/, '').replace(/\/$/, '');
  const lugar = /^(?:fr\/)?(?:lugares|lieux)\/([a-z0-9-]+)$/.exec(ruta);
  if (lugar) return `Lugar ${lugar[1]}`;
  const edicion = /^(?:fr\/)?ediciones\/(\d{4}-\d{2}-\d{2})(?:\/(r\d+))?/.exec(ruta);
  if (edicion) return `Edición del ${edicion[1]}${edicion[2] ? `, ${edicion[2]}` : ''}`;
  return ruta ? `Terra Aperta · ${ruta}` : 'Terra Aperta';
}

export function ContextoPublico({ texto }: { texto: string | undefined }) {
  const citas = citasDeTerra(texto);
  if (citas.length === 0) return null;
  return (
    <aside className="contexto-publico" aria-label="Contexto público">
      <span className="kicker">Contexto público (opcional)</span>
      <ul>
        {citas.map((c) => (
          <li key={c}>
            <a href={c} target="_blank" rel="noopener noreferrer">
              {describirCita(c)} ↗
            </a>
          </li>
        ))}
      </ul>
      <small>Lo pegaste tú desde Terra Aperta. Se abre fuera del cuaderno y necesita red.</small>
    </aside>
  );
}

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <p className="principle">
        Datos públicos, reglas a la vista y cada cifra enlazada a su fuente. Indicios, no
        veredictos.
      </p>
      <p className="hub">
        <a href={TERRA_LUGARES} target="_blank" rel="noopener noreferrer">
          Terra Aperta: qué se sabe hoy de tus lugares ↗
        </a>
        <br />
        <a href={HUB}>← Terra Aperta: todos los proyectos</a>
      </p>
      <nav aria-label="Proyectos hermanos">
        <ul className="siblings">
          {SIBLINGS.map(([href, name]) => (
            <li key={href}>
              <a href={href}>{name}</a>
            </li>
          ))}
        </ul>
      </nav>
    </footer>
  );
}

/** The robin, shared logo of the sibling projects (estilo-comun/logo.py): breast in the accent. */
export function Petirrojo() {
  return (
    <svg className="logo" viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <g fill="currentColor">
        <circle cx="34" cy="31" r="19" />
        <path d="M19 40 7 50.5l3.5 4L25 46z" />
        <path d="M52 22l8 2.5-8 2.5z" />
      </g>
      <path className="logo-breast" d="M34 12a19 19 0 0 1 15 30.8C42 41 37 34 37 26c0-6 1.5-10.5 4-12.6A19 19 0 0 0 34 12z" />
      <circle cx="45" cy="21.5" r="2.1" fill="#221d1a" />
      <path d="M31 49.5V60m7-11v11m-10.5.2h6m1.5 0h6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

// --- Controles de formulario compartidos por la captura y el detalle ----------------------

export const ETIQUETA: Record<Sensibilidad, string> = {
  publico: 'Pública',
  difuso_1km: 'Difusa 1 km',
  difuso_10km: 'Difusa 10 km',
  retenido: 'Retenida',
};

export function Contador({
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

export function Segmentos({ valor, cambiar }: { valor: Sensibilidad; cambiar: (v: Sensibilidad) => void }) {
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

