# Ensayo de actualización y mudanza en navegador (21-12-2026)

Ejecutado en el navegador integrado de la aplicación de escritorio (Chromium), con un perfil
aislado y solo datos ficticios. No se tocó el Cuaderno real, sus datos, ni ningún servicio remoto.

## Montaje

- Servidor estático de laboratorio en `localhost:5175` que sirve `/cuaderno-campo/` desde la
  carpeta que se le indique, sin cambiar de origen: así se pasa de una versión a otra como en
  GitHub Pages.
- Versión publicada: `git archive 3d9b9c0`, construida tal cual (`autoUpdate`).
- Candidata: `feat/sync-supabase`, construida con `--mode ensayo` (sin referencia al proyecto
  gestionado). Versiones «siguientes» = la candidata con un byte más en `sw.js`.
- Datos sembrados con la versión publicada, por la interfaz:
  - un cuaderno y una salida abierta;
  - dos observaciones con foto sintética (una con «Difusa 1 km») y una nota;
  - posición inyectada en 40.0001, -4.0002;
  - un modelo, un mapa y unas fichas ficticios metidos en sus carpetas de OPFS (`modelos/`,
    `mosaicos/`, `fichas/`).
- Fotos del almacenamiento (localStorage, árbol OPFS con tamaño y huella, cachés, trabajador)
  tomadas desde `/fuera.html`, con la aplicación cerrada.

## Resultados (ejecutado)

| Comprobación | Resultado |
|---|---|
| `sucesos.jsonl` de la copia antes y después de actualizar | idéntico byte a byte (10 líneas) |
| Fotos | mismas huellas |
| Modelo, mapa y fichas | mismos bytes; nada nuevo ni borrado fuera de `campo/` |
| Identificadores (`cdc.cuaderno`, `cdc.dispositivo`) | iguales |
| Base `campo/` | crece 12 KiB al abrir la candidata (tabla de originales y vista); las filas no cambian |
| Salida abierta | sigue abierta tras actualizar |
| Publicada → candidata, una pestaña abierta | la candidata **espera**; recargar no la activa |
| Publicada → candidata, sin pestañas | entra sola al abrir |
| Candidata → siguiente | espera; «Actualizar ahora» aparece solo en el inicio |
| Nota escrita mientras espera | se conserva tras «Actualizar ahora» |
| Dos pestañas | **fallo hallado y corregido** (abajo) |
| Mudanza `localhost` → `127.0.0.1` (dos orígenes reales) | aviso sin enlace hasta guardar copia; restaurada en el origen vacío; la comprobación da 11/11 apuntes, 2/2 observaciones, 2/2 notas y 2/2 fotos con la huella comprobada; la dirección antigua queda en «hecha» sin perder ningún fichero |

## Fallo hallado: dos pestañas

`vite-plugin-pwa`, en modo `prompt`, recarga **todas** las pestañas que vieron la versión en
espera cuando esta toma el control, salvo que se le pase `onNeedReload`. Como el almacén es
exclusivo, se lo quedaba la pestaña que recargaba antes. En el ensayo fue la de fondo, y la
pestaña donde se pulsó «Actualizar ahora» acabó en «El cuaderno no abre». No se perdió nada,
porque el bloqueo lo impide.

Corregido en `015c2aa`: solo recarga la pestaña que lo pidió. Repetido con el código corregido,
la pestaña que pulsó recarga con el cuaderno y la de fondo no recarga.

## Observaciones menores (sin corregir)

- La versión publicada no tiene aviso de versión. Quien la tenga abierta en segundo plano no
  recibe la candidata hasta cerrar todas sus pestañas. En un teléfono eso es lo normal.
- El aviso de mudanza y el de versión solo se ven en el inicio, y la aplicación se reabre dentro
  de la salida abierta. Con una salida de varios días abierta, el aviso tarda en verse.

## Sin ensayar

- Teléfono real (Android o iOS), aplicación instalada y GitHub Pages real.
- Firefox y Safari.
- Un modelo con cabecera válida: se comprobó que el fichero sobrevive, no que se cargue.
