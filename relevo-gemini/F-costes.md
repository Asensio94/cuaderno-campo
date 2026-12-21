# Estudio de costes, capacidad y conservación a largo plazo (Tarea F)

- **Fecha de análisis y consulta de tarifas:** 2026-12-21
- **Rama y base auditadas:** `gemini/relevo` sobre `26f750d` (`_wt\cuaderno-gemini`)
- **Fuentes del repositorio consultadas:**
  - [medicion.json](file:///C:/Users/Pablo/Documents/naturaleza/_wt/cuaderno-gemini/docs/sincronizacion/medicion.json)
  - [despliegue.md](file:///C:/Users/Pablo/Documents/naturaleza/_wt/cuaderno-gemini/docs/sincronizacion/despliegue.md) (sección 6)
  - [diseno.md](file:///C:/Users/Pablo/Documents/naturaleza/_wt/cuaderno-gemini/docs/sincronizacion/diseno.md)
  - [datos.md](file:///C:/Users/Pablo/Documents/naturaleza/_wt/cuaderno-gemini/docs/privacidad/datos.md)
  - [manual-recuperacion.md](file:///C:/Users/Pablo/Documents/naturaleza/_wt/cuaderno-gemini/docs/manual-recuperacion.md)
  - [medicion.ts](file:///C:/Users/Pablo/Documents/naturaleza/_wt/cuaderno-gemini/supabase/pruebas/medicion.ts) y [apoyo.ts](file:///C:/Users/Pablo/Documents/naturaleza/_wt/cuaderno-gemini/supabase/pruebas/apoyo.ts)
  - [20261220000001_sincronizacion.sql](file:///C:/Users/Pablo/Documents/naturaleza/_wt/cuaderno-gemini/supabase/migrations/20261220000001_sincronizacion.sql)
  - [motor.ts](file:///C:/Users/Pablo/Documents/naturaleza/_wt/cuaderno-gemini/cliente/src/sinc/motor.ts), [remoto.ts](file:///C:/Users/Pablo/Documents/naturaleza/_wt/cuaderno-gemini/cliente/src/sinc/remoto.ts), [metadatos.ts](file:///C:/Users/Pablo/Documents/naturaleza/_wt/cuaderno-gemini/cliente/src/sinc/metadatos.ts)
  - [copia.ts (cliente)](file:///C:/Users/Pablo/Documents/naturaleza/_wt/cuaderno-gemini/cliente/src/copia.ts), [copia.ts (núcleo)](file:///C:/Users/Pablo/Documents/naturaleza/_wt/cuaderno-gemini/nucleo/registro-ts/copia.ts), [zip.ts](file:///C:/Users/Pablo/Documents/naturaleza/_wt/cuaderno-gemini/nucleo/registro-ts/zip.ts)
  - [copia.ts (servidor)](file:///C:/Users/Pablo/Documents/naturaleza/_wt/cuaderno-gemini/supabase/herramientas/copia.ts) y [copia.test.ts](file:///C:/Users/Pablo/Documents/naturaleza/_wt/cuaderno-gemini/supabase/pruebas/copia.test.ts)

---

## Siglas y unidades empleadas

Para evitar ambigüedades entre unidades decimales de facturación en la nube y unidades binarias de sistema de ficheros:

- **B** (*byte*): unidad básica de información (8 bits).
- **KB** (*kilobyte* decimal del Sistema Internacional, SI): `1.000 B`. **MB** (*megabyte* decimal SI): `1.000.000 B`. **GB** (*gigabyte* decimal SI): `1.000.000.000 B` (`1.000 MB`). **TB** (*terabyte* decimal SI): `1.000.000.000.000 B` (`1.000 GB`). Todos los proveedores analizados (Supabase, Cloudflare, Backblaze y Hetzner) facturan almacenamiento y transferencia de salida en unidades decimales (`GB` o `TB`).
- **MiB** (*mebibyte* binario): `1.048.576 B` (`1024² B`). Los topes internos de la base de datos SQL del proyecto usan potencias binarias (`25 MiB = 26.214.400 B` por archivo; `500 MiB = 524.288.000 B` por cuaderno).
- **MAU** (*Monthly Active Users*): usuarios activos mensuales que inician sesión o renuevan su credencial de autenticación en el mes.
- **SQL** (*Structured Query Language*): lenguaje de consulta estructurada de la base de datos PostgreSQL. En las tablas resumidas se abrevia base de datos como **BD**, almacenamiento de archivos (*Storage*) como **ST** y transferencia de salida (*egress*) como **Eg**.
- **RLS** (*Row Level Security*): seguridad a nivel de fila en PostgreSQL.
- **API** (*Application Programming Interface*): interfaz de programación de aplicaciones.
- **RPC** (*Remote Procedure Call*): llamada a procedimiento remoto (funciones SQL invocadas por el cliente).
- **JWT** (*JSON Web Token*): credencial firmada en formato JSON (*JavaScript Object Notation*, notación de objetos JavaScript) que identifica la sesión del usuario.
- **JSONL** (*JSON Lines*): formato de texto plano en codificación **UTF-8** (*Unicode Transformation Format* de 8 bits) con un objeto JSON por línea.
- **ZIP** y **ZIP64**: formato contenedor abierto estándar de archivado de ficheros (`STORE` indica almacenamiento sin compresión), y su extensión de 64 bits (**ZIP64**) para superar los `4 GB` y `65.535` entradas.
- **SHA-256** (*Secure Hash Algorithm* de 256 bits): función criptográfica de resumen que genera una huella digital única de 64 caracteres hexadecimales por contenido.
- **EXIF / XMP / IPTC / MPF**: bloques de metadatos incrustados en fotografías **JPEG** (*Joint Photographic Experts Group*, formato estándar de imagen fotográfica) —respectivamente *Exchangeable Image File Format*, *Extensible Metadata Platform*, *International Press Telecommunications Council* y *Multi-Picture Format*—, donde pueden viajar posición **GPS** (*Global Positioning System*, sistema de posicionamiento global) y modelo de cámara.
- **WAV** (*Waveform Audio File Format*): formato de audio digital sin compresión.
- **PNG / WebP / HEIC / HEIF**: formatos de imagen digital (*Portable Network Graphics*, formato de Google WebP, *High Efficiency Image Container* y *High Efficiency Image File Format*).
- **TUS** (*The Upload Server* / protocolo reanudable): protocolo estándar sobre **HTTP** (*Hypertext Transfer Protocol*, protocolo de transferencia de hipertexto) y **TLS** (*Transport Layer Security*, seguridad en la capa de transporte) para subidas reanudables por trozos.
- **SMTP** (*Simple Mail Transfer Protocol*): protocolo estándar de envío de correo electrónico.
- **CDN** (*Content Delivery Network*): red de distribución de contenidos.
- **SSO** (*Single Sign-On*): inicio de sesión único corporativo.
- **SOC 2 / ISO 27001 / RGPD**: marcos de auditoría y normativa —*Service Organization Control 2*, Organización Internacional de Normalización (norma 27001) y Reglamento General de Protección de Datos europeo—.
- **NAS** (*Network Attached Storage*): servidor doméstico o de oficina de almacenamiento conectado a la red local.
- **S3** (*Simple Storage Service*): protocolo estándar de almacenamiento de objetos en la nube compatible con Amazon S3.
- **SSH / SFTP / FTP / SMB / WebDAV / rsync / Borg / Restic**: protocolos y herramientas de transferencia cifrada y copia de seguridad de archivos sobre red (**SSH**, *Secure Shell*; **SFTP**, *SSH File Transfer Protocol*; **FTP**, *File Transfer Protocol*; **SMB**, *Server Message Block*; **WebDAV**, *Web Distributed Authoring and Versioning*; junto con las herramientas `rsync`, `Borg` y `Restic`).
- **OPFS** (*Origin Private File System*): sistema de archivos privado del navegador en el dispositivo local.
- **USD / EUR / IVA**: dólares estadounidenses (`$`), euros (`€`) e Impuesto sobre el Valor Añadido.

---

## 1. Resumen por categoría (Ejecutado / Simulado / Comprobado por lectura / Pendiente)

### Ejecutado
- Búsqueda y contraste de tarifas oficiales vigentes a fecha **2026-12-21** mediante consulta web (`search_web`) sobre Supabase (Free, Pro y Team), Cloudflare R2, Backblaze B2 y Hetzner (Storage Box y Object Storage).
- Cálculos aritméticos en Python con precisión decimal exacta (`Decimal`) sobre todas las combinaciones de usuarios (`1`, `2`, `100`, `1.000`) y horizontes (`1`, `5`, `10` años), verificando que todos los totales cuadran exactamente con sus sumandos.

### Simulado
- Ninguna ejecución nueva de la pila de pruebas en este informe; se parte directamente de las cifras ya medidas y persistidas en [medicion.json](file:///C:/Users/Pablo/Documents/naturaleza/_wt/cuaderno-gemini/docs/sincronizacion/medicion.json) (que a su vez usó JPEG y WAV sintéticos de tamaño fijo contra PostgreSQL 17 y Supabase Storage locales) y de los supuestos explícitos de uso anual y mensual detallados en la sección 4.

### Comprobado por lectura
- Inspección de [medicion.json](file:///C:/Users/Pablo/Documents/naturaleza/_wt/cuaderno-gemini/docs/sincronizacion/medicion.json), [medicion.ts](file:///C:/Users/Pablo/Documents/naturaleza/_wt/cuaderno-gemini/supabase/pruebas/medicion.ts) y [apoyo.ts](file:///C:/Users/Pablo/Documents/naturaleza/_wt/cuaderno-gemini/supabase/pruebas/apoyo.ts), confirmando el origen byte a byte de cada métrica.
- Revisión de [despliegue.md](file:///C:/Users/Pablo/Documents/naturaleza/_wt/cuaderno-gemini/docs/sincronizacion/despliegue.md) (sección 6), detectando **6 hallazgos y desajustes** (`G-F-01` a `G-F-06`).
- Revisión de [20261220000001_sincronizacion.sql](file:///C:/Users/Pablo/Documents/naturaleza/_wt/cuaderno-gemini/supabase/migrations/20261220000001_sincronizacion.sql) (topes por cuaderno, cuenta, lote y archivo), [motor.ts](file:///C:/Users/Pablo/Documents/naturaleza/_wt/cuaderno-gemini/cliente/src/sinc/motor.ts) (peticiones del ciclo en reposo), [remoto.ts](file:///C:/Users/Pablo/Documents/naturaleza/_wt/cuaderno-gemini/cliente/src/sinc/remoto.ts) (uso de `cacheControl: '3600'` y subida TUS desde 5 MiB) y [metadatos.ts](file:///C:/Users/Pablo/Documents/naturaleza/_wt/cuaderno-gemini/cliente/src/sinc/metadatos.ts) (eliminación de EXIF manteniendo solo 34 bytes de orientación).
- Revisión del sistema de exportación y respaldo en [copia.ts (núcleo)](file:///C:/Users/Pablo/Documents/naturaleza/_wt/cuaderno-gemini/nucleo/registro-ts/copia.ts), [zip.ts](file:///C:/Users/Pablo/Documents/naturaleza/_wt/cuaderno-gemini/nucleo/registro-ts/zip.ts), [copia.ts (cliente)](file:///C:/Users/Pablo/Documents/naturaleza/_wt/cuaderno-gemini/cliente/src/copia.ts), [copia.ts (servidor)](file:///C:/Users/Pablo/Documents/naturaleza/_wt/cuaderno-gemini/supabase/herramientas/copia.ts) y [copia.test.ts](file:///C:/Users/Pablo/Documents/naturaleza/_wt/cuaderno-gemini/supabase/pruebas/copia.test.ts).

### Pendiente
- Medir en un proyecto gestionado real de Supabase (`*.supabase.co`) si las descargas autenticadas del bucket privado `medios` (con cabecera JWT y `cacheControl: '3600'`) se facturan íntegramente como transferencia de salida estándar (`$0,09/GB`) o si una fracción computa como transferencia en caché (*cached egress*, `$0,03/GB`).
- Medir bajo carga real de 100 a 1.000 usuarios si la instancia de cómputo Micro incluida en Supabase Pro (`$10/mes` de crédito) soporta los picos de sincronización concurrente o exige escalar a Small (`+$5/mes` netos) o Medium (`+$50/mes` netos).
- Probar con fotografías reales de teléfono móvil (distintos fabricantes y pesos reales entre 1,5 MB y 8 MB) y grabaciones reales de campo para afinar la varianza respecto a los `2.500.000 B` y `30 s` por audio de [medicion.json](file:///C:/Users/Pablo/Documents/naturaleza/_wt/cuaderno-gemini/docs/sincronizacion/medicion.json).

---

## 2. Desglose de consumos medidos y hallazgos frente a `despliegue.md`

### 2.1 Anatomía exacta de un «cuaderno de ejemplo» (`medicion.json`)

En [medicion.ts](file:///C:/Users/Pablo/Documents/naturaleza/_wt/cuaderno-gemini/supabase/pruebas/medicion.ts) se crean **2 cuentas independientes** (`medida-a` y `medida-b`), cada una con **1 cuaderno** compuesto por: 4 salidas, 20 observaciones, 20 fotos JPEG con bloque EXIF sintético, 5 audios WAV de 30 segundos (48 kHz, mono, 16 bits), 20 notas y 20 enmiendas. Después, un segundo dispositivo (`pc`) sincroniza el registro, descarga las 20 miniaturas y abre 5 fotos completas; finalmente el móvil ejecuta un ciclo en reposo.

| Concepto | Valor exacto por 1 cuaderno | Valor total (2 cuentas) | Procedencia |
|---|---:|---:|---|
| Sucesos totales por cuaderno (`1 + 4 + 20 + 20 + 5 + 20 + 20 + 4`) | `94` filas | `188` filas | **medido** |
| Tamaño neto de las cargas JSON (`bytesCargas`) | `21.799 B` | `43.598 B` | **medido** |
| Incremento de la base PostgreSQL (`incrementoBase` / 2) | `233.472 B` (`0,233472 MB`) | `466.944 B` | **medido** |
| Tamaño total de tablas `suceso` + `objeto` (`368.640 + 139.264 B`) | `253.952 B` (media) | `507.904 B` | **medido** |
| 20 fotos saneadas (`20 × 2.499.928 B`, tras quitar EXIF ficticio) | `49.998.560 B` (`49,998560 MB`) | `99.997.120 B` | **medido** |
| 5 audios WAV de 30 s (`5 × 2.880.044 B`) | `14.400.220 B` (`14,400220 MB`) | `28.800.440 B` | **medido** |
| Subtotal archivos originales (`bytesCuboOriginales`) | `64.398.780 B` (`64,398780 MB`) | `128.797.560 B` | **medido** |
| 20 miniaturas JPEG (`20 × 40.000 B`, tamaño fijado en `apoyo.ts`) | `800.000 B` (`0,800000 MB`) | `1.600.000 B` | **supuesto** |
| **Total almacenamiento de archivos (`bytesCubo` = `incrementoCubo` / 2)** | **`65.198.780 B` (`65,198780 MB`)** | **`130.397.560 B`** | **medido** |
| Subida inicial: registro JSON (`subidaRegistro`) | `77.066 B` | `154.132 B` | **medido** |
| Subida inicial: archivos (`subidaArchivos`, `93` peticiones totales) | `65.198.780 B` | `130.397.560 B` | **medido** |
| Bajada en ordenador: registro JSON (`bajadaRegistro`) | `77.066 B` | `154.132 B` | **medido** |
| Bajada en ordenador: 20 miniaturas (`800.000 B`) + 5 fotos enteras (`12.499.640 B`) | `13.299.640 B` | `26.599.280 B` | **medido** |
| **Transferencia de salida total en ordenador (`bajadaRegistro + bajadaArchivos`, `29` peticiones)** | **`13.376.706 B` (`13,376706 MB`)** | **`26.753.412 B`** | **medido** |
| Ciclo en reposo (`cursores` + `objetos`, `2` peticiones HTTP) | `0 B` de carga útil | `0 B` | **medido** |

> **Comprobación de sumas:**  
> - `49.998.560 + 14.400.220 = 64.398.780 B` (`bytesCuboOriginales`).  
> - `64.398.780 + 800.000 = 65.198.780 B` (`bytesCubo`).  
> - `65.198.780 × 2 = 130.397.560 B` (`incrementoCubo`).  
> - `800.000 + 12.499.640 = 13.299.640 B` (`bajadaArchivos`).  
> - `13.299.640 + 77.066 = 13.376.706 B` (egress total medido de un aparato lector parcial).

### 2.2 Hallazgos y desajustes detectados frente a `docs/sincronizacion/despliegue.md`

- **`G-F-01` · Límites del plan gratuito incompletos en `despliegue.md` (sección 6):**  
  `despliegue.md` marcaba como «supuesto y sin comprobar» el `1 GB` de archivos, los `500 MB` de base de datos y los `5 GB` de transferencia de salida. Contrastado a `2026-12-21`, esas tres cotas base coinciden, pero `despliegue.md` omite: (a) que los `5 GB` de salida se dividen en `5 GB` estándar + `5 GB` en caché, (b) que la salida es unificada (cuenta base de datos, autenticación y API, no solo archivos), (c) el límite de `50.000 MAU` y `2` proyectos activos, y (d) que el plan gratuito **no incluye copias de seguridad automáticas diarias**.

- **`G-F-02` · Desfase entre `tope_bytes` (500 MiB) y la cuota gratuita (1 GB):**  
  `despliegue.md` indica que en el plan gratuito caben ~15 cuadernos de ejemplo (`1.000 MB / 65,2 MB = 15,34`), lo cual es cierto para **un único usuario**. Sin embargo, en `20261220000001_sincronizacion.sql:25`, el valor por defecto de `cuaderno.tope_bytes` es `524.288.000 B` (`500 MiB = 524,288 MB`, ~8 cuadernos de ejemplo). Eso significa que **2 usuarios con 1 solo cuaderno cada uno que agoten su `tope_bytes` suman `1.048,576 MB` y superan el `1 GB` (`1.000 MB` o `1.024 MiB`) del proyecto gratuito**, bloqueando las subidas de todos los demás usuarios antes de que ningún cuaderno individual llegue a su tope. Además, `puede_subir_archivo` permite superar `tope_bytes` hasta en `25 MiB` (`26.214.400 B`) en la última subida simultánea (hallazgo ya descrito en `despliegue.md:142-143` y `A-aislamiento.md` como `G-A-03`).

- **`G-F-03` · Subestimación de la transferencia de salida al compartir o reproducir audio:**  
  `despliegue.md` resume la salida como `13,3 MB por aparato que lo abre` (citando solo `bajadaArchivos = 13.299.640 B`, omitiendo los `77.066 B` de `bajadaRegistro` que elevan la cifra real a `13,38 MB`). Además, en esa medición el ordenador **no descargó ninguno de los 5 audios WAV (`14,40 MB`)** ni 15 de las 20 fotos completas (`37,50 MB`). Si otro miembro del cuaderno compartido o el ordenador reproduce los audios y abre las fotos, el consumo por aparato sube a **`65,28 MB` (`65.275.846 B`)**, es decir, **4,88 veces más** que lo anotado en `despliegue.md`.

- **`G-F-04` · Peticiones en reposo y riesgo de pausa semanal en el plan gratuito:**  
  `medicion.json` registra `2` peticiones y `0 B` de carga en un `cicloEnReposo` (`cursores` + `objetos` en `motor.ts:219,335`). En red real sí viajan cabeceras HTTP/TLS y los arrays JSON de cursores y nombres de objetos. Además, dado que Supabase pausa los proyectos gratuitos tras **7 días sin actividad suficiente en la base de datos**, un naturalista que solo use la aplicación en salidas esporádicas (por ejemplo cada 15 días en temporada baja) sufrirá pausas periódicas del proyecto y tendrá que reactivarlo manualmente desde el panel.

- **`G-F-05` · Límite de 4 GB en las exportaciones ZIP locales:**  
  Por lectura de `nucleo/registro-ts/zip.ts:13`, el empaquetador ZIP propio no implementa extensiones ZIP64, por lo que **un archivo ZIP individual no puede superar los `4 GB` (`4.294.967.295 B`) ni las `65.535` entradas**. Un cuaderno medido ocupa `~65,28 MB` (`65.198.780 B` de medios + `~77 KB` de registro/manifiesto). Eso permite meter ~61 cuadernos medidos (~10 años de actividad de 1 persona a nuestro ritmo supuesto), pero un usuario muy activo durante 5–10 años o que acumule mucho audio WAV debe partir su actividad en cuadernos anuales o por temporada.

- **`G-F-06` · Alcance de `supabase/herramientas/copia.ts` en despliegues multiusuario:**  
  Por lectura de `supabase/herramientas/copia.ts:6-8`, la herramienta corre con la sesión de una cuenta normal (`anon/authenticated` + RLS), no con la clave privilegiada. Eso es excelente para un usuario propietario que quiera respaldar o migrar sus propios cuadernos, pero **no permite a un administrador respaldar cuadernos privados de 100 o 1.000 usuarios terceros**. Para un despliegue comunitario multiusuario, el respaldo de servidor exige `pg_dump` directo de PostgreSQL más copia del cubo Storage con credenciales de administración o S3.

---

## 3. Tarifas oficiales vigentes (fecha de consulta: 2026-12-21)

### 3.1 Supabase

Consultado el **2026-12-21** en las fuentes oficiales:
- Precios principales: <https://supabase.com/pricing>
- Almacenamiento de archivos: <https://supabase.com/docs/guides/platform/manage-your-usage/storage-size>
- Transferencia de salida (*egress*): <https://supabase.com/docs/guides/platform/manage-your-usage/egress>
- Pausa por inactividad y producción: <https://supabase.com/docs/guides/platform/going-into-prod>

| Concepto | Plan Free (Gratuito) | Plan Pro | Plan Team |
|---|---|---|---|
| **Cuota base mensual** | `$0 / mes` | `$25 / mes` por organización (incluye `$10/mes` de crédito de cómputo = 1 instancia Micro) | `$599 / mes` por organización (incluye `$10/mes` de crédito de cómputo) |
| **Proyectos activos** | Hasta `2` proyectos activos | Proyectos adicionales desde `$10 / mes` (cómputo Micro) | Proyectos adicionales desde `$10 / mes` |
| **Base de datos incluida** | `500 MB` por proyecto | `8 GB` por proyecto | `8 GB` por proyecto |
| **Exceso de base de datos** | No permitido (bloqueo) | `$0,125 / GB-mes` | `$0,125 / GB-mes` |
| **Archivos (Storage) incluidos** | `1 GB` | `100 GB` compartidos en la organización | `100 GB` compartidos en la organización |
| **Exceso de archivos (Storage)** | No permitido (bloqueo) | `$0,0213 / GB-mes` (`$0,00002919 / GB-hora`) | `$0,0213 / GB-mes` (`$0,00002919 / GB-hora`) |
| **Transferencia de salida (Egress)** | `5 GB` estándar + `5 GB` en caché / mes | `250 GB` estándar + `250 GB` en caché / mes | `250 GB` estándar + `250 GB` en caché / mes |
| **Exceso de salida (Egress)** | No permitido (bloqueo) | `$0,09 / GB` estándar · `$0,03 / GB` en caché | `$0,09 / GB` estándar · `$0,03 / GB` en caché |
| **Usuarios activos mensuales (MAU)** | `50.000 MAU` | `100.000 MAU` | `100.000 MAU` |
| **Exceso de MAU** | No permitido | `$0,00325 / MAU` adicional | `$0,00325 / MAU` adicional |
| **Pausa por inactividad** | **Sí: tras 7 días** de actividad insuficiente en BD (aviso previo por correo; restauración manual hasta 1 año) | **No se pausa nunca** | **No se pausa nunca** |
| **Copias de seguridad diarias** | No incluidas | Retención de `7 días` | Retención de `14 días` |
| **Control de gasto y cumplimiento** | Sin cobros automáticos | *Spend Cap* activado por defecto (tope configurable) | *Spend Cap* configurable + SOC 2, ISO 27001, SSO |

**Aspectos marcados «por verificar» en Supabase:**
1. **Proporción de *cached egress* frente a *egress* estándar en el cubo privado `medios`:** Aunque `remoto.ts:108` envía `cacheControl: '3600'`, las descargas van autenticadas con cabecera `Authorization` (JWT) sobre un cubo privado con RLS. Por prudencia financiera, en todos los modelos de este documento se contabiliza el egress al precio estándar (`$0,09/GB`) y se marca como **por verificar** en producción real si la CDN de Supabase sirve parte de las lecturas repetidas como *cached egress* (`$0,03/GB`).
2. **Impuestos indirectos (IVA):** Los precios publicados de Supabase figuran en USD antes de impuestos locales aplicables según país y condición fiscal del titular (por verificar en la factura final).

---

### 3.2 Alternativas independientes para almacenamiento de archivos y respaldo externo

Consultadas el **2026-12-21**:

| Proveedor y servicio | Enlace oficial | Tarifa de almacenamiento | Capa gratuita | Transferencia de salida (egress) y operaciones | Notas relevantes (2026-12-21) |
|---|---|---|---|---|---|
| **Cloudflare R2** (almacenamiento de objetos compatible con S3) | <https://developers.cloudflare.com/r2/pricing/> | **Vigente hoy (`2026-12-21`):** `$0,015 / GB-mes` (Estándar). **Subida oficial anunciada:** `$0,0185 / GB-mes` desde `2027-01-01` (nuevas altas de pago por uso) y `2027-03-15` (existentes). Clase *Infrequent Access*: `$0,01 / GB-mes` (sin capa gratuita; recuperación `$0,01 / GB`). | `10 GB-mes` Estándar + `1 M` op. Clase A + `10 M` op. Clase B / mes | **Egress: `$0` (gratis)**. Op. Clase A (escrituras/listas): `$4,50 / millón`; Op. Clase B (lecturas): `$0,36 / millón`. | Sin coste de salida. En nuestros escenarios (≤ 22.500 escrituras y ≤ 25.000 lecturas/mes a 1.000 usuarios), las operaciones quedan cubiertas al 100 % por la capa gratuita (`$0,00`). |
| **Backblaze B2** (almacenamiento de objetos compatible con S3) | <https://www.backblaze.com/cloud-storage/pricing> | **`$6,95 / TB-mes`** (`$0,00695 / GB-mes`), facturado por byte-hora sin tamaño mínimo ni permanencia mínima. | Primeros `10 GB` siempre gratis | **Egress gratis hasta `3×` el almacenamiento medio mensual** (exceso a `$0,01 / GB`; gratis vía CDN asociadas). Llamadas API estándar gratuitas. | Subió anteriormente desde `$6/TB` a `$6,95/TB`. En todos nuestros escenarios de 1 a 10 años, la descarga mensual es `< 0,04×` lo almacenado, por lo que el egress resulta `$0,00`. |
| **Hetzner Storage Box** (respaldo SFTP / rsync / Restic / Borg / WebDAV) | <https://www.hetzner.com/storage/storage-box/> | Planes fijos mensuales (sin IVA): **BX11 (`1 TB`) `€3,20/mes`** · **BX21 (`5 TB`) `€10,90/mes`** · **BX31 (`10 TB`) `€20,80/mes`** · **BX41 (`20 TB`) `€40,60/mes`**. | Sin capa gratuita (`€0` de alta) | **Tráfico ilimitado incluido** (sin coste adicional de salida ni por operaciones). | Alojamiento en la Unión Europea (Alemania/Finlandia) bajo RGPD. Ideal para copias históricas con `rsync`, `Restic` o `Borg`. Precios sin IVA (en España `+21 %` IVA aplicable si es particular: **por verificar** según domicilio fiscal del titular). |
| **Hetzner Object Storage** (compatible con S3) | <https://www.hetzner.com/storage/object-storage/> | Paquete base **`€6,49/mes`** (incluye `1 TB` almacenamiento + `1 TB` egress/mes). Almacenamiento adicional: **`€6,26 / TB-mes`** (`€0,00626 / GB-mes`). | Sin capa gratuita | Exceso de tráfico saliente: **`€1,00 / TB`** (`€0,001 / GB`). Tráfico entrante gratis. | Alojamiento en la Unión Europea (Falkenstein, Núremberg o Helsinki). Precios sin IVA. |

---

## 4. Modelado de escenarios (1, 2, 100 y 1.000 usuarios × 1, 5 y 10 años)

### 4.1 Parámetros base y supuestos explícitos

Todos los cálculos utilizan unidades decimales (`1 GB = 1.000 MB = 1.000.000.000 B`) con aritmética exacta (`Decimal`) sobre los bytes medidos:

| Parámetro | Valor | Procedencia |
|---|---|---|
| Base de datos por cuaderno medido (`incrementoBase / 2`) | `233.472 B` (`0,233472 MB` = `0,000233472 GB`) | **medido** |
| Almacenamiento de archivos por cuaderno medido (`bytesCubo`) | `65.198.780 B` (`65,198780 MB` = `0,065198780 GB`) | **medido** |
| Transferencia de salida por descarga parcial en ordenador (`bajadaRegistro + bajadaArchivos`) | `13.376.706 B` (`13,376706 MB` = `0,013376706 GB`) | **medido** |
| Transferencia de salida por descarga completa de cuaderno (`bytesCubo + bajadaRegistro`) | `65.275.846 B` (`65,275846 MB` = `0,065275846 GB`) | **medido** (derivado de medidos) |
| **Actividad anual por usuario activo medio** | **`6` cuadernos medidos / usuario / año** (`0,5` / mes; es decir, 24 salidas, 120 fotos de 2,5 MB, 30 audios de 30 s y 564 sucesos/año) | **supuesto** |
| Crecimiento anual de base de datos por usuario | `1.400.832 B/año` (`1,400832 MB/año` = `0,001400832 GB/año`) | **estimado** (`6 × medido`) |
| Crecimiento anual de almacenamiento de archivos por usuario | `391.192.680 B/año` (`391,192680 MB/año` = `0,391192680 GB/año`, o `0,03259939 GB/mes`) | **estimado** (`6 × medido`) |
| **Transferencia de salida mensual base por usuario** | **`1` descarga parcial de ordenador / usuario / mes** (`13,376706 MB/mes` = `0,013376706 GB/mes` = `0,160520472 GB/año`) | **supuesto** |
| Facturación mensual acumulada en planes de pago | Cobro al cierre de cada mes `t = 1..12·H` sobre el volumen acumulado al final del mes `t` | **supuesto** |

---

### 4.2 Capacidad requerida y costes en Supabase Pro (escenario base)

En todas las tablas siguientes:
- **Coste mensual (mes final)** = `Base ($25,000) + Exceso BD + Exceso Storage + Exceso Egress`. Se muestran tres decimales en los sumandos variables para que **la suma aritmética cuadre exactamente** antes del redondeo final a dos decimales (`$0,01`).
- **Coste acumulado exacto** = suma mes a mes desde el mes `1` hasta el mes `12 × H` (`12`, `60` o `120` meses) de `($25,000 + exceso BD(t) + exceso Storage(t) + exceso Egress(t))`.
- Todas las columnas de capacidad y coste derivadas del uso supuesto tienen procedencia **estimado**.

#### A. 1 persona (`1` usuario · `0,5` cuadernos/mes · `13,38 MB/mes` salida)

| Horizonte | BD al final (MB / GB) | Storage al final (GB) | Egress mes / año / acum. (GB) | Base Pro / mes | Exceso BD + ST + Eg (mes final) | Coste Pro mes final | Base acum. + Excesos acum. (USD) | Coste Pro acumulado (USD) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| **1 año (12 m)** | `1,40 MB` (`0,0014 GB`) | `0,391 GB` | `0,013` / `0,16` / `0,16 GB` | `$25,000` | `$0,000 + $0,000 + $0,000` | **`$25,00`** | `$300,000 + $0,000` | **`$300,00`** |
| **5 años (60 m)** | `7,00 MB` (`0,0070 GB`) | `1,956 GB` | `0,013` / `0,16` / `0,80 GB` | `$25,000` | `$0,000 + $0,000 + $0,000` | **`$25,00`** | `$1.500,000 + $0,000` | **`$1.500,00`** |
| **10 años (120 m)** | `14,01 MB` (`0,0140 GB`) | `3,912 GB` | `0,013` / `0,16` / `1,61 GB` | `$25,000` | `$0,000 + $0,000 + $0,000` | **`$25,00`** | `$3.000,000 + $0,000` | **`$3.000,00`** |

#### B. 1 pareja (`2` usuarios · `1` cuaderno/mes · `26,75 MB/mes` salida)

| Horizonte | BD al final (MB / GB) | Storage al final (GB) | Egress mes / año / acum. (GB) | Base Pro / mes | Exceso BD + ST + Eg (mes final) | Coste Pro mes final | Base acum. + Excesos acum. (USD) | Coste Pro acumulado (USD) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| **1 año (12 m)** | `2,80 MB` (`0,0028 GB`) | `0,782 GB` | `0,027` / `0,32` / `0,32 GB` | `$25,000` | `$0,000 + $0,000 + $0,000` | **`$25,00`** | `$300,000 + $0,000` | **`$300,00`** |
| **5 años (60 m)** | `14,01 MB` (`0,0140 GB`) | `3,912 GB` | `0,027` / `0,32` / `1,61 GB` | `$25,000` | `$0,000 + $0,000 + $0,000` | **`$25,00`** | `$1.500,000 + $0,000` | **`$1.500,00`** |
| **10 años (120 m)** | `28,02 MB` (`0,0280 GB`) | `7,824 GB` | `0,027` / `0,32` / `3,21 GB` | `$25,000` | `$0,000 + $0,000 + $0,000` | **`$25,00`** | `$3.000,000 + $0,000` | **`$3.000,00`** |

#### C. `100` usuarios (`50` cuadernos/mes · `1,34 GB/mes` salida)

| Horizonte | BD al final (MB / GB) | Storage al final (GB) | Egress mes / año / acum. (GB) | Base Pro / mes | Exceso BD + ST + Eg (mes final) | Coste Pro mes final | Base acum. + Excesos acum. (USD) | Coste Pro acumulado (USD) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| **1 año (12 m)** | `140,08 MB` (`0,1401 GB`) | `39,119 GB` | `1,338` / `16,05` / `16,05 GB` | `$25,000` | `$0,000 + $0,000 + $0,000` | **`$25,00`** | `$300,000 + $0,000` | **`$300,00`** |
| **5 años (60 m)** | `700,42 MB` (`0,7004 GB`) | `195,596 GB` | `1,338` / `16,05` / `80,26 GB` | `$25,000` | `$0,000 + $2,036 + $0,000` | **`$27,04`** | `$1.500,000 + $30,881` | **`$1.530,88`** |
| **10 años (120 m)** | `1.400,83 MB` (`1,4008 GB`) | `391,193 GB` | `1,338` / `16,05` / `160,52 GB` | `$25,000` | `$0,000 + $6,202 + $0,000` | **`$31,20`** | `$3.000,000 + $280,122` | **`$3.280,12`** |

#### D. `1.000` usuarios (`500` cuadernos/mes · `13,38 GB/mes` salida)

| Horizonte | BD al final (MB / GB) | Storage al final (GB) | Egress mes / año / acum. (GB) | Base Pro / mes | Exceso BD + ST + Eg (mes final) | Coste Pro mes final | Base acum. + Excesos acum. (USD) | Coste Pro acumulado (USD) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| **1 año (12 m)** | `1.400,83 MB` (`1,4008 GB`) | `391,193 GB` | `13,377` / `160,52` / `160,52 GB` | `$25,000` | `$0,000 + $6,202 + $0,000` | **`$31,20`** | `$300,000 + $30,824` | **`$330,82`** |
| **5 años (60 m)** | `7.004,16 MB` (`7,0042 GB`) | `1.955,963 GB` | `13,377` / `160,52` / `802,60 GB` | `$25,000` | `$0,000 + $39,532 + $0,000` | **`$64,53`** | `$1.500,000 + $1.145,115` | **`$2.645,12`** |
| **10 años (120 m)** | `14.008,32 MB` (`14,0083 GB`) | `3.911,927 GB` | `13,377` / `160,52` / `1.605,20 GB` | `$25,000` | `$0,751 + $81,194 + $0,000` | **`$106,95`** | `$3.000,000 + $19,705 (BD) + $4.787,728 (ST)` | **`$7.807,43`** |

*Verificación de la fila 1.000 usuarios × 10 años:*
- Mes final: `25,000 + 0,751 + 81,194 + 0,000 = 106,945 USD` → **`$106,95`**. (Comprobación directa: `(14,00832 - 8) × 0,125 = 0,75104 USD`; `(3.911,9268 - 100) × 0,0213 = 81,19404 USD`).
- Acumulado 120 meses: `3.000,000 + 19,705 + 4.787,728 = 7.807,433 USD` → **`$7.807,43`**.
- **Nota sobre cómputo (por verificar bajo carga real):** En el escenario de 1.000 usuarios, si la concurrencia superara la capacidad de la instancia Micro incluida en `$25/mes`, habría que sumar el coste neto de escalar el cómputo (p. ej. `+$5/mes` para Small o `+$50/mes` para Medium).

---

### 4.3 ¿Qué límite se agota primero en cada escenario?

Todos los tiempos de agotamiento siguientes son **estimado** a partir del ritmo **supuesto** (`6` cuadernos/usuario/año = `0,03259939 GB/mes/usuario` de archivos y `0,000116736 GB/mes/usuario` de base de datos):

| Escenario | Plan Free (`500 MB` BD · `1 GB` ST · `5 GB/mes` Eg · `7 d` pausa) | Plan Pro (`8 GB` BD · `100 GB` ST · `250 GB/mes` Eg · `100.000 MAU`) |
|---|---|---|
| **1 persona** | **1.º Almacenamiento de archivos (1 GB)** en el **mes 31** (`30,7 meses`, ~`2,56 años`), salvo que ocurra antes una **pausa por inactividad de 7 días**. La BD tardaría ~`357 años` y el egress nunca se acerca al límite. | **Ninguno en 1, 5 ni 10 años.** Al ritmo supuesto, el primero en superarse sería **Storage (100 GB)** tras ~`255,6 años` (`3.068 meses`). |
| **1 pareja (2 personas)** | **1.º Almacenamiento de archivos (1 GB)** en el **mes 16** (`15,3 meses`, ~`1,28 años`). Cabe entero el primer año (`0,782 GB`), pero exige limpieza o migración al inicio del segundo año. | **Ninguno en 1, 5 ni 10 años.** El primero sería **Storage (100 GB)** tras ~`127,8 años` (`1.534 meses`). |
| **100 usuarios** | **1.º Almacenamiento de archivos (1 GB)** en el **mes 1** (en **~9 días**, al ritmo de `3,260 GB/mes`). La BD tardaría `42,8 meses` y el egress base (`1,34 GB/mes`) ni llegaría a los `5 GB/mes`. **Plan Free inviable.** | **1.º Almacenamiento de archivos (100 GB)** en el **mes 31** (`30,7 meses`, ~`2,56 años`). Desde el mes 31 comienza el cobro de exceso (`$0,0213/GB-mes`). BD (`1,40 GB` a 10 años) y egress (`1,34 GB/mes`) no se agotan. |
| **1.000 usuarios** | **1.º Almacenamiento de archivos (1 GB)** en el **primer día** (`32,60 GB/mes` ≈ `1,07 GB/día`). Además, el **Egress (5 GB/mes)** también se agota en el **mes 1** (`13,38 GB/mes`) y la **BD (500 MB)** en el **mes 5** (`4,28 meses`). **Plan Free inviable.** | **1.º Almacenamiento de archivos (100 GB)** en el **mes 4** (`3,07 meses`, ~`0,26 años`). **2.º Base de datos (8 GB)** en el **mes 69** (`68,5 meses`, ~`5,71 años`). El egress base (`13,38 GB/mes`) no agota los `250 GB/mes`. |

**Análisis de sensibilidad sobre el Egress (descarga completa o compartición intensiva):**  
Si cada usuario de un grupo de `1.000` personas descarga el equivalente a **1 cuaderno completo al mes** incluyendo los 5 audios WAV y las 20 fotos (`65,275846 MB/mes`), el egress asciende a `65,28 GB/mes` (aún por debajo de `250 GB/mes` en Pro, pero `13×` por encima de Free). Solo si cada usuario de los `1.000` generara más de `3,83` descargas completas al mes (`> 250 MB/mes/usuario`, por ejemplo por compartición intensiva de múltiples cuadernos en grupos grandes o restauraciones frecuentes de histórico antiguo en móviles nuevos) el egress superaría los `250 GB/mes` de Pro y pasaría a ser el mayor multiplicador de coste (`$0,09/GB`).

---

### 4.4 Coste comparativo en alternativas de almacenamiento externo (respaldo o descarga del cubo)

La tabla siguiente compara cuánto costaría almacenar **exactamente el mismo volumen de archivos (`Storage` al final de cada horizonte)** en las alternativas externas independientes del proveedor, tanto en su cuota mensual final como en el acumulado mes a mes (`t = 1..12·H`), frente al **sobrecoste** que supone el almacenamiento por encima de 100 GB en Supabase Pro. *(Nota: estas alternativas almacenan solo archivos/copias; no sustituyen por sí solas a PostgreSQL + Supabase Auth).*

| Escenario | Storage final (GB) | Exceso ST Supabase Pro (mes fin / acum.) | Cloudflare R2 hoy `$0,015/GB` (mes fin / acum.) | Cloudflare R2 desde 2027 `$0,0185/GB` (mes fin / acum.) | Backblaze B2 `$0,00695/GB` (mes fin / acum.) | Hetzner Object Storage (mes fin / acum., sin IVA) | Hetzner Storage Box (plan; mes fin / acum., sin IVA) |
|---|---:|---:|---:|---:|---:|---:|---|
| **1 u × 1 a** | `0,391 GB` | `$0,00 / $0,00` | `$0,00 / $0,00` | `$0,00 / $0,00` | `$0,00 / $0,00` | `€6,49 / €77,88` | BX11: `€3,20 / €38,40` |
| **1 u × 5 a** | `1,956 GB` | `$0,00 / $0,00` | `$0,00 / $0,00` | `$0,00 / $0,00` | `$0,00 / $0,00` | `€6,49 / €389,40` | BX11: `€3,20 / €192,00` |
| **1 u × 10 a** | `3,912 GB` | `$0,00 / $0,00` | `$0,00 / $0,00` | `$0,00 / $0,00` | `$0,00 / $0,00` | `€6,49 / €778,80` | BX11: `€3,20 / €384,00` |
| **2 u × 1 a** | `0,782 GB` | `$0,00 / $0,00` | `$0,00 / $0,00` | `$0,00 / $0,00` | `$0,00 / $0,00` | `€6,49 / €77,88` | BX11: `€3,20 / €38,40` |
| **2 u × 5 a** | `3,912 GB` | `$0,00 / $0,00` | `$0,00 / $0,00` | `$0,00 / $0,00` | `$0,00 / $0,00` | `€6,49 / €389,40` | BX11: `€3,20 / €192,00` |
| **2 u × 10 a** | `7,824 GB` | `$0,00 / $0,00` | `$0,00 / $0,00` | `$0,00 / $0,00` | `$0,00 / $0,00` | `€6,49 / €778,80` | BX11: `€3,20 / €384,00` |
| **100 u × 1 a** | `39,119 GB` | `$0,00 / $0,00` | `$0,44 / $2,17` | `$0,54 / $2,68` | `$0,20 / $1,01` | `€6,49 / €77,88` | BX11: `€3,20 / €38,40` |
| **100 u × 5 a** | `195,596 GB` | `$2,04 / $30,88` | `$2,78 / $80,64` | `$3,43 / $99,46` | `$1,29 / $37,36` | `€6,49 / €389,40` | BX11: `€3,20 / €192,00` |
| **100 u × 10 a** | `391,193 GB` | `$6,20 / $280,12` | `$5,72 / $337,16` | `$7,05 / $415,84` | `$2,65 / $156,22` | `€6,49 / €778,80` | BX11: `€3,20 / €384,00` |
| **1.000 u × 1 a** | `391,193 GB` | `$6,20 / $30,82` | `$5,72 / $36,34` | `$7,05 / $44,82` | `$2,65 / $16,84` | `€6,49 / €77,88` | BX11: `€3,20 / €38,40` |
| **1.000 u × 5 a** | `1.955,963 GB` | `$39,53 / $1.145,12` | `$29,19 / $885,85` | `$36,00 / $1.092,55` | `$13,52 / $410,45` | `€12,47 / €480,16` | BX11→BX21: `€10,90 / €423,00` |
| **1.000 u × 10 a** | `3.911,927 GB` | `$81,19 / $4.787,73` | `$58,53 / $3.532,07` | `$72,19 / $4.356,22` | `$27,12 / $1.636,53` | `€24,72 / €1.602,07` | BX11→BX21: `€10,90 / €1.077,00` |

**Lecturas clave de esta comparativa:**
1. **Para 1 persona y 1 pareja (`≤ 7,82 GB` a 10 años):** Tanto **Cloudflare R2** como **Backblaze B2** cuestan exactamente **`$0,00 / mes`** gracias a sus `10 GB` gratuitos permanentes. Incluso manteniendo el almacenamiento operativo gratis en la capa gratuita de R2 o B2 como segunda copia externa, el coste es nulo.
2. **Para 100 usuarios:** En el primer año (`39 GB`) todo el almacenamiento cabe dentro de los `100 GB` incluidos en Supabase Pro; usar B2 como respaldo externo cuesta solo `$0,20/mes` (`$1,01` el año 1) y `$2,65/mes` al final del año 10 (`$156,22` acumulados en 10 años).
3. **Para 1.000 usuarios a 5 y 10 años (`1,96 TB` a `3,91 TB`):** El almacenamiento adicional en Supabase Pro (`$0,0213/GB-mes`) cuesta más del triple que **Backblaze B2** (`$0,00695/GB-mes`), el triple o más que **Hetzner Object Storage** (`€6,26/TB-mes`) y casi ocho veces más que un **Hetzner Storage Box BX21** (`€10,90/mes` para 5 TB, `€1.077,00` acumulados en 10 años frente a `$4.787,73` de exceso en Supabase Pro). Además, **Cloudflare R2** encarecerá el GB en un `+23,3 %` el `2027-01-01` (de `$0,015` a `$0,0185/GB`), reduciendo su ventaja frente a Supabase Pro y dejándolo muy por detrás de B2 y Hetzner en grandes volúmenes fríos.

---

## 5. Estrategia de conservación a largo plazo independiente del proveedor

El proyecto parte de una arquitectura *local-first* donde el formato canónico de los datos no pertenece a Supabase ni a ningún proveedor de nube. Para garantizar la legibilidad y recuperación a 10+ años sin atadura tecnológica (*vendor lock-in*):

### 5.1 Formato abierto autosuficiente (`ZIP` + `sucesos.jsonl` + `medios/<sha256>`)
- **Exportación directa desde la aplicación («Guardar copia»):** Genera un archivo ZIP estándar (sin compresión propietaria, método `STORE`) con:
  1. `manifiesto.json` (`formato: "cdc-copia"`, `version: 1`), con el recuento de sucesos, lista de medios con sus bytes y lista explícita de `medios_faltantes`.
  2. `sucesos.jsonl`: registro completo en texto plano UTF-8 (un JSON por línea), con su cadena de integridad `carga_sha256` y `anterior_sha256`, idéntico al formato que lee el núcleo Python (`nucleo/registro/copia.py`) y que alimenta la exportación científica a *Darwin Core Archive* (`nucleo/exportar/dwca.py`).
  3. `medios/<sha256>`: **las fotografías originales con su EXIF intacto y los audios WAV originales**, nombrados por su huella SHA-256.
- **Precaución operativa por límite de formato (`zip.ts:13`):** Al no soportar ZIP64, **cada ZIP debe mantenerse por debajo de `4 GB` (`4.294.967.295 B`) y `65.535` entradas**. Para no alcanzar ese tope en horizontes de 5–10 años, conviene abrir un cuaderno nuevo por año natural o por campaña/temporada (p. ej. `Cuaderno 2026`, `Cuaderno 2027`) antes de superar ~50 cuadernos equivalentes (~`3,2 GB`).

### 5.2 Regla de respaldo 3-2-1 aplicada por escala

1. **Tres copias** de los datos, **dos soportes distintos**, **una fuera del domicilio**:
   - **Copia 1 (viva):** base SQLite y OPFS (*Origin Private File System*, sistema de archivos privado del navegador) en el teléfono/ordenador (más sincronización en Supabase si se usa nube).
   - **Copia 2 (local, soporte propio):** exportación periódica (mensual en temporada activa o tras cada salida relevante) en formato abierto `.zip` guardada en **disco duro externo propio o NAS doméstico** (p. ej. carpeta ordenada por año `YYYY/cuaderno-YYYYMMDD.zip` + extracción periódica verificada).
   - **Copia 3 (externa / *offsite*, proveedor distinto del de la nube operativa):**
     - **Para 1 persona o 1 pareja (`≤ 7,8 GB` en 10 años):** subir los `.zip` o la carpeta verificada a **Backblaze B2** o **Cloudflare R2** (coste **`$0,00/mes`** dentro de la capa gratuita de `10 GB`), o en un segundo disco físico guardado en otra vivienda.
     - **Para 100 usuarios (`~391 GB` en 10 años) o 1.000 usuarios (`~3,91 TB` en 10 años):** usar un **Hetzner Storage Box** en la Unión Europea (`BX11` 1 TB a `€3,20/mes` para 100 usuarios; `BX21` 5 TB a `€10,90/mes` para 1.000 usuarios) sincronizado mediante `Restic` o `rsync` sobre SSH, o un cubo **Backblaze B2** con *Object Lock* (inmutabilidad contra borrado accidental o secuestro de datos) a `$2,65/mes` (100 usuarios a 10 años) o `$27,12/mes` (1.000 usuarios a 10 años).

### 5.3 Verificación periódica de huellas SHA-256 y migración entre proveedores

- **En las copias locales ZIP:** usar el botón integrado de la aplicación **«Comprobar una copia contra este aparato…»** (`cliente/src/copia.ts`) o verificar por línea de comandos en Python/Unix que cada entrada en `medios/<sha256>` coincide con el `sha256` de su propio nombre y con `manifiesto.json`.
- **En copias de la nube (`supabase/herramientas/copia.ts`):**
  - `exportar(sb, cuaderno, carpeta)` extrae `sucesos.jsonl`, descarga todos los objetos del cubo `medios` (`original` y `mini`), verifica al vuelo la huella SHA-256 de cada archivo frente a `objeto.sha256_subido` y emite `manifiesto.json` (`formato: "cdc-copia-nube"`, `sucesos_sha256`).
  - `comprobarCarpeta(carpeta)` permite auditar periódicamente **sin red** toda la carpeta archivada contra corrupción silenciosa de disco (*bit rot*), validando `sucesos_sha256`, número de líneas y el SHA-256 y tamaño exacto de cada archivo.
  - **Migración con `restaurar(sb, carpeta)`:** permite levantar un cuaderno íntegro e idempotente en un proyecto nuevo de Supabase (o en otra instancia autoalojada de Supabase/PostgreSQL) en caso de cierre del proyecto original o cambio de cuenta/región. Debe tenerse en cuenta que `copia.ts` no exporta la tabla `miembro` ni `invitacion` (compartir se rehace manualmente), reasigna los dispositivos a la cuenta que restaura, y en despliegues comunitarios de 100–1.000 usuarios debe complementarse con `pg_dump` de administración + sincronización directa S3/Storage del cubo completo.
- **Orden crítico de restauración mixta (`manual-recuperacion.md`):** si un usuario conserva su `.zip` local (con EXIF y coordenadas exactas) y además tenía sincronización en Supabase, al cambiar de teléfono **debe restaurar primero el `.zip` y vincular la nube después**; hacerlo al revés detiene la restauración por discrepancia de contenido entre sucesos redactados y originales.

---

## 6. Síntesis de recomendaciones operativas

1. **Uso personal o de pareja (1–2 personas):**
   - Si no importa reactivar manualmente el proyecto tras semanas sin salir al campo y se mantiene el uso por debajo de `1 GB` (~15 cuadernos medidos, es decir ~2,5 años para 1 persona o ~1,3 años para 2), el **plan Free de Supabase (`$0/mes`)** combinado con **exportaciones ZIP mensuales a disco propio + capa gratuita de B2/R2 (`$0/mes`)** es suficiente y coste cero.
   - Si se quiere evitar por completo la pausa de 7 días y ganar `100 GB` y copias diarias de 7 días, pasar a **Supabase Pro (`$25/mes`)**, que cubre de sobra más de 10 años sin sobrecostes por consumo.
   - Para no sufrir nunca el límite de `1 GB` ni pagos mensuales en uso puramente familiar/personal, recordar que la sincronización es opcional: el cuaderno *local-first* más respaldo ZIP 3-2-1 funciona indefinidamente a coste `$0`.
2. **Despliegue comunitario (100 usuarios):**
   - **Plan Pro (`$25/mes`)** desde el inicio: los primeros ~2,5 años no hay sobrecostes (`$300/año`), y a los 10 años apenas sube a `$31,20/mes` (`$3.280,12` acumulados). Añadir un respaldo externo semanal del servidor (`pg_dump` + bucket) en **Hetzner Storage Box BX11 (`€3,20/mes`)** o **Backblaze B2 (`$0,20–$2,65/mes`)**.
3. **Despliegue amplio (1.000 usuarios):**
   - **Plan Pro (`$25/mes` base)** con *Spend Cap* monitorizado y prueba de carga real para confirmar si hace falta cómputo Small (`+$5/mes`). El almacenamiento en Supabase Pro crece hasta `$106,95/mes` al año 10 (`$7.807,43` acumulados).
   - Para respaldo externo completo a 5–10 años (`1,96–3,91 TB`), **Hetzner Storage Box BX21 (`€10,90/mes`)** o **Backblaze B2 (`$13,52–$27,12/mes`)** ofrecen entre `3×` y `7,5×` menor coste por GB que Supabase Storage o Cloudflare R2 (especialmente tras la subida de R2 a `$0,0185/GB` en 2027).
   - Antes de abrir a terceros, corregir el ajuste por defecto de `cuaderno.tope_bytes` (si se quiere limitar por usuario en Free/Pro) y decidir el proveedor de correo SMTP propio (`despliegue.md`, sección 4).
