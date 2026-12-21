# Inventario de licencias del Cuaderno de campo

Objetivo: saber qué piezas permiten una edición comercial y cuáles no. No es asesoramiento legal;
las conclusiones marcadas «sin acreditar» o «por verificar» necesitan revisión jurídica.

Convención de evidencia en todo el documento:

- **[local]** comprobado en un fichero del repositorio o de `node_modules` (se cita la ruta).
- **[fuente]** según la fuente publicada (se cita la URL). No se ha abierto la URL en esta
  revisión: la URL indica dónde comprobarlo, no que se haya comprobado hoy.
- **[sin acreditar]** no hay fichero ni URL concreta que lo respalde.

Fecha de la revisión: 2026-12-20. Rama `feat/sync-supabase`.

## 0. Licencia del propio código

El repositorio **no tiene fichero `LICENSE`** [local: raíz del repositorio; README.md, final de
«Fuentes y licencias»: «La licencia del código está sin decidir»]. `package.json` declara
`"private": true` y en `description` «Cuaderno de campo digital. Local primero, con
sincronización opcional (ver README).», y el README ya distingue entre edición personal y
edición comercial. **Decisión pendiente del titular**: hasta que se elija licencia y se
publique el fichero `LICENSE`, nadie más tiene permiso de uso sobre el código propio.

## 1. Dependencias de ejecución del paquete del cliente

Fuente de versiones y licencias: `package.json` («dependencies»), `package-lock.json` y
`node_modules/<paquete>/package.json` [local]. Las versiones de `package.json` están fijadas
salvo `exifr` (`^7.1.3`).

| Paquete | Versión instalada | Licencia | Evidencia | ¿Uso comercial? | Atribución exigida |
|---|---|---|---|---|---|
| react | 19.2.8 | MIT | [local] `node_modules/react/package.json`, `LICENSE` | Sí | Conservar el aviso de copyright y el texto MIT en las copias |
| react-dom | 19.2.8 | MIT | [local] `node_modules/react-dom/LICENSE` | Sí | Ídem |
| maplibre-gl | 6.7.0 | BSD-3-Clause | [local] `node_modules/maplibre-gl/LICENSE.txt` | Sí | Reproducir el aviso y la cláusula en las distribuciones binarias; no usar el nombre de los autores para promocionar |
| pmtiles | 4.5.0 | BSD-3-Clause | [local] `node_modules/pmtiles/package.json` (campo `license`; no hay fichero LICENSE en el paquete) y `package-lock.json` | Sí | Ídem; el texto de licencia hay que tomarlo del repositorio del proyecto, porque el paquete no lo trae |
| onnxruntime-web | 1.29.0 | MIT | [local] `node_modules/onnxruntime-web/package.json` y `package-lock.json`; no trae fichero LICENSE ni de avisos de terceros en la raíz del paquete | Sí | Aviso MIT. Arrastra binarios WebAssembly (`dist/ort-wasm-simd-threaded*.wasm`) cuyas dependencias internas no se han inventariado: **sin acreditar** el listado de avisos de terceros |
| @tensorflow/tfjs | 4.22.0 | Apache-2.0 | [local] `node_modules/@tensorflow/tfjs/package.json`; trae `tfjs-core`, `tfjs-converter`, `tfjs-layers`, `tfjs-backend-cpu`, `tfjs-backend-webgl`, `tfjs-data` | Sí | Conservar la licencia y los avisos NOTICE si los hay; indicar los cambios si se modifica. En el cliente solo lo usa el trabajador de BirdNET V2.4 (`cliente/src/birdnet/trabajador.ts`) |
| wa-sqlite | 1.0.0 | MIT | [local] `node_modules/wa-sqlite/LICENSE` («Copyright (c) 2023 Roy T. Hashimoto»); el `package.json` y el `package-lock.json` **no** declaran campo `license` | Sí | Aviso MIT. SQLite en sí es de dominio público [fuente: https://www.sqlite.org/copyright.html] |
| exifr | 7.1.3 | MIT | [local] `node_modules/exifr/package.json`, `LICENSE` | Sí | Aviso MIT |
| @supabase/supabase-js | 2.120.1 | MIT | [local] `node_modules/@supabase/supabase-js/package.json` y su fichero `LICENSE` | Sí | Aviso MIT |
| tus-js-client | 4.3.1 | MIT | [local] `node_modules/tus-js-client/package.json` y su fichero `LICENSE` | Sí | Aviso MIT |

Dependencias de desarrollo (`@types/react`, `@types/react-dom`, `@vitejs/plugin-react`,
`typescript`, `vite`, `vite-plugin-pwa`, `vitest`): no van en el paquete servido, solo en la
construcción [local: `package.json`]. Licencia no inventariada una a una; por verificar con una
herramienta de auditoría sobre el árbol completo de `package-lock.json`.

**Limitación:** esta tabla cubre las dependencias directas. Las dependencias transitivas que
acaban dentro del bundle (por ejemplo las de `vite-plugin-pwa`/Workbox, si se incluyen en el
trabajador de servicio) **no se han auditado**. Pendiente: generar el informe de licencias del
árbol completo antes de publicar.

## 2. Modelos y pesos

| Pieza | Fuente | Versión | Licencia | Veredicto comercial | ¿En el paquete servido? |
|---|---|---|---|---|---|
| BirdNET+ V3.0 (audio, geomodelo V3.0.5 y etiquetas) | Zenodo 24362980, https://doi.org/10.5281/zenodo.24362980 | 3.0.1 (19-11-2026) | Apache-2.0 con política de uso aceptable | **Permitido**, con condiciones (ver abajo) | **Sí**: el flujo de GitHub Pages lo genera en `dist/modelos/birdnet-3.0.modelo`, fuera de la precarga |
| BirdNET V2.4 (pesos TensorFlow Lite/TF.js) | repositorio BirdNET-Analyzer (Cornell Lab / Chemnitz) | 2.4 | CC BY-NC-SA 4.0 | **Prohibido** (no comercial; las obras derivadas heredan la licencia) | No. Se empaqueta en local (`datos/birdnet/empaquetar.py`) y se mete a mano; no va en el repositorio ni en Pages. El código que lo carga sí está en el cliente |
| PlantCLEF 2024 (ViT-B/14 DINOv2 afinado) | Zenodo 10848263 | 2024 | CC BY 4.0 | **Permitido** con atribución | No (370 MB en coma flotante, 97 MB cuantizado). Se genera en local con `datos/imagen/exportar.py` y se mete como `.modelo` |
| FungiTastic / Danish Fungi (ViT-B/16, 2.829 hongos) | Hugging Face, grupo BVRA | no fijada en el repositorio | CC BY-NC 4.0 (pesos y metadatos del conjunto) | **Prohibido** (no comercial) | No. Ídem PlantCLEF |
| ONNX Runtime Web | npm `onnxruntime-web` | 1.29.0 | MIT | Permitido | Sí (código y `.wasm` en el bundle) |
| TensorFlow.js | npm `@tensorflow/tfjs` | 4.22.0 | Apache-2.0 | Permitido | Sí (código; solo lo necesita V2.4) |

Evidencia:

- BirdNET+ V3.0: [local] `datos/birdnet/empaquetar_v3.py` (dirección, huellas SHA-256, licencia
  y cita). **[fuente, comprobado el 20-12-2026]** la ficha de Zenodo
  (`https://zenodo.org/api/records/24362980`) declara la licencia `apache2.0`, versión 3.0.1, y
  el registro incluye `MODEL_LICENSE.txt` (Apache 2.0, «cubre los pesos entrenados») y
  `ACCEPTABLE_USE.txt`, leídos en origen. La política de uso aceptable dice de sí misma que «no
  añade condiciones a la licencia». Pide no facilitar la caza furtiva, la vigilancia de personas
  ni el uso militar, y no usar los nombres «BirdNET», «BirdNET+» o «BirdNET V3.0» de forma que
  sugiera respaldo del proyecto original. Esto último **condiciona el nombre comercial y la
  publicidad** del producto: se puede decir qué modelo se usa; no se puede llamar así a la
  aplicación.
- BirdNET V2.4: [local] `README.md` («sus pesos están bajo CC BY-NC-SA 4.0»). [fuente]
  https://github.com/kahst/BirdNET-Analyzer (comprobar licencia de los pesos).
- PlantCLEF 2024: [local] `README.md`. **[fuente, comprobado el 20-12-2026]** la ficha de Zenodo
  (`https://zenodo.org/api/records/10848263`) declara la licencia `cc-by-4.0`.
- FungiTastic: [local] `README.md`. [fuente] Hugging Face del grupo BVRA (URL exacta del modelo
  no fijada en el repositorio: **sin acreditar** el enlace).
- ONNX Runtime Web y TensorFlow.js: [local] campo `license` de sus `package.json`.

Nota sobre PlantCLEF 2024: es un DINOv2 de Meta afinado. El repositorio de DINOv2 lleva un
fichero `LICENSE` Apache 2.0 [fuente, comprobado el 20-12-2026:
`https://github.com/facebookresearch/dinov2`]; su README menciona además una licencia no
comercial para un modelo concreto de rayos X, que no es el que usa PlantCLEF. Queda **sin
acreditar** la licencia de las imágenes de Pl@ntNet con que se entrenó: los pesos se publican
bajo CC BY 4.0, pero conviene revisión legal antes de vender el reconocimiento de plantas.

## 3. Datos y conjuntos

| Pieza | Origen | Licencia | Evidencia | Veredicto comercial | ¿Se sirve? |
|---|---|---|---|---|---|
| Árbol de taxones de aves (`datos/backbone/aves.tsv`, 18.481 taxones) | Backbone de GBIF, conjunto `d7dddbf4-2cf0-4f39-9b2a-bb099caae36c`, publicado el 2023-08-28, descargado el 2026-09-04 | **Sin acreditar** en el repositorio. [fuente] El conjunto «GBIF Backbone Taxonomy» se publica bajo CC0 1.0 según su ficha: https://www.gbif.org/dataset/d7dddbf4-2cf0-4f39-9b2a-bb099caae36c (verificar) | [local] `datos/backbone/version.json`, `datos/backbone/descargar_aves.py` (descarga vía `https://api.gbif.org/v1`) | Probablemente permitido (CC0); confirmar | Sí, empaquetado en el cliente |
| `datos/birdnet/V3.0/etiquetas.tsv` (10.064 etiquetas) | Etiquetas de BirdNET+ V3.0 emparejadas con GBIF por `datos/birdnet/emparejar.py`; columna `origen`: 7.956 `aves_local`, 2.085 `gbif_match`, 23 `manual` | Derivado de etiquetas Apache-2.0 (BirdNET+) y de datos de GBIF; además hay 23 correcciones manuales propias (`datos/birdnet/V3.0/clases_manuales.tsv`) | [local] conteo de la columna `origen`; `empaquetar_v3.py` | Permitido si se cumplen las dos licencias de origen | Sí (dentro del `.modelo` y del cliente) |
| Fichas de especie (resúmenes) | Wikipedia, vía `datos/fichas/generar.py` | CC BY-SA 4.0 [fuente: https://creativecommons.org/licenses/by-sa/4.0/] | [local] `README.md` (cada ficha lleva título, URL y fecha de revisión) | Permitido **con atribución y misma licencia para el texto derivado** (copyleft: el texto de las fichas queda en CC BY-SA, aunque el código no lo esté) | Paquete generado en casa, no en el repositorio |
| Nombres por idioma | Wikidata | CC0 [fuente: https://www.wikidata.org/wiki/Wikidata:Licensing] | [local] `README.md` | Permitido | Ídem |
| Mosaicos del mapa | Basemap de Protomaps sobre OpenStreetMap, vía `datos/mosaicos/extraer.py` | ODbL 1.0 (datos de OpenStreetMap); atribución en los metadatos del `.pmtiles` | [local] `datos/mosaicos/extraer.py`, `README.md` | Permitido con atribución visible y compartir igual **la base de datos** si se modifica y se publica. El **estilo y las herramientas de Protomaps** tienen su propia licencia, no revisada: **sin acreditar** la licencia del estilo propio de `cliente/src/mapa/estilo.ts` (se declara derivado de los estilos de Protomaps) y de los mosaicos prefabricados de Protomaps | Se generan en casa y se meten como mapa |
| Glifos de rótulos (Noto Sans Regular y Medium, SDF) | Proyecto Noto | SIL Open Font License 1.1 | [local] `cliente/public/glifos/OFL.txt` («Copyright 2022 The Noto Project Authors») | Permitido; la fuente no puede venderse sola y la licencia debe acompañarla | Sí (`cliente/public/glifos/`) |

El cliente no incluye por ahora un aviso de atribución agregado (BirdNET, Wikipedia, OSM, GBIF) en
una pantalla de «Acerca de»: [local] hay referencias a atribución en `cliente/src/mapa/`,
`cliente/src/fichas/almacen.ts`, `cliente/src/pantalla-modelos.tsx`; la completitud de lo que se
muestra al usuario **no se ha verificado**.

## 4. Ilustraciones e iconos

| Pieza | Origen | Evidencia | Estado |
|---|---|---|---|
| Petirrojo (logo) | Comentario en `cliente/src/piezas.tsx`: «The robin, shared logo of the sibling projects (estilo-comun/logo.py)»: logo propio compartido por los proyectos hermanos de Terra Aperta | [local] `cliente/src/piezas.tsx`, función `Petirrojo` | Propio según el comentario. Sin documento de autoría ni cesión: confirmar que el titular es el mismo que el del cuaderno |
| Iconos de la aplicación `icono-192.png`, `icono-512.png`, `icono-apple-180.png`, `icono-recortable-512.png` | Generados con Pillow por `herramientas/iconos.py` (curvas de nivel dibujadas por código) | [local] `herramientas/iconos.py`, `cliente/public/` | Propios: salen de código del repositorio, sin imagen ajena. La licencia depende de la que se elija para el repositorio |
| Iconos SVG en línea (`TRAZOS`: cámara, pluma, más, cerrar, atrás, flecha, pin, aviso, descargar, ok, lápiz, tachar, candado, micro, parar, etiqueta) | Trazados escritos a mano en `cliente/src/piezas.tsx`; el comentario dice «Sin fuente de iconos» | [local] `cliente/src/piezas.tsx` | No hay indicio de origen ajeno en el código: ni menciones a Lucide, Feather, Material ni Heroicons, ni cabeceras de licencia. Siendo formas geométricas muy simples, el riesgo es bajo, pero **no hay registro de autoría**: sin acreditar el origen real |
| Motivo `Curvas` | Trazados propios en `piezas.tsx`, mismo motivo que los iconos de la aplicación | [local] `cliente/src/piezas.tsx` | Propio, sin indicio de origen ajeno |

## 5. Servicios

| Servicio | Uso | Licencia o condiciones | Veredicto | Evidencia |
|---|---|---|---|---|
| GitHub Pages | Alojamiento actual del cliente estático (`.github/workflows/pages.yml`) | Condiciones de GitHub Pages: el servicio no está pensado para negocios en línea, transacciones comerciales ni SaaS (según recuerdo de sus condiciones) | **Por verificar en las condiciones vigentes**: https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits y las Condiciones adicionales del producto. Para una edición comercial conviene alojar en otro sitio | [local] `.github/workflows/pages.yml`; [sin acreditar] el texto de las condiciones |
| Supabase | Servicio previsto para sincronizar cuadernos | Servicio de pago por niveles; el software de Supabase es de código abierto (Apache-2.0 en la mayoría de sus componentes, según su repositorio https://github.com/supabase/supabase). Condiciones del servicio y política de uso aceptable | **Por verificar**: nivel gratuito vs. de pago para uso comercial, ubicación de datos y encargado del tratamiento (RGPD, Reglamento General de Protección de Datos) | [sin acreditar]; no contratado ni instalado en esta revisión |
| Zenodo | Descarga del modelo BirdNET+ V3.0 en cada despliegue (`empaquetar_v3.py --descargar`) | Servicio del CERN para datos de investigación; las licencias las fija cada registro | Permitido como fuente; **riesgo operativo**: el despliegue depende de su disponibilidad. Mejor guardar una copia propia con su huella SHA-256 (que el script ya comprueba) | [local] `empaquetar_v3.py`; [fuente] https://about.zenodo.org/policies/ |
| API de GBIF | Resolución de nombres a claves de taxón en cliente y en las herramientas | Condiciones de uso de datos de GBIF: cada conjunto lleva su licencia (CC0, CC BY o CC BY-NC); la API en sí es pública | **Por verificar**: las respuestas de ocurrencias o de conjuntos concretos pueden ser CC BY-NC, y el repositorio solo usa el backbone de taxonomía. https://www.gbif.org/terms | [local] `datos/backbone/descargar_aves.py`; [fuente] la URL anterior |
| Pl@ntNet | Conector opcional que corre solo en el ordenador (`trabajadores/plantnet/`) | Nivel gratuito: no comercial (según el README del repositorio); hay niveles de pago con condiciones propias | **Fuera de la edición comercial** salvo contrato de pago | [local] `README.md`; [fuente] https://my.plantnet.org (verificar condiciones) |

## 6. Qué queda fuera de la edición comercial

Lista cerrada de piezas que **no pueden** ir en una edición comercial:

1. **BirdNET V2.4**: pesos CC BY-NC-SA 4.0. Incluye el trabajador de Python
   (`trabajadores/birdnet/`) y, en el cliente, su ejecutor con TensorFlow.js.
2. **FungiTastic / Danish Fungi**: pesos y metadatos CC BY-NC 4.0. Es el único modelo de hongos
   del proyecto: **la identificación de hongos por foto queda sin modelo** en la edición
   comercial hasta encontrar uno con licencia compatible.
3. **Pl@ntNet en nivel gratuito**: no comercial; solo con contrato de pago. No tiene código en
   el cliente: es un conector de Python que corre en el ordenador.

### Cómo se aplica

La edición comercial se construye con `VITE_EDICION=comercial` (`cliente/src/edicion.ts`):

- **En el paquete.** El ejecutor de V2.4 se sustituye por un módulo vacío al construir
  (`cliente/vite.config.ts`). Comprobado: la construcción comercial tiene un trabajador menos,
  no contiene TensorFlow.js y pesa 1,8 MB menos (32,5 MB frente a 34,3 MB; medido el 21-12-2026 sobre la candidata: 32.468.579 y 34.298.677 bytes).
- **En la descarga diferida.** Un `.modelo` lleva su licencia en la cabecera. La edición
  comercial rechaza, al importar un fichero y al traerlo de una dirección, todo modelo cuya
  licencia no esté en una lista cerrada (Apache 2.0, MIT, BSD de tres cláusulas, CC BY 4.0,
  CC0). Una licencia con «NC» o desconocida se trata como no acreditada.
- **Lo que ya estaba en el aparato.** Un modelo no admitido instalado antes se enseña como no
  utilizable y no se carga. No se borra: es del usuario.
- **Los hongos sin modelo.** La ficha de caracteres de campo (láminas, anillo, volva, esporada)
  y las fotos no dependen de ningún modelo, y la determinación manual tampoco.

El único modelo que se sirve con la aplicación es BirdNET+ V3.0.

**Lo que esta rama no hace**: el flujo de GitHub Pages sigue construyendo la edición personal.
Publicar la comercial es una decisión de despliegue, con su dominio (docs/mudanza.md).

## 7. Sin acreditar / pendiente de revisión legal

- Licencia del propio código: sin `LICENSE` (decisión del titular).
- Efecto de la petición de marca de BirdNET sobre el nombre y la publicidad del producto.
- Licencia de las imágenes de entrenamiento de PlantCLEF 2024.
- Licencia del conjunto del backbone de GBIF (la ficha dice CC0 según la fuente indicada, sin
  comprobar aquí) y condiciones de uso de la API.
- Licencia del estilo de mapa derivado de Protomaps y de los mosaicos prefabricados.
- Avisos de terceros dentro de `onnxruntime-web` (binarios WebAssembly) y licencia de `pmtiles`
  y `wa-sqlite` (declaradas solo en `package-lock.json`/`LICENSE`, sin campo en todos los casos).
- Dependencias transitivas del bundle y de la construcción (no auditadas).
- Condiciones de GitHub Pages para uso comercial, y condiciones de Supabase.
- Autoría documentada del logo del petirrojo y de los trazados de los iconos de `piezas.tsx`.
- Obligaciones de atribución agregadas (pantalla de créditos): CC BY (PlantCLEF), CC BY-SA
  (Wikipedia, que además impone misma licencia al texto de las fichas), ODbL (OpenStreetMap),
  Apache-2.0 (BirdNET+, TensorFlow.js), MIT/BSD (bibliotecas) y OFL (Noto Sans).
- Dependencias que arrastra el paquete de ejecución (143 entradas en `package-lock.json`, sin
  las de desarrollo; recontado el 21-12-2026, el desglose suma 143): 92 MIT, 16 ISC, 20 BSD, 12 Apache 2.0 o doble MIT/Apache, 1 0BSD y 2 sin
  campo de licencia en el lock. Todas las declaradas son permisivas; no se ha leído el texto
  de cada una. Las dos sin campo son `wa-sqlite` (su fichero `LICENSE` es MIT) y
  `combine-errors`, que arrastra `tus-js-client`: su fichero `License.md` es MIT.
