# Sincronización: desarrollo local y despliegue

La sincronización es opcional y vive en un proyecto de Supabase **propio**, independiente de
Terra Aperta. El diseño y sus razones están en [diseno.md](diseno.md). Aquí está cómo se
levanta: primero en local, con cuentas ficticias, y luego en un proyecto gestionado.

Los pasos de esquema (`db push`), configuración sin plantillas (`config push`) y diagnóstico con
la clave publicable se ejecutaron el 20-12-2026 sobre el proyecto gestionado de pruebas
(solo la primera migración, ver abajo). Siguen sin ensayar en destino el alta de cuentas, la
entrada por enlace, la sincronización y la compartición. Nada de esto se ha probado en un
teléfono real.

## Pila local

Hace falta Docker y la CLI de Supabase (`npx supabase`, versión 3.7 en el ensayo).

```bash
npx supabase start -x realtime,imgproxy,postgres-meta,studio,edge-runtime,logflare,vector,supavisor
```

Aplica `supabase/migrations/` y deja la API en `http://127.0.0.1:55321`, la base en el puerto
55322 y el correo de pruebas (Mailpit) en `http://127.0.0.1:55324`. Los códigos de acceso de
las cuentas ficticias se leen ahí.

```bash
npm run prueba:sinc
```

Son 55 pruebas con cuentas ficticias (`*@prueba.invalid`), que se crean y se borran solas.
Las pruebas se niegan a correr contra algo que no sea `127.0.0.1`.

Para usar la aplicación contra la pila local, crea `cliente/.env.development.local` (no se versiona) con la
dirección y la clave **publicable** que imprime `npx supabase status`:

```
VITE_SUPABASE_URL=http://127.0.0.1:55321
VITE_SUPABASE_CLAVE_PUBLICABLE=sb_publishable_…
```

Sin ese fichero la aplicación es la de siempre: local y sin cuenta.

## Proyecto gestionado

Lo crea Pablo. Estos son los pasos, en orden.

### 1. Crear el proyecto

- Organización personal, no de empresa. Plan gratuito.
- Región de la Unión Europea (Fráncfort o París). No se puede cambiar después.
- La contraseña de la base se queda en el gestor de contraseñas de Pablo. No hace falta en
  ningún otro sitio.

### 2. Esquema

```bash
npx supabase login
npx supabase link --project-ref <ref>
npx supabase db push
```

En el proyecto «Cuaderno de Campo» (`fwvqapmzuvgiintbxglp`) está aplicada **solo la primera
migración** (`20261220000001_sincronizacion.sql`). **El proyecto gestionado NO tiene aplicadas**
estas dos, que solo existen y se han probado en la pila local:

- `20261221000001_sesion_viva.sql`: hace inmediata la revocación de una sesión. Sin ella, un
  teléfono perdido sigue leyendo hasta una hora después de «Cerrar la sesión en los demás
  aparatos».
- `20261221000002_redaccion_y_adjuntos.sql` (nueva): cierra `G-A-01` (`redactar_suceso` ya no deja
  borrar campos que la redacción no puede quitar) y `G-A-02` (`adjunto_mio` lee el campo JSON del
  apunte en vez de buscar el hash como texto, de modo que una editora ya no puede reclamar el
  archivo de un medio ajeno). Hasta que se aplique, esos dos agujeros siguen abiertos en el
  proyecto gestionado.

Aplicarlas es decisión de Pablo: `npx supabase db push --dry-run` (debe listar solo esas dos) y
después `npx supabase db push`. No cambian datos. No se han ejecutado desde este trabajo.

`db push` aplica las migraciones de `supabase/migrations/`. Crea las tablas, las reglas de
acceso, las funciones y el cubo privado `medios` (25 MiB por archivo; solo JPEG, PNG, WebP y WAV).

### 3. Acceso

```bash
npx supabase config push
```

Lleva al proyecto lo que dice `supabase/config.jsonc`. Antes de ejecutarlo, cambia en ese
fichero `site_url` y `additional_redirect_urls` por la dirección de la aplicación. Lo que fija:

| Ajuste | Valor | Para qué |
|---|---|---|
| `auth.enable_signup` | `false` | Alta restringida: nadie se registra solo |
| `auth.email.otp_expiry` | 600 s | El código de acceso caduca en diez minutos |
| `auth.email.otp_length` | 8 | Ocho cifras, contra la prueba masiva de códigos |
| `auth.email.template.*` | `supabase/plantillas/` | El correo lleva un código, no un enlace |
| `auth.minimum_password_length` | 12 | No se usan contraseñas; por si se activan |
| `realtime`, `edge_runtime` | apagados | No se usan |

**Dar de alta a una persona.** Panel → Authentication → Users → «Invite user», con su correo.
Entra pidiendo un código en la aplicación. No hay contraseña.

**Recuperar una cuenta.** No hay nada que recuperar mientras la persona tenga su correo: pide
otro código. Si pierde el correo, el titular cambia la dirección de la cuenta en el panel.

### 4. Correo

**El plan gratuito con el correo de serie no deja cambiar las plantillas.** Comprobado el
20-12-2026 al subir la configuración: `config push` falla entero con «Email template
modification is not available for free tier projects using the default email provider». Dos
consecuencias:

- Hasta que haya un servidor de correo propio (Authentication → SMTP Settings), la
  configuración se sube **sin el bloque `auth.email.template`**. El bloque se queda en
  `config.jsonc` porque la pila local lo necesita; para subir, se copia el fichero sin él a una
  carpeta aparte y se usa `npx supabase config push --workdir <carpeta>`.
- El correo de acceso es el de serie, en inglés y **con un enlace en vez de un código**. La
  aplicación acepta las dos cosas: el enlace, abierto en el mismo navegador, vuelve a la
  aplicación con la sesión. En un teléfono con la aplicación instalada el enlace se abre en
  Chrome, que comparte almacén con ella; **sin ensayar**.

El correo de serie limita además los envíos a unos pocos por hora (cifra sin comprobar) y es
solo para pruebas. Elegir proveedor es una decisión pendiente.

### 5. Construir la aplicación

`cliente/.env.production.local` (no se versiona), con la dirección del proyecto y la clave
publicable. Son los dos únicos datos del servidor que van en el cliente.

```bash
node herramientas/diagnostico_nube.mjs
```

Dice por nombre qué falta y dónde se pone. Detecta, entre otras cosas, una clave privilegiada
puesta por error donde va la publicable. La aplicación también se niega a usarla.

Ninguna clave privilegiada (`service_role`, `sb_secret_…`, la contraseña de la base) va en el
repositorio, en el navegador, en una variable `VITE_`, en una captura o en un chat.

### 6. Límites de consumo

Procedencia: `relevo-gemini/F-costes.md` (revisión de Gemini, que contrastó las tarifas con las
páginas oficiales de Supabase el 21-12-2026; GB = gigabytes, MB = megabytes, MiB = mebibytes,
1 MiB = 1.048.576 bytes). Las cifras de consumo son medidas en la pila local con fotos y audios
sintéticos ([medicion.json](medicion.json)), no con un teléfono real. Vuelve a mirar la página de
precios antes de decidir: cambian.

| Recurso | Límite del plan gratuito | Consumo medido por cuaderno de ejemplo |
|---|---|---|
| Archivos (Storage) | 1 GB | 65,2 MB |
| Base de datos | 500 MB | 0,23 MB |
| Transferencia de salida | 5 GB estándar + 5 GB en caché al mes, compartidos con base de datos, autenticación y API (no solo archivos) | 13,4 MB por aparato que abre solo miniaturas y 5 fotos (13,3 MB en archivos y 77 KB del registro) |

El cuaderno de ejemplo tiene 20 fotos de 2,5 MB, 5 audios de 30 s y 94 apuntes. **Se agota
primero el almacenamiento de archivos**: con esas cifras, a los 15 cuadernos así (1.000 / 65,2),
o unas 300 fotos y 75 audios en total, **si hay un solo usuario**.

**Bajada completa.** Los 13,4 MB son el caso medido: el ordenador bajó el registro, las 20
miniaturas y solo 5 fotos enteras, y ningún audio. Un aparato que baje además los 5 audios y las
20 fotos enteras consume unos **65,28 MB** (65.275.846 bytes), 4,9 veces más. Con la salida
gratuita de 5 GB, eso son unas 76 bajadas completas al mes (cálculo propio sobre esa cifra:
estimado, no medido en proyecto gestionado).

**El tope por cuaderno no protege el 1 GB del proyecto.** `cuaderno.tope_bytes` es de
500 MiB (524,3 MB) por cuaderno. Dos usuarios con un cuaderno cada uno que lleguen a su tope
suman 1.048,6 MB y superan el 1 GB del plan gratuito: las subidas de todos se bloquean antes de
que ningún cuaderno toque su tope. En el plan gratuito, el tope por cuaderno solo sirve si la
suma de topes cabe en 1 GB.

Otros límites del plan gratuito que el documento no recogía: 2 proyectos activos, 50.000
usuarios activos al mes, y **sin copias de seguridad automáticas diarias** (el plan de pago las
guarda 7 días). Por eso la copia de la sección 7 no es opcional.

Frenos del gasto involuntario, todos ya en el esquema o en la configuración:

- Plan gratuito sin tarjeta: al llegar al límite, el proyecto deja de aceptar, no cobra.
- Si algún día hay plan de pago: activar el «Spend cap» de la organización.
- Tope por cuaderno (`cuaderno.tope_bytes`, 500 MiB —524,3 MB— por defecto): al llegar, las subidas se
  rechazan y el cuaderno sigue funcionando en local.
- Tope por archivo (25 MiB), por cuenta (10 cuadernos), por lote (500 apuntes) y por cuaderno
  (250.000 apuntes y 100 aparatos).
- El tope de almacenamiento se comprueba antes de cada subida, sin contar el archivo que entra:
  un cuaderno puede pasarse del tope en un archivo (25 MiB como mucho) por subida simultánea.
- Un ciclo de sincronización sin nada que hacer son dos peticiones y cero datos.

El plan gratuito pausa el proyecto tras una semana sin uso. Los aparatos siguen funcionando en
local y vuelven a sincronizar cuando se reactiva a mano desde el panel.

### 7. Copia, exportación y borrado

- **Copia del servidor.** `supabase/herramientas/copia.ts` saca el registro y los archivos de
  un cuaderno a una carpeta, con recuentos y huellas, y lo restaura en un proyecto vacío.
  Ensayado en local (`supabase/pruebas/copia.test.ts`). **Respalda por propietario, no es un
  respaldo administrativo**: corre con la sesión de una cuenta normal (reglas de acceso
  incluidas, sin la clave privilegiada), así que solo ve los cuadernos de esa cuenta. Para
  respaldar los de varias personas hace falta `pg_dump` de la base más una copia del cubo con
  credenciales de administración (`relevo-gemini/F-costes.md`, `G-F-06`).
- **Exportación para la persona.** «Guardar copia» en la aplicación: su registro entero y sus
  archivos, en un ZIP que no depende del servidor. **Límite a largo plazo:** el empaquetador ZIP
  propio (`nucleo/registro-ts/zip.ts`) no implementa ZIP64, así que un ZIP no puede pasar de
  4 GB (4.294.967.295 bytes) ni de 65.535 entradas. A 65,3 MB por cuaderno de ejemplo caben unos
  65 cuadernos así (4.294.967.295 / 65.275.846, sin contar el registro); quien acumule mucho audio o muchos años debe partir en cuadernos por
  temporada o por año (`relevo-gemini/F-costes.md`, `G-F-05`).
- **Borrado.** «Eliminar de la nube» borra archivos y filas de un cuaderno. «Borrar mi cuenta»
  borra la cuenta cuando ya no tiene cuadernos propios ni aportaciones (apuntes u objetos) en
  cuadernos de otras personas; si las tiene, la base se niega. Las copias de seguridad que guarde Supabase
  siguen su propio plazo: ver [privacidad](../privacidad/datos.md).

## Vuelta atrás

La sincronización es aditiva: no cambia el formato del registro ni dónde vive el cuaderno en
el aparato. Para retirarla basta construir la aplicación sin las dos variables: la pantalla de
cuenta dice que esta edición no tiene nube y todo lo demás sigue igual. Los cuadernos
vinculados conservan su vínculo guardado y lo recuperan si la nube vuelve.

Una migración de base aplicada no se deshace sola. Si hubiera que retirar el esquema de un
proyecto, se borra el proyecto: no comparte nada con Terra Aperta.
