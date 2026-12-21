// El visor de fotos: ampliar una y mirar dos a la vez, que es lo que se hace por la tarde con la
// guía de papel abierta al lado. Todo ocurre dentro de la aplicación: antes la foto se abría en
// otra pestaña, y comparar el sombrero con las láminas era ir y venir entre dos ventanas.
//
// Teclado: + y − amplían y reducen, 0 ajusta, las flechas pasan de foto, Escape cierra y el foco
// vuelve a la foto que se abrió. Con el ratón, la rueda amplía hacia donde apunta y arrastrar
// mueve. Con los dedos, arrastrar mueve y los botones amplían: el pellizco del navegador queda
// libre para quien lo prefiera.
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { apilar, reservar } from './pila-hojas.ts';
import { Icono } from './piezas.tsx';
import { medioVisible, traerOriginal } from './sinc/servicio.ts';
import { configuracion as configuracionNube } from './sinc/sesion.ts';

type Origen = 'local' | 'nube' | 'mini' | null;

/** Una URL de objeto para un medio, revocada al desmontar o al cambiar de hash. Lo mejor que
 * haya en el aparato: el fichero propio, el original bajado de la nube o su miniatura
 * (sinc/servicio.ts). `origen` dice cuál, para ofrecer traer el original. */
export function useMedio(hash: string, version = 0): { url: string | null; origen: Origen } {
  const [medio, setMedio] = useState<{ url: string | null; origen: Origen }>({ url: null, origen: null });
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

const MAXIMO = 8;
const PASO = 1.5;
const limitar = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

interface Vista {
  readonly escala: number;
  readonly x: number;
  readonly y: number;
}
const AJUSTADA: Vista = { escala: 1, x: 0, y: 0 };

function Panel({
  fotos,
  indice,
  elegir,
  activo,
  activar,
  orden,
}: {
  fotos: readonly string[];
  indice: number;
  elegir: (i: number) => void;
  activo: boolean;
  activar: () => void;
  /** Para que las teclas del visor lleguen al panel activo sin subir su estado. */
  orden: React.MutableRefObject<((tecla: string) => void) | null>;
}) {
  const hash = fotos[indice];
  const [version, setVersion] = useState(0);
  const [trayendo, setTrayendo] = useState(false);
  const { url, origen } = useMedio(hash, version);
  const [vista, setVista] = useState<Vista>(AJUSTADA);
  const marco = useRef<HTMLDivElement>(null);
  const arrastre = useRef<{ x: number; y: number; vx: number; vy: number } | null>(null);

  // Otra foto empieza ajustada: la ampliación de la anterior apuntaría a otro sitio.
  useEffect(() => setVista(AJUSTADA), [hash]);

  /** Amplía o reduce dejando quieto el punto (px, py) del marco: el del cursor, o el centro. */
  const escalar = useCallback((factor: number, px?: number, py?: number) => {
    setVista((v) => {
      const escala = limitar(v.escala * factor, 1, MAXIMO);
      if (escala === 1) return AJUSTADA;
      const caja = marco.current?.getBoundingClientRect();
      const cx = px ?? (caja ? caja.width / 2 : 0);
      const cy = py ?? (caja ? caja.height / 2 : 0);
      const ox = caja ? caja.width / 2 : 0;
      const oy = caja ? caja.height / 2 : 0;
      const k = escala / v.escala;
      return { escala, x: (cx - ox) * (1 - k) + v.x * k, y: (cy - oy) * (1 - k) + v.y * k };
    });
  }, []);

  useEffect(() => {
    if (!activo) return;
    orden.current = (tecla) => {
      if (tecla === '+') escalar(PASO);
      else if (tecla === '-') escalar(1 / PASO);
      else if (tecla === '0') setVista(AJUSTADA);
    };
    return () => {
      orden.current = null;
    };
  }, [activo, escalar, orden]);

  // La rueda no puede ser pasiva: sin `preventDefault` desplazaría lo que haya debajo.
  useEffect(() => {
    const el = marco.current;
    if (!el) return;
    const rueda = (e: WheelEvent) => {
      e.preventDefault();
      const caja = el.getBoundingClientRect();
      escalar(e.deltaY < 0 ? 1.2 : 1 / 1.2, e.clientX - caja.left, e.clientY - caja.top);
    };
    el.addEventListener('wheel', rueda, { passive: false });
    return () => el.removeEventListener('wheel', rueda);
  }, [escalar]);

  return (
    <section
      className={`visor-panel ${activo ? 'activo' : ''}`}
      data-escala={vista.escala.toFixed(2)}
      onPointerDownCapture={activar}
      onFocusCapture={activar}
    >
      <div
        className={`visor-marco ${vista.escala > 1 ? 'ampliada' : ''}`}
        ref={marco}
        onDoubleClick={(e) => {
          const caja = e.currentTarget.getBoundingClientRect();
          if (vista.escala > 1) setVista(AJUSTADA);
          else escalar(2.5, e.clientX - caja.left, e.clientY - caja.top);
        }}
        onPointerDown={(e) => {
          if (vista.escala === 1) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          arrastre.current = { x: e.clientX, y: e.clientY, vx: vista.x, vy: vista.y };
        }}
        onPointerMove={(e) => {
          const a = arrastre.current;
          if (!a) return;
          setVista((v) => ({ ...v, x: a.vx + e.clientX - a.x, y: a.vy + e.clientY - a.y }));
        }}
        onPointerUp={() => (arrastre.current = null)}
        onPointerCancel={() => (arrastre.current = null)}
      >
        {url ? (
          <img
            src={url}
            alt={`Foto ${indice + 1} de ${fotos.length}`}
            draggable={false}
            style={{ transform: `translate(${vista.x}px, ${vista.y}px) scale(${vista.escala})` }}
          />
        ) : (
          <p className="tenue">La foto no está en este aparato.</p>
        )}
      </div>
      <div className="visor-controles">
        <span className="visor-cual" aria-live="polite">
          {indice + 1} de {fotos.length}
          {vista.escala > 1 ? ` · ×${vista.escala.toFixed(1).replace('.', ',')}` : ''}
        </span>
        <button type="button" className="icono" onClick={() => escalar(1 / PASO)} disabled={vista.escala === 1} aria-label="Reducir">
          <Icono n="menos" />
        </button>
        <button type="button" className="icono" onClick={() => escalar(PASO)} disabled={vista.escala >= MAXIMO} aria-label="Ampliar">
          <Icono n="mas" />
        </button>
        <button type="button" className="secundario compacto" onClick={() => setVista(AJUSTADA)} disabled={vista.escala === 1}>
          Ajustar
        </button>
        {(origen === 'mini' || origen === null) && configuracionNube() && (
          <button
            type="button"
            className="secundario compacto"
            disabled={trayendo}
            onClick={() => {
              setTrayendo(true);
              void traerOriginal(hash).finally(() => {
                setTrayendo(false);
                setVersion((n) => n + 1);
              });
            }}
          >
            {trayendo ? 'Trayendo…' : origen === 'mini' ? 'Es la miniatura. Traer la foto entera' : 'Traer la foto'}
          </button>
        )}
      </div>
      {fotos.length > 1 && (
        <div className="visor-tira" role="group" aria-label="Elegir foto">
          {fotos.map((h, i) => (
            <button
              key={h}
              type="button"
              className={i === indice ? 'elegida' : ''}
              aria-pressed={i === indice}
              aria-label={`Foto ${i + 1} de ${fotos.length}`}
              onClick={() => elegir(i)}
            >
              <Mini hash={h} />
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

function Mini({ hash }: { hash: string }) {
  const { url } = useMedio(hash);
  return url ? <img src={url} alt="" /> : <span />;
}

const ENFOCABLES = 'button:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function Visor({
  fotos,
  inicial,
  cerrar,
}: {
  fotos: readonly string[];
  inicial: number;
  cerrar: () => void;
}) {
  const [indices, setIndices] = useState<readonly [number, number]>([
    inicial,
    (inicial + 1) % Math.max(1, fotos.length),
  ]);
  const [comparando, setComparando] = useState(false);
  const [activo, setActivo] = useState<0 | 1>(0);
  const caja = useRef<HTMLDivElement>(null);
  const [orden] = useState(reservar);
  const ordenes = [useRef<((t: string) => void) | null>(null), useRef<((t: string) => void) | null>(null)];
  const estado = useRef({ cerrar, activo, comparando, n: fotos.length });
  estado.current = { cerrar, activo, comparando, n: fotos.length };

  useEffect(() => {
    const antes = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const el = caja.current;
    const apilada = apilar(orden);
    el?.focus();
    const tecla = (e: KeyboardEvent) => {
      if (!el || !apilada.arriba()) return;
      const { cerrar: c, activo: a, comparando: dos, n } = estado.current;
      const panel = dos ? a : 0;
      if (e.key === 'Escape') {
        e.preventDefault();
        c();
      } else if (e.key === '+' || e.key === '=' || e.key === '-' || e.key === '0') {
        e.preventDefault();
        ordenes[panel].current?.(e.key === '=' ? '+' : e.key);
      } else if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && n > 1) {
        e.preventDefault();
        const paso = e.key === 'ArrowRight' ? 1 : n - 1;
        setIndices((v) => (panel === 0 ? [(v[0] + paso) % n, v[1]] : [v[0], (v[1] + paso) % n]));
      } else if (e.key === 'Tab') {
        const dentro = [...el.querySelectorAll<HTMLElement>(ENFOCABLES)].filter((x) => x.offsetParent !== null);
        if (dentro.length === 0) return;
        const primero = dentro[0];
        const ultimo = dentro[dentro.length - 1];
        const ahora = document.activeElement;
        if (!el.contains(ahora) || (e.shiftKey && (ahora === primero || ahora === el))) {
          e.preventDefault();
          (e.shiftKey ? ultimo : primero).focus();
        } else if (!e.shiftKey && ahora === ultimo) {
          e.preventDefault();
          primero.focus();
        }
      }
    };
    document.addEventListener('keydown', tecla);
    return () => {
      document.removeEventListener('keydown', tecla);
      apilada.quitar();
      if (antes && document.contains(antes)) antes.focus();
    };
    // Solo al montar: lo que cambia se lee de `estado`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const dos = comparando && fotos.length > 1;
  // Comparar una foto consigo misma no es comparar: al abrir el segundo lado se pone la siguiente.
  const alternar = () => {
    if (!dos) setIndices((v) => (v[0] === v[1] ? [v[0], (v[0] + 1) % fotos.length] : v));
    setActivo(0);
    setComparando(!dos);
  };
  // Fuera de la hoja: dentro quedaría debajo de su pie y recortado por lo que se desplaza.
  return createPortal(
    <div className={`visor ${dos ? 'comparando' : ''}`} role="dialog" aria-modal="true" aria-label="Fotos de la observación" ref={caja} tabIndex={-1}>
      <header className="visor-cabecera">
        <h2>{dos ? 'Comparar dos fotos' : 'Foto'}</h2>
        {fotos.length > 1 && (
          <button type="button" className="secundario compacto" aria-pressed={dos} onClick={alternar}>
            {dos ? 'Ver una sola' : 'Comparar dos'}
          </button>
        )}
        <button type="button" className="icono" onClick={cerrar} aria-label="Cerrar las fotos">
          <Icono n="cerrar" />
        </button>
      </header>
      <div className="visor-paneles">
        <Panel
          fotos={fotos}
          indice={indices[0]}
          elegir={(i) => setIndices((v) => [i, v[1]])}
          activo={!dos || activo === 0}
          activar={() => setActivo(0)}
          orden={ordenes[0]}
        />
        {dos && (
          <Panel
            fotos={fotos}
            indice={indices[1]}
            elegir={(i) => setIndices((v) => [v[0], i])}
            activo={activo === 1}
            activar={() => setActivo(1)}
            orden={ordenes[1]}
          />
        )}
      </div>
      <p className="visor-ayuda tenue">
        + y − amplían, 0 ajusta, ← → cambian de foto{dos ? ' en el lado marcado' : ''}, Esc cierra.
      </p>
    </div>,
    document.body,
  );
}
