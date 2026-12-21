# Registro del relevo de Gemini

Solo añadir al final. Formato en `RELEVO-GEMINI.md` §5.


## 2026-12-21 10:19 · A · INICIO
Copia desechable creada en `_wt\cuaderno-gemini` (rama `gemini/relevo` desde `26f750d`), `npm ci` OK, línea base `npm run tipos` OK y `npm run prueba` 129/129. Pila local `cuaderno-gemini` arrancando en puertos 56320–56329. Inicio de auditoría independiente de aislamiento y permisos (SQL, Storage y perfiles locales).

## 2026-12-21 10:24 · A · HALLAZGO G-A-01 · gravedad alta
Qué: `public.redactar_suceso` permite borrar cualquier campo no redactable (por ejemplo `cdc:notas`, `dwc:eventDate` o `cdc:sensibilidad`) enviando `p_carga = '{}'`, porque el bucle `for clave in select jsonb_object_keys(nueva)` solo comprueba las claves presentes en `nueva` y nunca verifica que todas las claves no redactables de `vieja` sigan presentes en `nueva`.
Reproducción: `supabase/pruebas/gemini-aislamiento.test.ts` (test `HALLAZGO G-A-01`, marcado con `{ todo }`): subir `observacion.creada` con `cdc:notas` y llamar `redactar_suceso(..., '{}', sha256('{}'))` → devuelve `error: null`.
Archivo y línea: `supabase/migrations/20261220000001_sincronizacion.sql:553-560`.
Categoría: Ejecutado

## 2026-12-21 10:24 · A · HALLAZGO G-A-02 · gravedad alta
Qué: `public.adjunto_mio(p_cuaderno, p_hash)` comprueba `position('"cdc:hashSha256":"' || p_hash || '"' in s.carga) > 0` sobre texto plano sin parsear JSON. Una editora puede emitir un suceso `medio.adjuntado` propio con un objeto anidado `{"cdc:hashSha256":"<su_hash>","extra":{"cdc:hashSha256":"<hash_de_la_propietaria>"}}` y hacer que `adjunto_mio` devuelva `true` para el hash ajeno, pudiendo ocupar el archivo de un medio de la propietaria antes de que ella lo suba.
Reproducción: `supabase/pruebas/gemini-aislamiento.test.ts` (test `HALLAZGO G-A-02`, marcado con `{ todo }`): Berta (editora) sube `medio.adjuntado` con `"extra":{"cdc:hashSha256":"<hashAjeno>"}` y `adjunto_mio(cuaderno, hashAjeno)` devuelve `true`.
Archivo y línea: `supabase/migrations/20261220000001_sincronizacion.sql:593-600`.
Categoría: Ejecutado

## 2026-12-21 10:24 · A · HALLAZGO G-A-03 · gravedad media
Qué: `public.puede_subir_archivo(p_ruta)` comprueba `bytes_usados(cuaderno) < tope_bytes` sin sumar el tamaño del archivo entrante ni serializar subidas concurrentes. Cualquier archivo de hasta 25 MiB entra mientras queden al menos 1 byte libre, permitiendo sobrepasar `tope_bytes` en hasta 25 MiB (o N × 25 MiB en paralelo).
Reproducción: Comprobado por lectura de `puede_subir_archivo` y límite del cubo `medios` (26 214 400 bytes).
Archivo y línea: `supabase/migrations/20261220000001_sincronizacion.sql:602-611`.
Categoría: Comprobado por lectura

## 2026-12-21 10:24 · A · HALLAZGO G-A-04 · gravedad media
Qué: `olvidarPerfil(id)` en `cliente/src/perfil.ts` elimina las claves `localStorage` terminadas en `@${id}` pero no borra la base SQLite (`campo-${id}`) ni el directorio de archivos (`medios@${id}`) en OPFS, dejando datos locales del cuaderno olvidado en disco; además `perfilPara` trunca el UUID a 16 hexadecimales sin incluir la cuenta.
Reproducción: `cliente/src/gemini-perfil.test.ts` + lectura de `cliente/src/perfil.ts:44-59`.
Archivo y línea: `cliente/src/perfil.ts:44-59`.
Categoría: Comprobado por lectura

## 2026-12-21 10:27 · A · FIN
Entregables confirmados en `gemini/relevo`: `relevo-gemini/A-aislamiento.md`, `supabase/pruebas/gemini-aislamiento.test.ts`, `cliente/src/gemini-perfil.test.ts`.
Recuentos: `npm run tipos` OK (0 errores); `npm run prueba` 132/132 pass (0 fail); `gemini-aislamiento.test.ts` 7 pass, 0 fail, 2 todo (`G-A-01` y `G-A-02` reproducidos contra pila local `cuaderno-gemini`).
Hallazgos: `G-A-01` (alta), `G-A-02` (alta), `G-A-03` (media), `G-A-04` (media).

## 2026-12-21 10:27 · B · INICIO
Inicio de prueba en navegador de compartición completa entre dos cuentas ficticias y dos perfiles temporales (invitar, aceptar, consultar, modificar como editora, intentar modificar como lectora, bajar papel, retirar y verificar copia local tras perder acceso).

## 2026-12-21 10:34 · B · HALLAZGO G-B-01 · gravedad media
Qué: Con rol `lector` en un cuaderno compartido, la pantalla de captura permite añadir notas/observaciones localmente sin ningún aviso de solo lectura, y al pulsar «Sincronizar ahora» la pantalla «Cuenta y sincronización» muestra «Compartido contigo: solo lectura. Al día» sin indicar que hay apuntes locales que no suben ni subirán al servidor.
Reproducción: Recorrido en navegador real `relevo-gemini/B-compartir.md` paso 6 (captura `relevo-gemini/capturas-b/paso-06-berta-lectora-intenta.png` y volcado `relevo-gemini/capturas-b/resumen-b.json`).
Archivo y línea: `cliente/src/aplicacion.tsx` (pantallas de captura sin comprobar rol de sincronización) y `cliente/src/pantalla-nube.tsx` (resumen «Al día» en `Vinculado`).
Categoría: Ejecutado

## 2026-12-21 10:36 · B · FIN
Entregables: `relevo-gemini/B-compartir.md`, `relevo-gemini/capturas-b/*.png` (11 capturas), `relevo-gemini/capturas-b/resumen-b.json`.
Verificación: `npm run tipos` OK (0 errores); `npm run prueba` 132/132 pass, 0 fail, 0 skipped; recorrido completo de los 8 pasos en Edge headless con dos perfiles temporales y OTP real por Mailpit (`DONE_OK`, 0 errores de consola/página).
Hallazgos: `G-B-01` (media).

## 2026-12-21 10:36 · C · INICIO
Auditoría y pruebas de fotografías: las 8 orientaciones EXIF, eliminación byte a byte de metadatos (GPS, fecha, autor, miniatura incrustada, XMP, IPTC, comentarios, bytes tras EOI), imágenes dañadas o truncadas, miniaturas, muchas fotos por observación, almacenamiento agotado e interrupción durante la escritura y recuperación.

## 2026-12-21 10:39 · C · HALLAZGO G-C-01 · gravedad media
Qué: `medios.ts::leer(hash)` no comprueba la huella SHA-256 al leer el fichero de OPFS (contradiciendo el comentario de la línea 55), por lo que un fichero truncado tras cierre abrupto en navegadores sin `FileSystemFileHandle.move()` se devuelve corrupto silenciosamente y `guardar()` no lo repara al ver que ya existe la entrada.
Reproducción: `node --experimental-strip-types --experimental-sqlite --disable-warning=ExperimentalWarning --test cliente/src/sinc/gemini-fotos.test.ts` (caso `G-C-01`, marcado `todo`).
Archivo y línea: `cliente/src/medios.ts:47, 51-55, 89-96`.
Categoría: Simulado

## 2026-12-21 10:39 · C · HALLAZGO G-C-02 · gravedad media
Qué: `sanearJpeg` deja pasar íntegro cualquier segmento `APP0` (`0xE0`), permitiendo sobrevivir extensiones `JFXX\0` con miniaturas incrustadas o metadatos en `APP0` (o miniaturas RGB dentro de `JFIF\0` con `Xthumbnail/Ythumbnail > 0`).
Reproducción: `node --experimental-strip-types --experimental-sqlite --disable-warning=ExperimentalWarning --test cliente/src/sinc/gemini-fotos.test.ts` (caso `G-C-02`, marcado `todo`).
Archivo y línea: `cliente/src/sinc/metadatos.ts:121-132`.
Categoría: Ejecutado

## 2026-12-21 10:39 · C · FIN
Entregables: `relevo-gemini/C-fotografias.md`, `cliente/src/sinc/gemini-fotos.test.ts`.
Verificación: `npm run tipos` OK (0 errores); `gemini-fotos.test.ts` 9 pass, 0 fail, 2 todo (`G-C-01`, `G-C-02`).
Hallazgos: `G-C-01` (media), `G-C-02` (media).

## 2026-12-21 10:40 · G · INICIO
Auditoría documental en paralelo (subagente): contradicciones entre `ACTA.md`, `PROPUESTA.md`, `README.md`, `package.json` y `docs/`, matriz de requisitos (`docs/requisitos.md`) y manual de recuperación ante pérdida del teléfono (`docs/manual-recuperacion.md`).

## 2026-12-21 10:40 · E · INICIO
Auditoría de accesibilidad y experiencia de campo en navegador (subagente): medidas reales en 390 px, 1280 px y 200 % de ampliación, controles táctiles de 48 × 48 px, contraste, teclado/foco, nombres accesibles y claridad de mensajes.

## 2026-12-21 10:40 · D · INICIO
Auditoría de BirdNET+ y modelos locales (subagente): funcionamiento sin red, actualización, compatibilidad de cachés, descarga interrumpida y separación de licencias entre edición personal y comercial (`VITE_EDICION=comercial`) con paquetes sintéticos mínimos.

## 2026-12-21 10:40 · F · INICIO
Análisis de costes y capacidad (subagente): tarifas oficiales de Supabase y alternativas a fecha 2026-12-21, escenarios a 1, 5 y 10 años para 1, 2, 100 y 1.000 usuarios a partir de `docs/sincronizacion/medicion.json`, y alternativas de conservación independientes del proveedor.

## 2026-12-21 10:42 · G · HALLAZGO G-G-01 · gravedad baja
Qué: 11 contradicciones documentales localizadas entre `ACTA.md`, `PROPUESTA.md`, `README.md`, `package.json`, `docs/sincronizacion/despliegue.md`, `docs/licencias.md`, `docs/mudanza.md` y `docs/privacidad/datos.md` (incluyendo estado del proyecto gestionado y ensayo en navegador, suma de dependencias 193 vs 143 en `docs/licencias.md:175-178`, y aviso incompleto sobre borrado de cuenta con aportaciones ajenas en `cliente/src/pantalla-nube.tsx:500-502` frente a `supabase/migrations/20261220000001_sincronizacion.sql:715-719`).
Reproducción: Listado completo con archivo, línea, texto actual y texto propuesto en `relevo-gemini/G-contradicciones.md`.
Archivo y línea: Ver `relevo-gemini/G-contradicciones.md`.
Categoría: Comprobado por lectura

## 2026-12-21 10:42 · G · FIN
Entregables: `relevo-gemini/G-contradicciones.md`, `docs/requisitos.md` (27 requisitos `REQ-01`–`REQ-27`), `docs/manual-recuperacion.md`.
Verificación: Archivos nuevos verificados sin modificar documentación existente ni código de producción.
Hallazgos: `G-G-01` (baja, 11 contradicciones catalogadas).

## 2026-12-21 10:44 · F · HALLAZGO G-F-01 · gravedad baja
Qué: Desajustes y riesgos de capacidad frente a `docs/sincronizacion/despliegue.md` §6: el tope por cuaderno de 500 MiB (524,29 MB) no evita agotar 1 GB global en Free con 2 usuarios; la cifra de 13,3 MB de bajada omite 77.066 B del registro y los 5 audios WAV (bajada completa = 65,28 MB); `nucleo/registro-ts/zip.ts` no soporta ZIP64 (tope 4 GB / 65.535 entradas para conservación a 5–10 años); y `supabase/herramientas/copia.ts` respalda por propietario vía RLS, no como respaldo administrativo multiusuario.
Reproducción: Cálculos y fuentes oficiales a 2026-12-21 en `relevo-gemini/F-costes.md`.
Archivo y línea: `docs/sincronizacion/despliegue.md:119-158`, `nucleo/registro-ts/zip.ts`, `supabase/herramientas/copia.ts`.
Categoría: Comprobado por lectura

## 2026-12-21 10:44 · F · FIN
Entregables: `relevo-gemini/F-costes.md`.
Verificación: Tarifas oficiales comprobadas a 2026-12-21 (Supabase, Cloudflare R2, Backblaze B2, Hetzner Storage Box / Object Storage); escenarios a 1, 5 y 10 años para 1, 2, 100 y 1.000 usuarios con separación medido/estimado/supuesto y totales cuadrados.
Hallazgos: `G-F-01` (baja; recoge los 6 puntos de capacidad y despliegue detallados en `F-costes.md`).

## 2026-12-21 10:46 · D · HALLAZGO G-D-01 · gravedad media
Qué: `paqueteDe('birdnet')` ordena versiones de pesos con `localeCompare` lexicográfico (`V3.0` gana a `V10.0`); mismo patrón en `cliente/src/imagen/index.ts:34`.
Reproducción: `node --experimental-strip-types --experimental-sqlite --disable-warning=ExperimentalWarning --test cliente/src/gemini-modelos.test.ts` (caso `G-D-01`, marcado `todo`).
Archivo y línea: `cliente/src/modelos/paquete.ts:195` y `cliente/src/imagen/index.ts:34`.
Categoría: Simulado

## 2026-12-21 10:46 · D · HALLAZGO G-D-02 · gravedad alta
Qué: `modelosInstalados()` en `cliente/src/imagen/index.ts` filtra únicamente por `ejecutor === 'onnx'`, por lo que incluye BirdNET+ V3.0 (modelo de audio sin campo `entrada`, que falla al analizar fotos por faltar `etiquetas.tsv`) y omite `modeloAdmitido(cabecera.licencia)`, dejando utilizables modelos no comerciales preexistentes (como FungiTastic CC BY-NC 4.0) en la edición comercial (`VITE_EDICION=comercial`).
Reproducción: `node --experimental-strip-types --experimental-sqlite --disable-warning=ExperimentalWarning --test cliente/src/gemini-modelos.test.ts` (caso `G-D-02`, marcado `todo`).
Archivo y línea: `cliente/src/imagen/index.ts:28-37`.
Categoría: Simulado

## 2026-12-21 10:46 · D · HALLAZGO G-D-03 · gravedad baja
Qué: Al rechazar en `terminar()` una descarga por licencia no admitida en edición comercial, llama a `borrarFichero(dir, `${nombre}.parcial`)` en lugar de `borrarFichero(dir, nombre)`, dejando huérfano el fichero de metadatos de descarga `${nombre}.json` en OPFS.
Reproducción: `node --experimental-strip-types --experimental-sqlite --disable-warning=ExperimentalWarning --test cliente/src/gemini-modelos.test.ts` (caso `G-D-03`, marcado `todo`).
Archivo y línea: `cliente/src/modelos/paquete.ts:252`.
Categoría: Simulado

## 2026-12-21 10:46 · D · FIN
Entregables: `relevo-gemini/D-modelos.md`, `cliente/src/gemini-modelos.test.ts`.
Verificación: `npm run tipos` OK; `gemini-modelos.test.ts` 14 tests, 11 pass, 0 fail, 3 todo (`G-D-01`, `G-D-02`, `G-D-03`). Cabecera real de `birdnet-3.0.modelo` (75.435.976 B) verificada por lectura en `_wt\cuaderno-birdnet3` (solo lectura).
Hallazgos: `G-D-02` (alta), `G-D-01` (media), `G-D-03` (baja).

## 2026-12-21 10:47 · E · HALLAZGO G-E-01 · gravedad alta
Qué: Recorte del botón principal `+ Observación` (`nav.acciones > button.primario:nth-of-type(2)`) al ampliar el texto al 200 % en 390 px, y desbordamientos horizontales en Series (+43 px texto 200 %), Inicio (+70 px zoom 200 %) y Observación (+64 px zoom 200 %).
Reproducción: `relevo-gemini/E-accesibilidad.md` y capturas `relevo-gemini/capturas-e/03-salida-200texto.png`, `medidas-e.json`.
Archivo y línea: `cliente/src/estilo.css` y `cliente/src/aplicacion.tsx`.
Categoría: Ejecutado

## 2026-12-21 10:47 · E · HALLAZGO G-E-02 · gravedad alta
Qué: Fuga de foco por teclado (`Tab` real vía CDP) fuera de los diálogos modales `HojaNota` y `HojaObservacion` hacia `<PantallaSalida>`, ausencia de `aria-modal="true"` y `Escape` no cierra las hojas.
Reproducción: `relevo-gemini/E-accesibilidad.md` (`leakedOutsideHoja: true`, `closedByEscape: false` en `medidas-e.json`).
Archivo y línea: `cliente/src/piezas.tsx` (`Hoja`) y `cliente/src/aplicacion.tsx`.
Categoría: Ejecutado

## 2026-12-21 10:47 · E · HALLAZGO G-E-03 · gravedad alta
Qué: El estado `GPS: permiso denegado` es irrecuperable sin recargar toda la aplicación: `useGps` no reintenta tras conceder permiso y no existe botón «Reintentar GPS».
Reproducción: `relevo-gemini/E-accesibilidad.md` y `relevo-gemini/capturas-e/05-observacion-sin-gps-390.png`.
Archivo y línea: `cliente/src/gps.ts` y `cliente/src/aplicacion.tsx`.
Categoría: Ejecutado

## 2026-12-21 10:47 · E · HALLAZGO G-E-04..G-E-10 · gravedad media y baja
Qué: `G-E-04` (media): botones primarios sin estilo en `PantallaNube` y `PantallaModelos` por usar `className="principal"` en vez de `"primario"`; `G-E-05` (media): controles por debajo de 48 × 48 px (`p.pie > a` 142×17 px, `button.enlace` 136,5×22,8 px, `.icono` 44×44 px, `.segmentos button` 44 px); `G-E-06` (media): icono `+` de «Empezar salida» con contraste ~1,07:1 por `.tarjeta svg { color: var(--tenue); }`; `G-E-07` (media): `Aviso` sin `role="alert"`/`aria-live` y falta de `.catch` en `HojaNota`; `G-E-08` (media): faltan variante de alto contraste al sol (`.sol`), texto «Grabando» y `prefers-reduced-motion`; `G-E-09` (baja): hojas sin `<h1>`; `G-E-10` (baja): sin `:focus-visible` dedicado y referencia no clicable a `docs/privacidad/datos.md`.
Reproducción: Medidas reales y 26 capturas en `relevo-gemini/E-accesibilidad.md` y `relevo-gemini/capturas-e/`.
Archivo y línea: Ver `relevo-gemini/E-accesibilidad.md`.
Categoría: Ejecutado

## 2026-12-21 10:47 · E · FIN
Entregables: `relevo-gemini/E-accesibilidad.md`, `relevo-gemini/capturas-e/*` (26 capturas PNG + `medidas-e.json`).
Verificación: 8 pantallas medidas en DOM real en Edge headless (390 px, 1280 px, texto 200 %, zoom 200 % y modo oscuro), 0 errores de consola y 0 excepciones; proceso Edge cerrado (`PORT_9625_CLOSED`).
Hallazgos: `G-E-01`, `G-E-02`, `G-E-03` (alta); `G-E-04`..`G-E-08` (media); `G-E-09`, `G-E-10` (baja).

## 2026-12-21 10:49 · GENERAL · FIN GENERAL
Rama local: `gemini/relevo` en `C:\Users\Pablo\Documents\naturaleza\_wt\cuaderno-gemini` (sin push; `supabase/config.jsonc` y `.laboratorio/` fuera de commits).

### Commits y entregables (7 tareas completas)
- `baadea6` · **A (Aislamiento y permisos):** `relevo-gemini/A-aislamiento.md`, `supabase/pruebas/gemini-aislamiento.test.ts`, `cliente/src/gemini-perfil.test.ts`.
- `eca57fe` · **B (Compartir en navegador):** `relevo-gemini/B-compartir.md`, `relevo-gemini/capturas-b/*.png` (11 capturas) y `resumen-b.json`.
- `41dc475` · **C (Fotografías y metadatos):** `relevo-gemini/C-fotografias.md`, `cliente/src/sinc/gemini-fotos.test.ts`.
- `ce8346d` · **G (Documentación):** `relevo-gemini/G-contradicciones.md`, `docs/requisitos.md`, `docs/manual-recuperacion.md`.
- `df2a4fb` · **F (Costes y capacidad):** `relevo-gemini/F-costes.md`.
- `6cb8c38` · **D (BirdNET+ y modelos locales):** `relevo-gemini/D-modelos.md`, `cliente/src/gemini-modelos.test.ts`.
- `cca2dfc` · **E (Accesibilidad y experiencia de campo):** `relevo-gemini/E-accesibilidad.md`, `relevo-gemini/capturas-e/*` (26 capturas PNG + `medidas-e.json`).

### Validación final (recuentos exactos)
- `npm run tipos`: OK (0 errores).
- `npm run prueba`: **157 tests / 23 suites / 152 pass / 0 fail / 0 cancelled / 0 skipped / 5 todo** (`G-C-01`, `G-C-02`, `G-D-01`, `G-D-02`, `G-D-03`).
- `npm run prueba:sinc`: **45 tests / 9 suites / 43 pass / 0 fail / 0 cancelled / 0 skipped / 2 todo** (`G-A-01`, `G-A-02`).

### Hallazgos abiertos por gravedad
**Alta (6):**
- `G-A-01`: `public.redactar_suceso` (`20261220000001_sincronizacion.sql:553-560`) permite vaciar claves no redactables enviando `p_carga = '{}'`.
- `G-A-02`: `public.adjunto_mio` (`20261220000001_sincronizacion.sql:593-600`) usa búsqueda de subcadena en texto JSON; un editor puede colar `"cdc:hashSha256"` en otro campo y usurpar la ruta de Storage del propietario.
- `G-D-02`: `modelosInstalados()` (`cliente/src/imagen/index.ts:28-37`) filtra solo por `ejecutor === 'onnx'`, incluye BirdNET+ V3.0 como modelo de imagen y omite `modeloAdmitido(licencia)` dejando utilizables modelos no comerciales en edición comercial.
- `G-E-01`: Recorte del botón principal `+ Observación` al 200 % de texto en 390 px y desbordamientos en Series, Inicio y Observación.
- `G-E-02`: Fuga de foco por teclado fuera de los diálogos `HojaNota`/`HojaObservacion`, sin `aria-modal="true"` ni cierre con `Escape`.
- `G-E-03`: Estado `GPS: permiso denegado` irrecuperable sin recargar toda la aplicación.

**Media (11):**
- `G-A-03`: `puede_subir_archivo` permite superar `tope_bytes` en hasta `N × 25 MiB` por subidas concurrentes.
- `G-A-04`: `olvidarPerfil` no limpia OPFS (`campo-<id>`, `medios@<id>`) y `perfilPara` trunca UUID sin aislar por cuenta.
- `G-B-01`: Un usuario con rol `lector` puede guardar notas locales sin aviso y «Cuenta y sincronización» muestra «Al día» pese a haber apuntes locales sin subir.
- `G-C-01`: `medios.ts::leer()` no verifica el SHA-256 al leer, dejando permanentes ficheros truncados tras cierre abrupto sin `.move()`.
- `G-C-02`: `sanearJpeg` deja pasar segmentos `APP0` (`0xE0`) con extensiones `JFXX` o miniaturas incrustadas.
- `G-D-01`: `paqueteDe()` y `modelosInstalados()` ordenan versiones de pesos lexicográficamente (`V3.0` > `V10.0`).
- `G-E-04`: Botones primarios sin estilo en `PantallaNube` y `PantallaModelos` (`className="principal"` en vez de `"primario"`).
- `G-E-05`: Controles táctiles por debajo de 48 × 48 px (`p.pie > a`, `button.enlace`, `.icono`, `.segmentos button`).
- `G-E-06`: Icono `+` de «Empezar salida» con contraste ~1,07:1.
- `G-E-07`: `Aviso` sin `role="alert"` / `aria-live` y falta de `.catch` en `HojaNota`.
- `G-E-08`: Faltan variante de alto contraste al sol (`.sol`), texto «Grabando» y `prefers-reduced-motion`.

**Baja (5):**
- `G-D-03`: Al rechazar descarga por licencia en edición comercial queda huérfano `${nombre}.json` en OPFS.
- `G-E-09`: Hojas a pantalla completa sin `<h1>`.
- `G-E-10`: Sin `:focus-visible` dedicado y enlace no clicable a `docs/privacidad/datos.md`.
- `G-F-01`: Desajustes en `docs/sincronizacion/despliegue.md` §6 (tope 500 MiB vs 1 GB Free, bajada completa 65,28 MB vs 13,3 MB, ausencia de ZIP64 en `zip.ts`, alcance de `copia.ts`).
- `G-G-01`: 11 contradicciones documentales entre `ACTA.md`, `PROPUESTA.md`, `README.md`, `package.json` y `docs/*`.

### Pendiente (fuera de alcance del laboratorio)
- Pruebas en teléfono Android real (PWA instalada, enlace mágico desde app de correo, uso con una mano bajo luz solar, lector de pantalla real TalkBack/NVDA).
- Inferencia real de pesos BirdNET V2.4, PlantCLEF 2024 y FungiTastic (no están en disco y su descarga está prohibida; de BirdNET+ V3.0 se verificó la cabecera del `.modelo` ya presente en `_wt\cuaderno-birdnet3`).
- Prueba visual de rotación de píxeles de `miniaturaEnLienzo` en navegador real para las 8 orientaciones EXIF.
