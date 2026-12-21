# Auditoría independiente de aislamiento y permisos (Tarea A)

- **Fecha:** 2026-12-21
- **Rama y base:** `gemini/relevo` sobre `26f750d` (`_wt\cuaderno-gemini`, pila local `cuaderno-gemini` en puertos `56320–56329`).
- **Archivos auditados:** `supabase/migrations/20261220000001_sincronizacion.sql` (744 líneas), `cliente/src/perfil.ts`, `supabase/pruebas/*.test.ts`.
- **Pruebas nuevas entregadas:** `supabase/pruebas/gemini-aislamiento.test.ts` y `cliente/src/gemini-perfil.test.ts`.

---

## 1. Resumen por categoría

- **Ejecutado:**
  - `supabase/pruebas/gemini-aislamiento.test.ts` contra Postgres 17 + Supabase Storage local (`cuaderno-gemini`): 7/7 pruebas de endurecimiento superadas (bloqueo total a `anon`, revocación de las 4 funciones internas a `authenticated`, rutas raras en Storage, capitalización de correos en invitaciones, lectora contra todas las funciones de escritura, editora intentando elevar privilegios, carrera entre `retirar_miembro` y `subir_sucesos`) + **2 hallazgos de gravedad alta reproducidos en ejecución real** (`G-A-01` y `G-A-02`, marcados con `{ todo }` sin rebajar aserciones).
  - `cliente/src/gemini-perfil.test.ts`: 3/3 pruebas superadas (separación de claves/rutas del perfil `campo` frente a perfiles de la nube, limpieza de `localStorage` en `olvidarPerfil`, rechazo de valores maliciosos en `cdc.perfil`).
- **Simulado:**
  - `localStorage` en memoria dentro de `cliente/src/gemini-perfil.test.ts`.
- **Comprobado por lectura:**
  - Revisión completa de las 24 funciones (19 `SECURITY DEFINER` y 5 `SECURITY INVOKER`), confirmando que **todas** fijan `set search_path = ''`.
  - Revisión de las 7 políticas de lectura en `public.*`, ausencia de políticas de escritura en tablas y las 3 políticas en `storage.objects`.
  - Hallazgo `G-A-03` (techo `tope_bytes` en `puede_subir_archivo`), hallazgo `G-A-04` (huérfanos en OPFS al ejecutar `olvidarPerfil`) y discrepancia documental en `eliminar_mi_cuenta` (`20261220000001_sincronizacion.sql:703-719`).
- **Pendiente:**
  - Medición estadística de filtración por tiempos (timing side-channel) en red real de Supabase gestionado (fuera de alcance por prohibición de contactar con `*.supabase.co`).

---

## 2. Tabla completa de funciones y políticas de `20261220000001_sincronizacion.sql`

### 2.1 Funciones

| Función (`línea`) | Seguridad / `search_path` | Quién puede ejecutar | Quién puede operar (lógica interna) | Prueba que lo demuestra |
|---|---|---|---|---|
| `rol_en(text)` (`:142`) | `SECURITY DEFINER` · `''` | `authenticated` | Devuelve papel del llamante o `null` | `sincronizacion.test.ts:93`, `gemini-aislamiento.test.ts` (`anon`) |
| `mi_correo()` (`:153`) | `SECURITY DEFINER` · `''` | `authenticated` | Devuelve correo confirmado en minúsculas del llamante | `gemini-aislamiento.test.ts` (`anon`, capitalización) |
| `exigir_sesion()` (`:159`) | `INVOKER` · `''` | Revocada a `anon` y `authenticated` | Solo uso interno | `gemini-aislamiento.test.ts` (`4 funciones internas`) |
| `exigir_rol(text, text[])` (`:171`) | `INVOKER` · `''` | Revocada a `anon` y `authenticated` | Solo uso interno | `gemini-aislamiento.test.ts` (`4 funciones internas`) |
| `crear_cuaderno(text, text)` (`:229`) | `SECURITY DEFINER` · `''` | `authenticated` | Cualquier cuenta (≤ 10 cuadernos; idempotente solo para propietario; rechaza eliminados) | `sincronizacion.test.ts:113,553`, `gemini-aislamiento.test.ts` |
| `eliminar_cuaderno(text)` (`:255`) | `SECURITY DEFINER` · `''` | `authenticated` | Solo `propietario` (si 0 archivos en Storage) | `sincronizacion.test.ts:553`, `gemini-aislamiento.test.ts` |
| `invitar(text, text, text, int)` (`:274`) | `SECURITY DEFINER` · `''` | `authenticated` | Solo `propietario` (≤ 20 activas; 1–30 días; no auto-invitación) | `sincronizacion.test.ts:163`, `gemini-aislamiento.test.ts` |
| `revocar_invitacion(uuid)` (`:308`) | `SECURITY DEFINER` · `''` | `authenticated` | Solo `propietario` del cuaderno de la invitación | `sincronizacion.test.ts:194`, `gemini-aislamiento.test.ts` |
| `aceptar_invitacion(uuid)` (`:320`) | `SECURITY DEFINER` · `''` | `authenticated` | Solo cuenta cuyo `mi_correo()` coincide con `inv.correo` (insensible a mayúsculas) | `sincronizacion.test.ts:163`, `gemini-aislamiento.test.ts` |
| `cambiar_rol(text, uuid, text)` (`:347`) | `SECURITY DEFINER` · `''` | `authenticated` | Solo `propietario` (solo `lector` o `editor`; revoca invitaciones pendientes) | `revision.test.ts:166`, `gemini-aislamiento.test.ts` |
| `retirar_miembro(text, uuid)` (`:365`) | `SECURITY DEFINER` · `''` | `authenticated` | Solo `propietario` (revoca invitaciones pendientes y borra miembro) | `sincronizacion.test.ts:269`, `gemini-aislamiento.test.ts` (carrera) |
| `salir_de_cuaderno(text)` (`:378`) | `SECURITY DEFINER` · `''` | `authenticated` | El propio miembro (borra su fila en `miembro`) | Comprobado por lectura (`:378-385`) |
| `sha256_hex(text)` (`:389`) | `INVOKER` · `''` | Revocada a `anon` y `authenticated` | Solo uso interno | `gemini-aislamiento.test.ts` (`4 funciones internas`) |
| `cursores(text)` (`:396`) | `SECURITY DEFINER` · `''` | `authenticated` | `propietario`, `editor`, `lector` | `sincronizacion.test.ts:113,215`, `gemini-aislamiento.test.ts` |
| `subir_sucesos(text, jsonb)` (`:413`) | `SECURITY DEFINER` · `''` | `authenticated` | `propietario`, `editor` (≤ 500/lote, ≤ 250 000/cuaderno, aparato exclusivo por cuenta) | `sincronizacion.test.ts:215,237,518`, `gemini-aislamiento.test.ts` |
| `redactar_suceso(text, text, text, text)` (`:522`) | `SECURITY DEFINER` · `''` | `authenticated` | `propietario`, `editor` que sea `autor` del suceso (**ver G-A-01**) | `sincronizacion.test.ts:433`, `gemini-aislamiento.test.ts` (**G-A-01**) |
| `cuaderno_de_ruta(text)` (`:578`) | `INVOKER` · `''` | `authenticated` | Extrae UUID si cumple `^[0-9a-f-]{36}/(original\|mini)/[0-9a-f]{64}$` | `gemini-aislamiento.test.ts` (rutas raras) |
| `bytes_usados(text)` (`:584`) | `SECURITY DEFINER` · `''` | Revocada a `anon` y `authenticated` | Solo uso interno | `gemini-aislamiento.test.ts` (`4 funciones internas`) |
| `adjunto_mio(text, text)` (`:593`) | `SECURITY DEFINER` · `''` | `authenticated` | Comprueba si `auth.uid()` subió `medio.adjuntado` con ese hash (**ver G-A-02**) | `revision.test.ts:130`, `gemini-aislamiento.test.ts` (**G-A-02**) |
| `puede_subir_archivo(text)` (`:602`) | `SECURITY DEFINER` · `''` | `authenticated` | `propietario` o `editor` + `adjunto_mio` + `bytes_usados < tope_bytes` (**ver G-A-03**) | `sincronizacion.test.ts:296,339`, `gemini-aislamiento.test.ts` |
| `registrar_objeto(...)` (`:625`) | `SECURITY DEFINER` · `''` | `authenticated` | `propietario`, `editor` con `adjunto_mio` y archivo presente en Storage con tamaño exacto | `revision.test.ts:153`, `gemini-aislamiento.test.ts` |
| `olvidar_objeto(text, text)` (`:652`) | `SECURITY DEFINER` · `''` | `authenticated` | Solo `propietario` tras borrar el objeto del cubo | `revision.test.ts:183`, `gemini-aislamiento.test.ts` |
| `anotar_conflicto(...)` (`:666`) | `SECURITY DEFINER` · `''` | `authenticated` | `propietario`, `editor` (≤ 500 abiertos) | `sincronizacion.test.ts:468`, `gemini-aislamiento.test.ts` |
| `resolver_conflicto(uuid)` (`:689`) | `SECURITY DEFINER` · `''` | `authenticated` | `propietario`, `editor` | `gemini-aislamiento.test.ts` |
| `eliminar_mi_cuenta()` (`:707`) | `SECURITY DEFINER` · `''` | `authenticated` | Propia cuenta, sin cuadernos propios ni sucesos/objetos en cuadernos ajenos | `sincronizacion.test.ts:577` |

### 2.2 Políticas de seguridad a nivel de fila (RLS) y Storage

| Tabla / cubo | Política (`línea`) | Operación | Quién puede | Prueba que lo demuestra |
|---|---|---|---|---|
| `public.cuaderno` | `cuaderno_ver` (`:197`) | `SELECT` | `authenticated` con `rol_en(cuaderno_id) is not null` | `sincronizacion.test.ts:93,149` |
| `public.cuaderno_eliminado` | *(sin política)* (`:220`) | — | Nadie desde fuera | Comprobado por lectura (`:220,223`) |
| `public.miembro` | `miembro_ver` (`:201`) | `SELECT` | Propia fila o `propietario` del cuaderno | `sincronizacion.test.ts:93` |
| `public.invitacion` | `invitacion_ver` (`:205`) | `SELECT` | `propietario` o destinatario (`correo = mi_correo()`) | `sincronizacion.test.ts:163` |
| `public.dispositivo` | `dispositivo_ver` (`:208`) | `SELECT` | Miembro o `propietario` | `sincronizacion.test.ts:93` |
| `public.suceso` | `suceso_ver` (`:211`) | `SELECT` | Miembro o `propietario` | `sincronizacion.test.ts:93,269`, `gemini-aislamiento.test.ts` |
| `public.objeto` | `objeto_ver` (`:214`) | `SELECT` | Miembro o `propietario` | `sincronizacion.test.ts:93` |
| `public.conflicto` | `conflicto_ver` (`:217`) | `SELECT` | Miembro o `propietario` | `sincronizacion.test.ts:468` |
| Todas `public.*` | `revoke all` (`:223`) | `INSERT/UPDATE/DELETE` | Nadie (bloqueado por privilegios + ausencia de políticas) | `sincronizacion.test.ts:132` |
| `storage.objects` (`medios`) | `medios_ver` (`:613`) | `SELECT` | `authenticated` con `rol_en(cuaderno_de_ruta(name)) is not null` | `sincronizacion.test.ts:93`, `gemini-aislamiento.test.ts` |
| `storage.objects` (`medios`) | `medios_subir` (`:616`) | `INSERT` | `authenticated` si `puede_subir_archivo(name)` | `sincronizacion.test.ts:296`, `gemini-aislamiento.test.ts` |
| `storage.objects` (`medios`) | *(sin política)* (`:619`) | `UPDATE` | Nadie (inmutable) | `sincronizacion.test.ts:296` |
| `storage.objects` (`medios`) | `medios_borrar` (`:621`) | `DELETE` | Solo `propietario` | `revision.test.ts:183`, `gemini-aislamiento.test.ts` |

---

## 3. Hallazgos detallados con reproducción mínima

### G-A-01 · Gravedad alta · `redactar_suceso` permite borrar cualquier campo no redactable (**Ejecutado**)
- **Archivo y línea:** `supabase/migrations/20261220000001_sincronizacion.sql:553-560`.
- **Causa:** El bucle recorre `jsonb_object_keys(nueva)` pero nunca recorre `jsonb_object_keys(vieja)`. Si un cliente envía `p_carga = '{}'` (o elimina cualquier clave no perteneciente a `redactables`), el bucle hace 0 iteraciones y sobrescribe la carga borrando `cdc:notas`, `dwc:eventDate`, etc.
- **Reproducción mínima:** `supabase/pruebas/gemini-aislamiento.test.ts`, test `HALLAZGO G-A-01` (marcado con `{ todo }`).
- **Corrección propuesta (para Claude):** añadir un segundo bucle sobre `select jsonb_object_keys(vieja)` exigiendo que toda clave que no esté en `redactables` exista en `nueva` (`if not (clave = any (redactables)) and not (nueva ? clave) then raise exception ...`).

### G-A-02 · Gravedad alta · `adjunto_mio` puede engañarse con un objeto JSON anidado (**Ejecutado**)
- **Archivo y línea:** `supabase/migrations/20261220000001_sincronizacion.sql:593-600`.
- **Causa:** Usa `position('"cdc:hashSha256":"' || p_hash || '"' in s.carga) > 0` sobre texto plano. Una editora puede subir un suceso `medio.adjuntado` cuya carga es `{"cdc:hashSha256":"<su_hash>","extra":{"cdc:hashSha256":"<hash_ajeno>"}}` y hacer que `adjunto_mio(cuaderno, hash_ajeno)` devuelva `true`, pudiendo ocupar en Storage el archivo de un medio de la propietaria.
- **Reproducción mínima:** `supabase/pruebas/gemini-aislamiento.test.ts`, test `HALLAZGO G-A-02` (marcado con `{ todo }`).
- **Corrección propuesta (para Claude):** comprobar `(s.carga::jsonb ->> 'cdc:hashSha256') = p_hash` (en el nivel raíz del objeto JSON).

### G-A-03 · Gravedad media · `puede_subir_archivo` permite superar `tope_bytes` hasta en 25 MiB por subida (**Comprobado por lectura**)
- **Archivo y línea:** `supabase/migrations/20261220000001_sincronizacion.sql:602-611`.
- **Causa:** Verifica `bytes_usados(cuaderno) < tope_bytes` sin sumar el tamaño del archivo entrante ni serializar subidas concurrentes.

### G-A-04 · Gravedad media · `olvidarPerfil` no borra OPFS y `perfilPara` trunca el UUID a 16 hex (**Comprobado por lectura**)
- **Archivo y línea:** `cliente/src/perfil.ts:44-59`.
- **Causa:** `olvidarPerfil` solo limpia `localStorage`, dejando en OPFS la base `campo-<id>` y los medios `medios@<id>`. Además, `perfilPara` recorta el UUID a 16 caracteres hexadecimales sin diferenciar cuenta.
