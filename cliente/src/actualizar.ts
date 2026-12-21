// Cuándo entra una versión nueva de la aplicación.
//
// Hasta la versión publicada el trabajador de servicio se imponía solo (`autoUpdate`: saltarse
// la espera y tomar las páginas abiertas). El peligro no es teórico: la página que ya estaba
// abierta sigue ejecutando el código viejo, y lo que pida después con su nombre antiguo —el mapa,
// que se carga al abrirlo, o el trabajador de BirdNET o de imagen— ya no está en la caché nueva
// ni, en GitHub Pages, en el servidor. Sin cobertura, además, no hay a dónde ir a buscarlo.
//
// Ahora (`registerType: 'prompt'`) la versión nueva se instala y **espera**:
//
//   - entra sola la próxima vez que se abre el cuaderno con todas sus pestañas cerradas, que en
//     un teléfono es lo normal;
//   - o cuando la persona pulsa «Actualizar ahora», que solo se ofrece en el inicio, donde no
//     hay ningún formulario a medias. El registro no corre peligro en ningún caso: cada apunte
//     se escribe en su propia transacción, con `synchronous = FULL`.
//
// Si otra pestaña aplica la actualización, esta lo nota (`controllerchange`) y pide recargar en
// vez de seguir con código viejo bajo un trabajador nuevo.

import { useEffect, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';

export type EstadoVersion = 'al_dia' | 'nueva_lista' | 'cambiada_en_otra_pestana';

let estado: EstadoVersion = 'al_dia';
let aplicar: ((recargar?: boolean) => Promise<void>) | null = null;
const oyentes = new Set<(e: EstadoVersion) => void>();
const poner = (e: EstadoVersion) => {
  estado = e;
  for (const o of oyentes) o(e);
};

let arrancado = false;
let aplicandoAqui = false;

/** Registra el trabajador de servicio. Una vez por carga de página. */
export function arrancarActualizaciones(): void {
  if (arrancado || !('serviceWorker' in navigator)) return;
  arrancado = true;
  const teniaControlador = navigator.serviceWorker.controller !== null;
  aplicar = registerSW({
    immediate: true,
    onNeedRefresh: () => poner('nueva_lista'),
    // Sin esto, `registerSW` recarga **todas** las pestañas cuando la versión nueva toma el
    // control, y la que llega antes se queda el almacén (que es exclusivo): visto en el ensayo,
    // la pestaña en la que se pulsó «Actualizar ahora» acababa en «El cuaderno no abre» y la de
    // fondo con el cuaderno. Recarga solo la que lo pidió; las demás se enteran y esperan.
    onNeedReload: () => {
      if (aplicandoAqui) window.location.reload();
      else poner('cambiada_en_otra_pestana');
    },
    onRegisteredSW: (_url, registro) => {
      if (!registro) return;
      // Buscar versión nueva al volver a la aplicación, si hay red. Barato: una petición de sw.js.
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && navigator.onLine) void registro.update().catch(() => undefined);
      });
    },
  });
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // La primera instalación también cambia el controlador; eso no es una versión nueva.
    if (teniaControlador && !aplicandoAqui) poner('cambiada_en_otra_pestana');
  });
}

export async function actualizarAhora(): Promise<void> {
  if (!aplicar) return;
  aplicandoAqui = true;
  await aplicar(true);
}

export function useVersion(): EstadoVersion {
  const [e, setE] = useState(estado);
  useEffect(() => {
    oyentes.add(setE);
    return () => {
      oyentes.delete(setE);
    };
  }, []);
  return e;
}
