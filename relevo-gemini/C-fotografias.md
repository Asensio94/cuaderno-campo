# Tarea C · Fotografías: orientaciones, metadatos, errores y recuperación

Fecha: 2026-12-21  
Rama auditada: `gemini/relevo` (desde `26f750d`)  
Módulos auditados: `cliente/src/sinc/metadatos.ts`, `cliente/src/sinc/archivos.ts`, `cliente/src/medios.ts`, `cliente/src/exif.ts`, `cliente/src/imagen/*`.  
Pruebas entregadas: `cliente/src/sinc/gemini-fotos.test.ts` (`9 pass, 0 fail, 2 todo`, exit 0).

---

## 1. Tabla de casos y resultados

| Caso | Categoría | Resultado | Evidencia / Nota |
|---|---|---|---|
| Las 8 orientaciones EXIF (1–8) en orden Intel (`II`) y Motorola (`MM`) | Ejecutado | OK | Orientación 1 omite APP1; orientaciones 2–8 generan únicamente un segmento APP1 de 34 bytes con la etiqueta `0x0112` y sin ningún otro campo. |
| Eliminación byte a byte de metadatos JPEG (GPS, `DateTime`, `Artist`, miniatura incrustada en EXIF, XMP en APP1, IPTC en APP13, comentarios `COM`, vídeo/MPF tras EOI `FF D9`) | Ejecutado | OK | Ninguna cadena ni bloque fuera de la lista permitida sobrevive en los bytes saneados; `quitados = 5`. |
| Segmento `APP0` (`0xE0`) con extensión `JFXX` (miniatura incrustada) | Ejecutado | **Fallo real (`G-C-02`)** | `sanearJpeg` deja pasar cualquier marcador `0xE0` sin validar que sea `JFIF\0` sin miniatura. Reproducido en `gemini-fotos.test.ts` (`todo: G-C-02`). |
| Saneado byte a byte de PNG (`tEXt`, `iTXt`, `eXIf`, `tIME`, bytes tras `IEND`) | Ejecutado | OK | Solo pasan los bloques de `PNG_DENTRO`; se corta exactamente en `IEND`. |
| Saneado byte a byte de WebP (`EXIF`, `XMP `, bits `0x0C` de `VP8X`) | Ejecutado | OK | Elimina `EXIF` y `XMP ` y apaga los bits de metadatos en `VP8X` preservando el bit de canal alfa (`0x10`). |
| Imágenes dañadas, truncadas o formatos no saneables (vacío, HEIC, GIF, JPEG sin EOI, JPEG sin SOS, segmento truncado, PNG sin `IEND`, WebP truncado) | Ejecutado | OK | `sanear()` lanza `ErrorSaneado` y `prepararArchivo()` devuelve `{ original: null, mini: null, motivo }` impidiendo la subida. |
| Generación de miniaturas sobre imagen saneada y tolerancia a fallo del miniaturista | Simulado (miniaturista inyectado en Node) | OK | `prepararArchivo()` pasa al miniaturista los bytes **ya saneados**; si el miniaturista devuelve `null`, se conserva `original` saneado y `mini: null`. |
| Lectura tolerante de EXIF (`exif.ts::leer`) ante ficheros vacíos o truncados | Ejecutado | OK | Nunca lanza excepción; devuelve `null`. |
| Cuota agotada (`QuotaExceededError`) a mitad de escritura en OPFS (`medios.ts::guardar`) | Simulado (OPFS en memoria) | OK | Limpia el fichero `<hash>.parcial`, lanza `ErrorMedio` y no deja ningún fichero truncado bajo `<hash>`. |
| Muchas fotos (25 fotos sintéticas distintas + 1 duplicada) | Simulado (OPFS en memoria) | OK | Deduplicación exacta por SHA-256; `ocupacion()` cuadra en 25 ficheros y suma exacta de bytes. |
| Interrupción abrupta de escritura sin `FileSystemFileHandle.move()` (Firefox/Safari) y recuperación al leer (`medios.ts::leer`) | Simulado (OPFS en memoria) | **Fallo real (`G-C-01`)** | `medios.ts:89-96` no comprueba el SHA-256 al leer (contradiciendo el comentario de la línea 55); devuelve el fichero truncado y `guardar()` tampoco lo repara porque `existe(dir, hash)` es verdadero. Reproducido en `gemini-fotos.test.ts` (`todo: G-C-01`). |
| Decodificación real en lienzo (`miniaturaEnLienzo` con `createImageBitmap` + `OffscreenCanvas`) | Comprobado por lectura / Pendiente en navegador | — | `archivos.ts:43-60` usa `imageOrientation: 'from-image'` y `LADO_MINI = 640`, JPEG 80 %. |

---

## 2. Hallazgos reproducidos

### `G-C-01` · Gravedad media · `medios.ts::leer()` no verifica la huella SHA-256 al leer, dejando permanentes los ficheros truncados tras cierre abrupto sin `.move()`

- **Categoría:** Simulado (OPFS en memoria en `cliente/src/sinc/gemini-fotos.test.ts`).
- **Archivo y línea:** `cliente/src/medios.ts:47, 51-55, 89-96`.
- **Qué ocurre:** El comentario de la línea 55 afirma: *«el hueco que queda es que la aplicación muera exactamente ahí, y eso lo caza la comprobación del hash al leer»*. Sin embargo, `leer(hash)` devuelve directamente `(await dir.getFileHandle(hash)).getFile()` sin comprobar su SHA-256. Si un cierre abrupto en un navegador sin `.move()` (Firefox/Safari) deja un fichero truncado bajo `<hash>`, `leer(hash)` lo sirve silenciosamente roto y volver a llamar a `guardar(blob)` tampoco lo repara porque `existe(dir, hash)` devuelve `true`.
- **Reproducción:** `node --experimental-strip-types --experimental-sqlite --disable-warning=ExperimentalWarning --test cliente/src/sinc/gemini-fotos.test.ts` (caso `G-C-01`).
- **Propuesta para Claude:** Verificar el SHA-256 al leer (o al menos al restaurar/subir), y si no coincide borrar el fichero dañado y devolver `null` para permitir re-descarga o re-escritura.

### `G-C-02` · Gravedad media · `sanearJpeg` permite pasar segmentos `APP0` (`0xE0`) que no sean `JFIF\0` puro (por ejemplo, `JFXX` con miniatura incrustada)

- **Categoría:** Ejecutado (`cliente/src/sinc/gemini-fotos.test.ts`).
- **Archivo y línea:** `cliente/src/sinc/metadatos.ts:121-132`.
- **Qué ocurre:** `const esApp = marcador >= 0xe1 && marcador <= 0xef;` excluye `0xE0` (`APP0`). Aunque el primer `APP0` suele ser `JFIF\0` (14 bytes), el estándar JFIF también define `APP0` con identificador `JFXX\0` para incrustar miniaturas JPEG/RGB, o datos arbitrarios no validados. Además, un `APP0` `JFIF\0` con `Xthumbnail > 0` o `Ythumbnail > 0` también incrusta una miniatura RGB tras los 14 bytes fijos.
- **Reproducción:** `node --experimental-strip-types --experimental-sqlite --disable-warning=ExperimentalWarning --test cliente/src/sinc/gemini-fotos.test.ts` (caso `G-C-02`).
- **Propuesta para Claude:** Solo conservar `APP0` si comienza por `JFIF\0` y tiene `Xthumbnail === 0 && Ythumbnail === 0` (largo exacto de 16 bytes incluyendo el campo de longitud), descartando `JFXX` y cualquier otro `APP0`.

---

## 3. Ejecutado

- `npm run tipos`: OK (0 errores).
- `node --experimental-strip-types --experimental-sqlite --disable-warning=ExperimentalWarning --test cliente/src/sinc/gemini-fotos.test.ts`: **11 pruebas totales, 9 pass, 0 fail, 2 todo (`G-C-01`, `G-C-02`)**.

## 4. Simulado

- Sistema de ficheros privado del origen (OPFS, *Origin Private File System*) en memoria para simular `QuotaExceededError`, 25 fotos concurrentes/duplicadas y cierre abrupto sin `.move()`.
- Función `miniaturista` inyectada en `prepararArchivo()` (en Node no existe `OffscreenCanvas`/`createImageBitmap`).

## 5. Comprobado por lectura

- `cliente/src/sinc/archivos.ts:43-60` (`miniaturaEnLienzo`): confirma que usa `createImageBitmap(foto, { imageOrientation: 'from-image' })` y escala el lado largo a `640` px en JPEG 0.8.
- `cliente/src/medios.ts:105-119` (`ocupacion()`): cuenta todos los ficheros de la carpeta `medios`, incluidos eventuales `.parcial` huérfanos si un cierre mató el proceso antes de `removeEntry`.
- `cliente/src/exif.ts:20-70`: elimina `Uint8Array`/`ArrayBuffer` (como `MakerNote`) y valores no finitos (`NaN`/`Infinity`) para preservar la serialización canónica JSON.

## 6. Pendiente

- Prueba visual en navegador real de `miniaturaEnLienzo` (`createImageBitmap` + `OffscreenCanvas`) verificando los píxeles rotados para las 8 orientaciones EXIF (en Node se verificó la preservación exacta de la etiqueta `0x0112` en los 8 casos en órdenes `II` y `MM`).
