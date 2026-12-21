# Tarea E · Accesibilidad y experiencia de campo

Fecha: 2026-12-21  
Rama auditada: `gemini/relevo`  
Entorno: Microsoft Edge en modo sin ventana (*headless*) con perfil temporal aislado (`.laboratorio/perfil-e`, puerto 9625 del protocolo de herramientas de desarrollo de Chromium, CDP) contra el servidor local de Vite (`http://127.0.0.1:5273/cuaderno-campo/`).  
Referencia de diseño contrastada: `cuaderno-diseno/ESPECIFICACION.md` (controles táctiles mínimos de 48 × 48 píxeles, acción principal abajo al alcance del pulgar, uso con una mano, alto contraste al sol, ampliación de texto al 200 % sin desbordamiento horizontal y mensajes claros).  
Script de medición: `.laboratorio/e-accesibilidad.mjs`. Volcado completo en formato de notación de objetos de JavaScript (JSON): [capturas-e/medidas-e.json](capturas-e/medidas-e.json).

---

## 1. Ejecutado

Se recorrieron 8 pantallas reales de la aplicación con datos sintéticos («Cuaderno Pas Auditoría», observador «Naturalista Prueba», salida «Vega de Pas, río Pandillo», 1 observación y 1 nota) midiendo directamente en el modelo de objetos del documento (DOM) real mediante `getBoundingClientRect()`, estilos computados `getComputedStyle()` para contraste según las Pautas de Accesibilidad para el Contenido Web (WCAG) 2.1 nivel AA (4,5:1 en texto normal y 3:1 en texto grande), desbordamiento horizontal (`scrollWidth > clientWidth`), nombres accesibles y navegación real por teclado (teclas `Tab` y `Escape` enviadas por CDP `Input.dispatchKeyEvent`). No se registró ningún error de consola ni excepción de página (`consoleErrors: 0`, `pageErrors: 0`).

### Tabla de medidas reales por pantalla

> Nota sobre el recuento de controles en **Nueva observación (`05-observacion`)**: con el bloque desplegable «Hongo (caracteres de campo)» cerrado, hay **15** controles visibles directamente (de los cuales 10 cumplen ≥ 48 × 48 px y 5 miden 44 px de alto: `Cerrar` y los 4 botones de «Posición pública»). El volcado automático también midió los 25 controles internos del `<details class="plegable">` cerrado (40 en total, 22 ≥ 48 × 48 px); los 6 `<input>` que el volcado marcó sin texto corresponden a elementos dentro del `<details>` cerrado (confirmado en `cliente/src/caracteres.tsx` que sí llevan `<label>` asociado al desplegarse).

| Pantalla | Controles interactivos (≥ 48×48 px / total) | Control más pequeño (selector exacto y tamaño W×H) | Desbordamiento horizontal (390 px / 1280 px / texto 200 % / pág. 200 %) | Contraste mínimo medido (habilitado, WCAG AA) | Controles visibles sin nombre accesible | Capturas (PNG) |
|---|---|---|---|---|---|---|
| **a) Alta** (`01-alta`) | **3 / 5** (3 ≥ 44 px) | `main > form.alta > p.restaurar:nth-of-type(2) > button.enlace` («Restaurar una copia»): **136,5 × 22,8 px** | 0 px / 0 px / 0 px / 0 px | **5,41:1** (`#ac4723` sobre `#faf9f2`, `h1.marca-titulo > i`) · 0 fallos | 0 | [390](capturas-e/01-alta-390.png), [200 %](capturas-e/01-alta-200texto.png), [1280](capturas-e/01-alta-1280.png) |
| **b) Inicio** (`02-inicio`) | **22 / 24** (23 ≥ 44 px) | `div > main > p.pie > a` («Diagnóstico del almacén»): **142 × 17 px** | 0 px / 0 px / 0 px / **+70 px** (recorta «Restaurar…») | **4,91:1** (`#8a5d0c` sobre `#f7ecd5`, `div.aviso.flojo`) · 0 fallos texto (sí icono `+`: ~1,07:1) | 0 | [390](capturas-e/02-inicio-390.png), [oscuro](capturas-e/02-inicio-oscuro-390.png), [200 %](capturas-e/02-inicio-200texto.png), [1280](capturas-e/02-inicio-1280.png) |
| **c) Salida abierta** (`03-salida`) | **4 / 6** (6 ≥ 44 px) | `div > main > header.barra > button.icono:nth-of-type(1)` («Volver»): **44 × 44 px** | 0 px / 0 px / **recorte dcha.** (`+ Observación`) / **recorte dcha.** | **4,91:1** (`#8a5d0c` sobre `#f7ecd5`, `div.aviso.flojo`) · 0 fallos | 0 | [390](capturas-e/03-salida-390.png), [200 %](capturas-e/03-salida-200texto.png), [1280](capturas-e/03-salida-1280.png) |
| **d1) Nueva nota** (`04-nota`) | **2 / 3** (3 ≥ 44 px) | `main > div.hoja:nth-of-type(3) > header.hoja-cabecera > button.icono` («Cerrar»): **44 × 44 px** | 0 px / 0 px / 0 px / 0 px | **5,71:1** (`#466a5f` sobre `#faf9f2`, `label > small`) · 0 fallos | 0 | [390](capturas-e/04-nota-390.png), [200 %](capturas-e/04-nota-200texto.png), [1280](capturas-e/04-nota-1280.png) |
| **d2) Nueva observación** (`05-observacion`) | **10 / 15** visibles (22 / 40 con desplegable) | `main > div.hoja:nth-of-type(4) > header.hoja-cabecera > button.icono` («Cerrar»): **44 × 44 px** | 0 px / 0 px / 0 px (7 controles en desplegable recortados) / **+64 px** en `.hoja-cuerpo` | **5,13:1** (`#466a5f` sobre `#e3f0e8`, `div.gps.grande.bien > span.tenue`) · 0 fallos | 0 visibles (ver nota) | [390](capturas-e/05-observacion-390.png), [sin GPS](capturas-e/05-observacion-sin-gps-390.png), [200 %](capturas-e/05-observacion-200texto.png), [1280](capturas-e/05-observacion-1280.png) |
| **e) Cuenta y sincronización** (`06-nube`) | **2 / 3** (3 ≥ 44 px) | `main > div.hoja > header.hoja-cabecera > button.icono` («Cerrar»): **44 × 44 px** | 0 px / 0 px / 0 px / 0 px (recorta `Cerrar`) | **5,71:1** (`#466a5f` sobre `#faf9f2`, `p.tenue`) · 0 fallos texto | 0 | [390](capturas-e/06-nube-390.png), [200 %](capturas-e/06-nube-200texto.png), [1280](capturas-e/06-nube-1280.png) |
| **f1) Series** (`07-series`) | **2 / 12** (12 ≥ 44 px) | `main > div.hoja > header.hoja-cabecera > button.icono` («Cerrar»): **44 × 44 px** | 0 px / 0 px / **+43 px** en `.hoja-cuerpo` / **+24 px** en `.hoja-cuerpo` | **5,71:1** (`#466a5f` sobre `#faf9f2`, `div.campo > small`) · 0 fallos | 0 | [390](capturas-e/07-series-390.png), [200 %](capturas-e/07-series-200texto.png), [1280](capturas-e/07-series-1280.png) |
| **f2) Modelos y fichas** (`08-modelos`) | **7 / 8** (8 ≥ 44 px) | `main > div.hoja > header.hoja-cabecera > button.icono` («Cerrar»): **44 × 44 px** | 0 px / 0 px / 0 px / 0 px | **5,71:1** (`#466a5f` sobre `#faf9f2`, `p.tenue`) · 0 fallos | 0 | [390](capturas-e/08-modelos-390.png), [200 %](capturas-e/08-modelos-200texto.png), [1280](capturas-e/08-modelos-1280.png) |

**Comprobación adicional de contraste en modo oscuro (`prefers-color-scheme: dark` en `02-inicio`):** contraste mínimo medido **6,82:1** (`#a3b8ae` sobre `#1c2e27` en `span.etiqueta`), 0 incumplimientos de contraste de texto ([02-inicio-oscuro-390.png](capturas-e/02-inicio-oscuro-390.png)).

---

## 2. Incumplimientos y hallazgos ordenados por gravedad

### Gravedad alta

#### `G-E-01` · Recorte del botón principal `+ Observación` al ampliar el texto al 200 % en móvil (y desbordamientos en ampliación)
- **Categoría:** Ejecutado.
- **Selector CSS exacto:** `div > main > nav.acciones > button.primario:nth-of-type(2)` (en `03-salida`), además de `div.hoja > div.hoja-cuerpo` en `07-series` y `section.lista.copia > div.botones` en `02-inicio`.
- **Medida real:**
  - En **Salida abierta** con texto al 200 % sobre 390 × 844 px, el botón principal `+ Observación` se desborda por el borde derecho (`clippedRight: true`) y queda visualmente cortado en «+ Observa» porque `.acciones` (`cliente/src/estilo.css:804-817`) es `display: flex` sin `flex-wrap: wrap`.
  - En **Series** con texto al 200 % sobre 390 × 844 px, `.hoja-cuerpo` desborda horizontalmente **+43 px** (`scrollWidth > clientWidth`).
  - Con ampliación de página al 200 % (ancho útil 195 px), **Inicio** desborda **+70 px** en `CopiaSeguridad` (`button.secundario` «Restaurar…» recortado) y **Nueva observación** desborda **+64 px** en `.hoja-cuerpo` (rejilla `.dos` con columna fija `96px`).
- **Evidencia:** [03-salida-200texto.png](capturas-e/03-salida-200texto.png), [07-series-200texto.png](capturas-e/07-series-200texto.png), [05-observacion-200texto.png](capturas-e/05-observacion-200texto.png).
- **Incumplimiento:** WCAG 2.1 criterio 1.4.4 (Redimensionar texto al 200 %) y `ESPECIFICACION.md` («Con la letra al 200 % no hay desbordamiento horizontal»).

#### `G-E-02` · Fuga de foco fuera de los diálogos modales de captura y ausencia de cierre con `Escape` y `aria-modal="true"`
- **Categoría:** Ejecutado.
- **Selector CSS exacto:** `main > div.hoja` (`role="dialog"`, `aria-modal: null`).
- **Medida real:**
  - Al recorrer con tecla `Tab` real vía CDP en **Nueva nota** (`04-nota`, 16 pasos) y **Nueva observación** (`05-observacion`, 17 pasos), el foco se escapa fuera de `.hoja` (`leakedOutsideHoja: true`) y alcanza controles de `<PantallaSalida>` situados por detrás del diálogo. Ocurre porque en `cliente/src/aplicacion.tsx:1922-1974` las hojas se montan como hermanas de `<PantallaSalida>` sin atributo `inert` ni trampa de foco.
  - Al pulsar `Escape` en `06-nube`, el diálogo no se cierra (`closedByEscape: false`).
  - Ninguna `.hoja` declara `aria-modal="true"` (`cliente/src/piezas.tsx:305`).
- **Evidencia:** [capturas-e/medidas-e.json](capturas-e/medidas-e.json) (`tabOrder.leakedOutsideHoja`, `escapeKeyCheck`).
- **Incumplimiento:** WCAG 2.1 criterio 2.4.3 (Orden del foco) y patrón modal de las Aplicaciones de Internet Enriquecidas Accesibles (ARIA).

#### `G-E-03` · Estado de «GPS: permiso denegado» irrecuperable sin recargar toda la aplicación
- **Categoría:** Ejecutado.
- **Selector CSS exacto:** `div.hoja > div.hoja-cuerpo > div.gps.grande.mal` y `div > main > div.gps.mal`.
- **Medida real:** Al abrir una salida sin permiso de sistema de posicionamiento global (GPS), la aplicación muestra `GPS: permiso denegado` y deshabilita `Guardar observación` (`saveDisabled: true`). Tras conceder el permiso de geolocalización al navegador, la pantalla sigue bloqueada en `GPS: permiso denegado` (`afterGrantWithoutReload: "GPS: permiso denegado"`) y no existe ningún botón «Reintentar GPS». Además, en `cliente/src/aplicacion.tsx:1789` `useGps(campo?.abierta != null || ...)` mantiene el vigilante encendido mientras la salida esté abierta, de modo que ni siquiera volver a Inicio y entrar de nuevo relanza `watchPosition`: obliga a recargar la aplicación completa.
- **Evidencia:** [05-observacion-sin-gps-390.png](capturas-e/05-observacion-sin-gps-390.png), [07-series-390.png](capturas-e/07-series-390.png), `medidas-e.json` (`gpsDeniedMessage`).

---

### Gravedad media

#### `G-E-04` · Botones primarios sin estilo en «Cuenta y sincronización» y «Modelos y fichas» por clase CSS inexistente (`principal` en vez de `primario`)
- **Categoría:** Ejecutado + Comprobado por lectura.
- **Selectores CSS exactos:**
  - `div.hoja-cuerpo > section.nube-bloque > button.principal` («Pedir código de acceso» en `cliente/src/pantalla-nube.tsx:175` y «Entrar» en línea 193).
  - `div.hoja-cuerpo > div.tarjeta.destacada > button.principal` («Traer BirdNET+ V3.0» en `cliente/src/pantalla-modelos.tsx:86`).
- **Medida real:** `cliente/src/estilo.css` define `.primario`, no `.principal`. Como resultado, estos botones primarios heredan `background: transparent; border: 1px solid transparent;` y parecen texto plano sin caja ni affordance de botón (en `06-nube-390.png`, estando deshabilitado con `opacity: 0.4`, «Pedir código de acceso» apenas se distingue del fondo).
- **Evidencia:** [06-nube-390.png](capturas-e/06-nube-390.png), [08-modelos-390.png](capturas-e/08-modelos-390.png).

#### `G-E-05` · Controles interactivos por debajo del mínimo táctil de 48 × 48 px de `ESPECIFICACION.md` (y tres por debajo de 44 × 44 px)
- **Categoría:** Ejecutado.
- **Selectores CSS exactos y medidas reales en 390 × 844 px:**
  - **Por debajo de 44 px (incumplen también el umbral mínimo habitual de 44 px):**
    - `div > main > p.pie > a` («Diagnóstico del almacén» en Inicio): **`142 × 17 px`**.
    - `main > form.alta > p.restaurar:nth-of-type(2) > button.enlace` («Restaurar una copia» en Alta): **`136,5 × 22,8 px`**.
    - `main > form.alta > p.restaurar:nth-of-type(3) > button.enlace` («Traerlo de la nube» en Alta): **`124,1 × 22,8 px`**.
    - Por lectura de `cliente/src/estilo.css`: `.secundario.compacto` (`min-height: 40px`) y `.ficha-idiomas button` (`min-height: 2.2rem` ≈ 35,2 px).
  - **Entre 44 px y 47,9 px (incumplen el mínimo de 48 × 48 px de `ESPECIFICACION.md`):**
    - Botones `.icono`: **`44 × 44 px`** en «Volver» y «Ver en el mapa» (`03-salida`) y en el botón «Cerrar» de todas las hojas (`04-nota`, `05-observacion`, `06-nube`, `07-series`, `08-modelos`).
    - Botones `.segmentos button`: **`44 px` de alto** en los 9 selectores de `07-series` (`84,7 × 44 px` a `175,8 × 44 px`), los 4 botones de «Posición pública» en `05-observacion` (`175,8 × 44 px`) y los 13 botones dentro del desplegable «Hongo» (`72,6 × 44 px` a `161,2 × 44 px`).
    - `section.lista.copia > label.enlace.comprobar-copia` en Inicio: **`315,4 × 44 px`**.
- **Evidencia:** [01-alta-390.png](capturas-e/01-alta-390.png), [02-inicio-390.png](capturas-e/02-inicio-390.png), [03-salida-390.png](capturas-e/03-salida-390.png), [05-observacion-390.png](capturas-e/05-observacion-390.png), [07-series-390.png](capturas-e/07-series-390.png).

#### `G-E-06` · Icono `+` del botón «Empezar salida» con contraste insuficiente (~1,07:1) sobre fondo teja
- **Categoría:** Ejecutado + Comprobado por lectura.
- **Selector CSS exacto:** `form.tarjeta.nueva > button.primario > svg`.
- **Medida real:** La regla `.tarjeta svg { color: var(--tenue); }` (`cliente/src/estilo.css:555`) sobrescribe el color blanco del icono `+` dentro del botón primario de la tarjeta de nueva salida, pintándolo en `#466a5f` sobre `#ac4723` (contraste aproximado **1,07:1**, frente al mínimo de **3:1** exigido por WCAG 2.1 criterio 1.4.11 para gráficos y componentes de interfaz).
- **Evidencia:** [02-inicio-390.png](capturas-e/02-inicio-390.png).

#### `G-E-07` · Avisos sin regiones vivas ARIA (`role="alert"` / `aria-live`), sin confirmación visible de guardado y sin captura de error al guardar notas
- **Categoría:** Ejecutado + Comprobado por lectura.
- **Selectores CSS exactos:** `div.aviso.flojo`, `div.aviso.mal`, `div.aviso.bien` (`cliente/src/piezas.tsx:276-289`).
- **Medida real:** Todos los avisos inspeccionados en el DOM tienen `role: null` y `ariaLive: null`, por lo que los lectores de pantalla no anuncian automáticamente errores ni advertencias (como la falta de persistencia del almacenamiento). Además, tras guardar una observación o una nota no aparece la confirmación «✓ Guardado en el teléfono» descrita en `ESPECIFICACION.md`, y en `HojaNota` (`cliente/src/aplicacion.tsx:1390`) la promesa `anotarNota(...).then(hecho)` carece de `.catch(...)`, por lo que un error de escritura dejaría el botón deshabilitado en silencio.
- **Evidencia:** `medidas-e.json` (`avisos`), [02-inicio-390.png](capturas-e/02-inicio-390.png), [04-nota-390.png](capturas-e/04-nota-390.png).

#### `G-E-08` · Faltan la variante de alto contraste al sol (`.sol`), el texto «Grabando» y el respeto de `prefers-reduced-motion` en el grabador de audio
- **Categoría:** Comprobado por lectura.
- **Ubicación:** `cliente/src/estilo.css:466-471, 977-987` y `cliente/src/aplicacion.tsx:258-269`.
- **Detalle:** Frente a `ESPECIFICACION.md`:
  1. No existe la variante `.sol` (negro sobre blanco con divisores más oscuros) para lectura bajo sol directo.
  2. Durante la grabación de audio (`Grabador`), se muestra un punto rojo animado y el tiempo (`00:12`), pero falta la palabra «Grabando» («Grabando 0:12») exigida para no depender solo del color y el icono.
  3. La regla `@media (prefers-reduced-motion: reduce)` detiene `.pulso` (GPS), pero no detiene la animación `@keyframes latido` de `.grabador .punto`.

---

### Gravedad baja

#### `G-E-09` · Ausencia de encabezado `<h1>` en las hojas a pantalla completa
- **Categoría:** Ejecutado.
- **Selector CSS exacto:** `div.hoja > header.hoja-cabecera > h2`.
- **Medida real:** En `06-nube`, `07-series` y `08-modelos` (que reemplazan completamente el contenido de `<main>`), el conteo de encabezados de nivel 1 es `h1Count: 0`; el documento comienza directamente en `<h2>`.
- **Evidencia:** `medidas-e.json` (`h1Count`, `headings`).

#### `G-E-10` · Ausencia de estilo `:focus-visible` dedicado en botones/enlaces y referencia a ruta interna del repositorio en `PantallaNube`
- **Categoría:** Ejecutado.
- **Selectores CSS exactos:** `button`, `a`, `summary` (foco) y `div.hoja-cuerpo > p.ayuda > code` (`docs/privacidad/datos.md` en `06-nube`).
- **Medida real:** Al tabular, los campos `input`/`textarea`/`select` muestran el anillo teja definido (`outline: 2px solid rgb(172, 71, 35)`), mientras que botones y enlaces dependen del `outline: auto 1px rgb(16, 16, 16)` por defecto del navegador, poco visible sobre el botón primario teja o en exteriores. En `06-nube`, el texto de privacidad menciona `docs/privacidad/datos.md` como código plano no enlazado.
- **Evidencia:** [06-nube-390.png](capturas-e/06-nube-390.png), `medidas-e.json` (`tabOrder.sample`).

---

## 3. Evaluación de claridad de mensajes (guardado, error y recuperación)

| Situación | Mensaje real observado / leído | Valoración de claridad y recuperación |
|---|---|---|
| **Almacenamiento no persistente** (`02-inicio`, `03-salida`) | *«El navegador no garantiza el cuaderno: puede borrarlo si el teléfono se queda sin espacio. Instálalo en la pantalla de inicio.»* | **Claro y accionable** en lenguaje llano. Mejora pendiente: añadir `role="status"` y enlazar/explicar cómo instalar cuando el navegador no ofrece botón automático (por ejemplo, iOS Safari). |
| **GPS denegado al registrar observación** (`05-observacion-sin-gps`) | *«GPS: permiso denegado»* + ayuda al pie: *«Sin posición no se guarda una observación: la incertidumbre de la coordenada es obligatoria y no se inventa. Si no llega el arreglo, apunta una nota.»* | **Excelente explicación de causa y alternativa** (apuntar una nota). **Fallo de recuperación (`G-E-03`):** no ofrece botón para reintentar tras conceder el permiso. |
| **GPS denegado en Series** (`07-series`) | *«Sin posición no hay centro. Elige un sitio de la lista: son los centros de las salidas ya escritas, y sirven para consultar en casa.»* | **Muy claro** y ofrece salida útil inmediata. |
| **Copia de seguridad y restauración** (`cliente/src/aplicacion.tsx:435-583`) | Detalla nombre del archivo, tamaño, número de sucesos/medios guardados, repetidos o dañados y si el cuaderno es propio o ajeno. | **Muy claro y tranquilizador** (*«Restaurar no borra nada: añade lo que falte»*). Falta `role="status"` / `role="alert"` en el `Aviso` resultante. |
| **Bloqueo por otra pestaña** (`Atascado`, `aplicacion.tsx:1696-1714`) | Explica que el almacén es exclusivo por pestaña, asegura que no se ha perdido nada y ofrece botón `Reintentar`. | **Muy claro y recuperable**. |
| **Guardado de observación y nota** (`HojaObservacion`, `HojaNota`) | Cierra la hoja y vuelve a la línea de tiempo sin aviso explícito de confirmación. En `HojaNota` no hay manejo visible de error si falla `anotarNota`. | **Mejorable (`G-E-07`):** falta confirmación explícita «✓ Guardado en el teléfono» y captura de error en `HojaNota`. |

---

## 4. Simulado

- **Posición GPS en `05-observacion` y `03-salida`:** inyectada mediante el protocolo de herramientas de desarrollo de Chromium (`Emulation.setGeolocationOverride` con latitud `43.15812`, longitud `-3.78145`, precisión `±8 m`) tras conceder el permiso de geolocalización con `Browser.grantPermissions`, para poder probar la pantalla de observación con arreglo válido y guardar una observación sintética.
- **Ampliación de texto al 200 % y zoom de página al 200 %:** simulados mediante `document.documentElement.style.fontSize = "200%"` sobre 390 × 844 px (equivalente a ampliación de fuente del sistema al 200 %) y mediante viewport CSS de 195 × 422 px con `deviceScaleFactor: 4` (equivalente a zoom de página 200 % sobre 390 px).
- **Modo oscuro:** simulado mediante `Emulation.setEmulatedMedia` (`prefers-color-scheme: dark`).

---

## 5. Comprobado por lectura

- `cuaderno-diseno/ESPECIFICACION.md`: contraste de requisitos visuales y de campo (mínimo 48 × 48 px, barra al alcance del pulgar, variante `.sol`, grabación con color + texto + tiempo, confirmación «✓ Guardado en el teléfono», cero desbordamiento al 200 %).
- `cliente/src/estilo.css`: verificación de tamaños mínimos (`.icono` 44 px, `.segmentos button` 44 px, `.secundario.compacto` 40 px, `.ficha-idiomas button` 2.2 rem), ausencia de `.principal` y `.sol`, regla `.tarjeta svg` (`G-E-06`) y `@media (prefers-reduced-motion: reduce)` (`G-E-08`).
- `cliente/src/piezas.tsx`: revisión de `Aviso` (sin `role` ni `aria-live`), `Hoja` (`role="dialog"` sin `aria-modal` ni manejo de `Escape`) y `Gps`.
- `cliente/src/aplicacion.tsx`, `cliente/src/pantalla-nube.tsx`, `cliente/src/pantalla-modelos.tsx`, `cliente/src/caracteres.tsx` y `cliente/src/gps.ts`: confirmación de nombres accesibles en `<details class="plegable">`, clase `principal`, falta de `.catch` en `HojaNota`, y ciclo de vida de `useGps` ante `PERMISSION_DENIED`.

---

## 6. Pendiente

- **Pruebas con lector de pantalla real** (NVDA —Acceso No Visual al Escritorio— en Windows y TalkBack en Android) para validar la lectura real de anuncios dinámicos, encabezados, listas de sugerencias de taxones y el recorrido de hojas modales.
- **Uso con una sola mano y guantes finos en un teléfono físico** (ergonomía real del pulgar en pantallas de 6–6,7 pulgadas, barra inferior gestual de Android y comportamiento del teclado virtual sobre los pies fijos `.hoja-pie`).
- **Legibilidad en exteriores bajo luz solar directa** (reflejos, brillo de pantalla real y validación de la futura variante `.sol`).
- **Aplicación Web Progresiva (PWA) instalada en Android/iOS:** verificación real de `safe-area-inset-bottom`, persistencia real del almacenamiento tras instalar y permiso de micrófono/cámara en campo sin cobertura.
