# Auditoría documental y contradicciones (Tarea G)

- **Fecha:** 2026-12-21
- **Rama y revisión:** `gemini/relevo` sobre `26f750d` (`_wt\cuaderno-gemini`)
- **Documentos comparados:**
  - `C:\Users\Pablo\Documents\naturaleza\acta-cuaderno-2026-12-20\ACTA.md`
  - `C:\Users\Pablo\Documents\naturaleza\acta-cuaderno-2026-12-20\PROPUESTA.md`
  - `README.md`
  - `package.json`
  - `docs/sincronizacion/diseno.md`
  - `docs/sincronizacion/despliegue.md`
  - `docs/sincronizacion/medicion.json`
  - `docs/privacidad/datos.md`
  - `docs/licencias.md`
  - `docs/mudanza.md`
  - Referencias de contraste en código y esquema: `supabase/migrations/20261220000001_sincronizacion.sql` y `cliente/src/pantalla-nube.tsx`.

---

## Ejecutado

- No aplica ejecución de pruebas en esta tarea documental; la verificación de cifras y comportamientos reales se ha contrastado directamente contra los resultados de `docs/sincronizacion/medicion.json`, `ACTA.md` y los informes de ejecución de las tareas previas del relevo (`relevo-gemini/A-aislamiento.md` y `relevo-gemini/B-compartir.md`).

## Simulado

- Ninguno.

## Comprobado por lectura

Lectura íntegra y cotejo línea por línea de los diez documentos enumerados arriba. Se han detectado **once contradicciones o discrepancias reales** en estado de pruebas, despliegue, licencias, cifras medidas y comportamiento de borrado de cuenta. En ningún caso se han modificado los archivos existentes.

### 1. `PROPUESTA.md` frente a `ACTA.md`: ensayo en navegador y proyecto gestionado

- **Archivo y líneas:** `C:\Users\Pablo\Documents\naturaleza\acta-cuaderno-2026-12-20\PROPUESTA.md:41-45`
- **Contrasta con:** `ACTA.md:8-11`, `ACTA.md:17-18`, `ACTA.md:116-142` y `ACTA.md:157-176`.
- **Texto actual (`PROPUESTA.md:41-45`):**
  ```markdown
  ## Sin comprobar

  - La aplicación en un navegador: ni la pantalla nueva, ni los perfiles, ni las miniaturas.
  - Un proyecto gestionado de Supabase.
  - Un teléfono Android.
  ```
- **Texto propuesto:**
  ```markdown
  ## Sin comprobar

  - La aplicación instalada con trabajador de servicio ni en un teléfono Android real (el ensayo de navegador en escritorio se hizo con el servidor de desarrollo contra la pila local, sin trabajador de servicio y sin botones de compartición en pantalla).
  - Sesiones reales, entrada por enlace, sincronización y compartición en el proyecto gestionado de Supabase (el esquema, la configuración de acceso sin plantillas y el diagnóstico 8/8 sí están aplicados).
  - Fotos reales de un teléfono y un audio WAV (*Waveform Audio File Format*, formato de audio sin pérdida) grabado de verdad.
  ```

### 2. `ACTA.md` (tabla final) frente a `ACTA.md` (sección «Proyecto gestionado»): autocontradicción interna

- **Archivo y líneas:** `C:\Users\Pablo\Documents\naturaleza\acta-cuaderno-2026-12-20\ACTA.md:255`, `ACTA.md:259` y `ACTA.md:267-268`
- **Contrasta con:** `ACTA.md:9-10`, `ACTA.md:18` y `ACTA.md:157-176` (donde ya consta que Pablo aprobó el plan el 20 de diciembre por la noche y se aplicaron la migración `db push`, `config push` sin plantillas, el diagnóstico 8 de 8 y `cliente/.env.production.local` en el proyecto gestionado `fwvqapmzuvgiintbxglp`).
- **Texto actual (`ACTA.md:255`):**
  ```markdown
  | Configuración de acceso (`config.jsonc`) | Ensayada en local; `config push` a un proyecto gestionado, sin ensayar |
  ```
- **Texto actual (`ACTA.md:259`):**
  ```markdown
  | Proyecto gestionado, correo real, dominio | Sin hacer |
  ```
- **Texto actual (`ACTA.md:267-268`):**
  ```markdown
  1. **Dar el visto bueno al plan de conexión con el proyecto gestionado** (está en la
     conversación): no se ha aplicado nada en él.
  ```
- **Texto propuesto:**
  - En `:255`: `| Configuración de acceso (`config.jsonc`) | Ensayada en local; aplicada en el proyecto gestionado sin el bloque de plantillas (`--workdir` aparte) |`
  - En `:259`: `| Sesiones en proyecto gestionado, correo real, dominio | Sin hacer (esquema y acceso ya aplicados en `fwvqapmzuvgiintbxglp`) |`
  - En `:267-268`: sustituir por `1. **Probar el alta de la primera cuenta y la entrada por enlace en el proyecto gestionado `fwvqapmzuvgiintbxglp`**: el esquema y la configuración ya están aplicados, falta crear la primera cuenta y sincronizar.`

### 3. `docs/sincronizacion/despliegue.md:7-8` frente a `docs/sincronizacion/despliegue.md:87-89`

- **Archivo y líneas:** `docs/sincronizacion/despliegue.md:7-8`
- **Contrasta con:** `docs/sincronizacion/despliegue.md:87-89` («Comprobado el 20-12-2026 al subir la configuración: `config push` falla entero...») y `ACTA.md:157-176`.
- **Texto actual (`docs/sincronizacion/despliegue.md:7-8`):**
  ```markdown
  Nada de este documento se ha ejecutado contra un proyecto gestionado. Los pasos de la sección
  «Proyecto gestionado» están preparados y sin ensayar en destino.
  ```
- **Texto propuesto:**
  ```markdown
  Los pasos de esquema (`db push`), configuración sin plantillas (`config push`) y diagnóstico con
  la clave publicable se ejecutaron el 20-12-2026 sobre el proyecto gestionado de pruebas. Siguen
  sin ensayar en destino el alta de cuentas, la entrada por enlace, la sincronización y la
  compartición.
  ```

### 4. `README.md:15, 64-65` frente a `ACTA.md`: navegador con dos direcciones y proyecto gestionado

- **Archivo y líneas:** `README.md:15` y `README.md:64-65`
- **Contrasta con:** `ACTA.md:17-18`, `ACTA.md:116-140` y `ACTA.md:157-176`.
- **Texto actual (`README.md:15`):**
  ```markdown
  > **Estado: en desarrollo.** La versión publicada es la de uso local. La sincronización opcional entre aparatos está en una rama candidata, probada contra una pila local y sin desplegar.
  ```
- **Texto actual (`README.md:64-65`):**
  ```markdown
  **No está desplegado.** Está probado contra la pila local; falta el proyecto gestionado, el
  ensayo en un navegador con dos direcciones y un teléfono.
  ```
- **Texto propuesto (`README.md:15`):**
  ```markdown
  > **Estado: en desarrollo.** La versión publicada es la de uso local. La sincronización opcional entre aparatos está en una rama candidata, probada contra una pila local y en navegador de escritorio, con el esquema aplicado en el proyecto gestionado pero sin sesiones ni despliegue al público.
  ```
- **Texto propuesto (`README.md:64-65`):**
  ```markdown
  **No está desplegado al público.** Está probado contra la pila local y en navegador de escritorio
  con dos orígenes de desarrollo; faltan sesiones y sincronización en el proyecto gestionado, la
  aplicación instalada con trabajador de servicio y probar en un teléfono real.
  ```

### 5. `docs/mudanza.md:64` frente a `ACTA.md:17, 130-138`

- **Archivo y líneas:** `docs/mudanza.md:64`
- **Contrasta con:** `ACTA.md:17` y `ACTA.md:138` (donde sí se ensayó la mudanza entre `antigua.localhost` y `nueva.localhost` en Chromium 156 con servidor de desarrollo, aunque sin el aviso `VITE_ORIGEN_NUEVO` ni trabajador de servicio).
- **Texto actual (`docs/mudanza.md:64`):**
  ```markdown
  - **Sin ensayar**: dos orígenes reales en un navegador, y un teléfono. Ver el acta.
  ```
- **Texto propuesto:**
  ```markdown
  - **Sin ensayar**: el aviso en pantalla con `VITE_ORIGEN_NUEVO`, dos dominios HTTPS (Protocolo Seguro de Transferencia de Hipertexto) reales con trabajador de servicio, y un teléfono físico. (La copia, la restauración y la comprobación entre `antigua.localhost` y `nueva.localhost` sí se ensayaron en navegador de escritorio con el servidor de desarrollo; ver el acta.)
  ```

### 6. `docs/licencias.md:18-22` frente a `package.json:6` y `README.md:3-7`

- **Archivo y líneas:** `docs/licencias.md:18-22`
- **Contrasta con:** `package.json:6` (`"description": "Cuaderno de campo digital. Local primero, con sincronización opcional (ver README)."`) y `README.md:3-7` (que ya distingue entre la edición personal y la comercial, tal como resume `PROPUESTA.md:30-31`).
- **Texto actual (`docs/licencias.md:18-22`):**
  ```markdown
  «Fuentes y licencias»: «La licencia del código está sin decidir»]. `package.json` declara
  `"private": true` y en `description` «Uso personal, no comercial». **Decisión pendiente del
  titular**: hasta que se elija licencia, nadie más tiene permiso de uso, y la descripción de
  `package.json` y la primera línea del README («Uso personal y no comercial») hay que cambiarlas
  cuando se decida la edición comercial.
  ```
- **Texto propuesto:**
  ```markdown
  «Fuentes y licencias»: «La licencia del código está sin decidir»]. `package.json` declara
  `"private": true` y en `description` «Cuaderno de campo digital. Local primero, con
  sincronización opcional (ver README).», mientras que `README.md` ya distingue entre edición
  personal y edición comercial. **Decisión pendiente del titular**: hasta que se elija licencia y
  se publique el fichero `LICENSE`, nadie más tiene permiso de uso sobre el código propio.
  ```

### 7. `docs/licencias.md:143-144` frente a `ACTA.md:222`: diferencia de tamaño en la construcción comercial

- **Archivo y líneas:** `docs/licencias.md:143-144`
- **Contrasta con:** `ACTA.md:222` («pesa 32,4 MB frente a 34,3 MB»; MB = megabytes).
- **Texto actual (`docs/licencias.md:143-144`):**
  ```markdown
  (`cliente/vite.config.ts`). Comprobado: la construcción comercial tiene un trabajador menos,
  no contiene TensorFlow.js y pesa 1,8 MB menos (32,4 MB frente a 34,3 MB).
  ```
- **Texto propuesto:**
  ```markdown
  (`cliente/vite.config.ts`). Comprobado: la construcción comercial tiene un trabajador menos,
  no contiene TensorFlow.js y pesa 1,9 MB menos sobre las cifras redondeadas (32,4 MB frente a 34,3 MB).
  ```
  *(Nota: la diferencia puede deberse a redondeo desde bytes exactos —por ejemplo 34,25 MB menos 32,44 MB daría 1,81 MB—, pero la resta literal de las cifras publicadas es 1,9 MB y conviene unificarla o indicar el valor exacto en bytes.)*

### 8. `docs/sincronizacion/despliegue.md:128` frente a `ACTA.md:240` y `docs/sincronizacion/medicion.json:35-36`

- **Archivo y líneas:** `docs/sincronizacion/despliegue.md:128`
- **Contrasta con:** `docs/sincronizacion/medicion.json:35-36` (`bajadaRegistro = 77.066` bytes y `bajadaArchivos = 13.299.640` bytes, suma total `13.376.706` bytes ≈ `13,4 MB`) y `ACTA.md:240` (`13,4 MB en 29 peticiones`).
- **Texto actual (`docs/sincronizacion/despliegue.md:128`):**
  ```markdown
  | Transferencia de salida | 5 GB al mes | 13,3 MB por aparato que lo abre |
  ```
- **Texto propuesto:**
  ```markdown
  | Transferencia de salida | 5 GB al mes | 13,4 MB por aparato que lo abre (13,3 MB en archivos y 77 KB [kilobytes] del registro; GB = gigabytes) |
  ```

### 9. `docs/licencias.md:175-178`: suma interna del desglose de dependencias en `package-lock.json`

- **Archivo y líneas:** `docs/licencias.md:175-178`
- **Contrasta consigo mismo:** el total declarado es `193` entradas sin dependencias de desarrollo, pero las categorías listadas (`92 + 16 + 20 + 12 + 1 + 2`) suman exactamente **143 entradas** (faltan 50 entradas sin contabilizar o la cifra total declarada es errónea).
- **Texto actual (`docs/licencias.md:175-178`):**
  ```markdown
  - Dependencias que arrastra el paquete de ejecución (193 entradas en `package-lock.json`, sin
    las de desarrollo): 92 MIT, 16 ISC, 20 BSD, 12 Apache 2.0 o doble MIT/Apache, 1 0BSD y 2 sin
    campo de licencia en el lock. Todas las declaradas son permisivas; no se ha leído el texto
  ```
- **Texto propuesto:**
  - Recontar el filtro exacto sobre `package-lock.json` para que el número total coincida con la suma del desglose (o bien aclarar qué 50 entradas quedan excluidas —por ejemplo opcionales o duplicadas— entre el total `193` y las `143` desglosadas).

### 10. Borrado de cuenta con aportaciones en cuadernos ajenos (`despliegue.md`, `ACTA.md`, `pantalla-nube.tsx`, comentario SQL —*Structured Query Language*, lenguaje de consulta de bases de datos— frente a `datos.md` y código SQL)

- **Archivos y líneas:**
  - `docs/sincronizacion/despliegue.md:156-157`
  - `ACTA.md:99-100`
  - `cliente/src/pantalla-nube.tsx:500-502`
  - `supabase/migrations/20261220000001_sincronizacion.sql:703-706`
- **Contrasta con:** `docs/privacidad/datos.md:82` («La cuenta de alguien que editó cuadernos ajenos | No puede borrarla sola: sus apuntes están en el cuaderno de otro | Ver pendientes») y la implementación real en `supabase/migrations/20261220000001_sincronizacion.sql:715-719`, que **bloquea** el borrado si existen filas del usuario en `public.suceso` o `public.objeto` de cuadernos ajenos.
- **Textos actuales:**
  - `docs/sincronizacion/despliegue.md:156-157`: ««Borrar mi cuenta» borra la cuenta cuando ya no tiene cuadernos.»
  - `ACTA.md:99-100`: «Borrar la cuenta exige haber eliminado antes los cuadernos propios.»
  - `cliente/src/pantalla-nube.tsx:500-502`: «Antes elimina de la nube tus cuadernos (arriba). Borrar la cuenta quita tu acceso a los que te compartían y no se puede deshacer.»
  - `supabase/migrations/20261220000001_sincronizacion.sql:704-706`: «Sale de los cuadernos ajenos; los sucesos que escribió en ellos se quedan, porque son del cuaderno de otro, pero ya sin su cuenta detrás...»
- **Textos propuestos:**
  - En `despliegue.md:156-157`: ««Borrar mi cuenta» borra la cuenta cuando ya no tiene cuadernos propios ni aportaciones (sucesos u objetos) en cuadernos de otras personas.»
  - En `ACTA.md:99-100`: «Borrar la cuenta exige haber eliminado antes los cuadernos propios y no conservar aportaciones en cuadernos ajenos.»
  - En `pantalla-nube.tsx:500-502`: añadir «Si has añadido apuntes o fotos como editor en cuadernos de otra persona, la base no deja borrar la cuenta sola (consulta `docs/privacidad/datos.md`).»
  - En `20261220000001_sincronizacion.sql:704-706`: actualizar el comentario para reflejar que `eliminar_mi_cuenta()` rechaza el borrado mientras existan aportaciones en cuadernos ajenos (o bien cambiar el comportamiento cuando se decida el punto 3 de `docs/privacidad/datos.md`).

### 11. Unidades de almacenamiento por cuaderno (`docs/sincronizacion/despliegue.md:138` frente a `20261220000001_sincronizacion.sql:25`)

- **Archivo y líneas:** `docs/sincronizacion/despliegue.md:138`
- **Contrasta con:** `supabase/migrations/20261220000001_sincronizacion.sql:25` (`tope_bytes bigint not null default 524288000`, es decir, `500 × 1024 × 1024` = **500 MiB** [mebibytes] binarios = `524,3 MB` [megabytes] decimales), mientras que en el resto de `despliegue.md` se distinguen `MiB` binarios (`25 MiB` en `:59, :140, :143`) y `MB` decimales (`65,2 MB` en `:126`, `0,23 MB` en `:127`).
- **Texto actual (`docs/sincronizacion/despliegue.md:138`):**
  ```markdown
  - Tope por cuaderno (`cuaderno.tope_bytes`, 500 MB por defecto): al llegar, las subidas se
  ```
- **Texto propuesto:**
  ```markdown
  - Tope por cuaderno (`cuaderno.tope_bytes`, 500 MiB —mebibytes, 524,3 MB— por defecto): al llegar, las subidas se
  ```

## Pendiente

- Aplicar las correcciones anteriores en `PROPUESTA.md`, `ACTA.md`, `README.md`, `docs/sincronizacion/despliegue.md`, `docs/mudanza.md`, `docs/licencias.md`, `cliente/src/pantalla-nube.tsx` y el comentario de `supabase/migrations/20261220000001_sincronizacion.sql` una vez revisadas por el coordinador.
- Recontar el desglose exacto de dependencias en `package-lock.json` (`193` frente a `143`) y los bytes exactos de construcción comercial vs. personal (`32,4 MB` frente a `34,3 MB`).
- Archivar en el repositorio o en la carpeta del acta las tres capturas del ensayo de navegador del 20-12-2026 mencionadas en `ACTA.md:141-142` (actualmente solo residen en la conversación original).
