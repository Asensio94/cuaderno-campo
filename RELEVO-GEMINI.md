# Relevo para Gemini · Cuaderno de campo

20 de diciembre de 2026. Escrito por Claude (arquitectura e integración). Léelo entero antes de
tocar nada: es autónomo, no necesitas la conversación de la que sale.

## 0. Qué es esto y qué se te pide

Cuaderno de campo es una aplicación web instalable (React, SQLite en el navegador, registro de
sucesos de solo añadir) para apuntar observaciones naturalistas sin cobertura. La rama candidata
`feat/sync-supabase` (cabeza de partida `26f750d`) le añade sincronización opcional con Supabase,
cuadernos privados que se comparten con permisos, una edición comercial y la mudanza de dirección.

Objetivo de Pablo: poder confiarle décadas de observaciones, trabajar sin cobertura, recuperar
todo desde otro aparato y controlar qué comparte y con quién.

Trabajamos **a la vez**: Claude cambia el código de producción; tú **auditas, pruebas y
documentas**. Tu trabajo son pruebas nuevas, informes nuevos y hallazgos reproducibles. **No
corriges código de producción**: lo que encuentres lo describes y Claude lo corrige.

Lecturas mínimas, en este orden, y solo lo que pida cada tarea:

- `README.md`
- `docs/sincronizacion/diseno.md` y `docs/sincronizacion/despliegue.md`
- `docs/privacidad/datos.md`, `docs/licencias.md`, `docs/mudanza.md`
- `C:\Users\Pablo\Documents\naturaleza\acta-cuaderno-2026-12-20\ACTA.md` (solo lectura)
- `C:\Users\Pablo\Documents\naturaleza\cuaderno-diseno\ESPECIFICACION.md` (solo lectura)

## 1. Tu laboratorio: una copia desechable

No trabajes en `_wt\cuaderno-sync`. Haz tu propia copia:

```powershell
git clone C:\Users\Pablo\Documents\naturaleza\_wt\cuaderno-sync C:\Users\Pablo\Documents\naturaleza\_wt\cuaderno-gemini
cd C:\Users\Pablo\Documents\naturaleza\_wt\cuaderno-gemini
git checkout -b gemini/relevo 26f750d
npm ci
```

`npm ci` instala dentro de la copia; no instales nada global (ni `npm -g`, ni `pip` fuera de un
entorno dentro de la copia, ni navegadores de Playwright fuera de ella).

Recursos que **no se comparten** con Claude. Usa siempre los tuyos:

| Recurso | De Claude (prohibido) | Tuyo |
|---|---|---|
| Carpeta | `_wt\cuaderno-sync` | `_wt\cuaderno-gemini` |
| Supabase local: `project_id` | `cuaderno-campo` | `cuaderno-gemini` |
| Supabase local: puertos | 55320 a 55329 | 56320 a 56329 |
| Servidores web locales | 5173 a 5179, 4173 | 5273 a 5279 |
| Perfil de navegador | el panel de Claude | uno temporal en `_wt\cuaderno-gemini\.laboratorio\perfil-*` |
| Temporales | — | `_wt\cuaderno-gemini\.laboratorio\` |

Para levantar tu pila, cambia **en tu copia** `supabase/config.jsonc`: `project_id` a
`cuaderno-gemini` y cada puerto `553xx` por `563xx`. Mira en `supabase/pruebas/apoyo.ts` cómo se
resuelve la dirección de la pila y apúntala a la tuya. Estos cambios son de laboratorio: **no
los entregues** (no los confirmes en tu rama, o déjalos en un commit aparte titulado
`lab: do not integrate`).

Órdenes: `npx supabase start`, `npx supabase db reset`, `npx supabase stop` **siempre desde tu
copia**. Nunca `supabase stop --all`, ni `docker stop`/`docker rm`/`docker system prune` sobre
contenedores cuyo nombre no termine en `cuaderno-gemini`. No reinicies Docker.

Navegador: usa un Chrome o Chromium ya instalado con `--user-data-dir` apuntando a tu carpeta
temporal. Nunca el perfil por defecto de Pablo. Si te hace falta automatización, una dependencia
de desarrollo local en tu copia (por ejemplo `playwright-core` con el canal del Chrome
instalado, sin descargar navegadores) es aceptable; anótala en el registro.

## 2. Límites de escritura

**Puedes crear** (archivos nuevos, en tu copia):

- `relevo-gemini/**` — informes, datos sintéticos, guiones de laboratorio, capturas.
- `supabase/pruebas/gemini-*.test.ts` — pruebas contra tu pila local.
- `cliente/src/**/gemini-*.test.ts` — pruebas unitarias nuevas.
- `pruebas/gemini_*.py` — si necesitas alguna en Python.
- `docs/manual-recuperacion.md` y `docs/requisitos.md` (tarea G; nuevos).

**El único archivo que escribes fuera de tu copia** es el registro:
`C:\Users\Pablo\Documents\naturaleza\_wt\cuaderno-sync\RELEVO-GEMINI-LOG.md`. Solo añadir al
final; nunca reescribir ni borrar líneas.

**Prohibido modificar** (ni en tu copia, salvo el ajuste de laboratorio del punto 1):

- `nucleo/**`, `cliente/src/**` que no sea un `gemini-*.test.ts` nuevo, `supabase/migrations/**`,
  `supabase/config.jsonc`, `supabase/plantillas/**`, `supabase/herramientas/**`,
  `supabase/pruebas/apoyo.ts` y las pruebas existentes, `herramientas/**`, `trabajadores/**`,
  `datos/**`, `package.json`, `package-lock.json`, `cliente/vite.config.ts`, `.gitignore`,
  `README.md` y los documentos existentes de `docs/`.
- Si un documento existente tiene un error, no lo edites: escribe la corrección propuesta en
  `relevo-gemini/G-contradicciones.md` con archivo, línea, texto actual y texto propuesto.

**Prohibido tocar, leer o abrir** fuera de las dos copias:

- `Documents\naturaleza\cuaderno-campo` (el repositorio principal), `_wt\cuaderno-birdnet3`
  salvo lectura de un `.modelo` ya empaquetado si existe, `terra-aperta*` y cualquier otro
  repositorio de `Documents\naturaleza`.
- El Cuaderno instalado de Pablo, su dirección publicada con un perfil real, sus perfiles de
  Chrome, Edge o Firefox, su teléfono y la aplicación Android.
- Fotografías, audios u observaciones personales. Todo dato de prueba se fabrica: imágenes
  pintadas o construidas byte a byte, nombres inventados, cuentas `@prueba.invalid`.
- Archivos `.env*` de `_wt\cuaderno-sync` y cualquier clave. Solo la clave publicable de **tu**
  pila local, que imprime `npx supabase status`.

## 3. Restricciones absolutas (de Pablo)

- No modificar Supabase remoto ni contactar con él: nada contra `*.supabase.co`. No enviar
  correos reales: solo el buzón local de tu pila.
- No publicar, no fusionar, no hacer `git push`, no abrir propuestas, no activar facturación.
- No descargar modelos (BirdNET, PlantCLEF, mapas) ni conjuntos de datos. Solo recursos que ya
  estén en disco. Si un modelo no está, la prueba queda **pendiente** y lo dices.
- No cambiar de cuenta de GitHub (`gh auth switch` prohibido). No uses `gh` para nada.
- No tocar Terra Aperta. El Cuaderno no debe depender de ella: si encuentras una dependencia de
  ejecución, es un hallazgo.
- **No rebajar aserciones para que una prueba salga verde.** Una prueba que falla por un defecto
  real se entrega fallando, marcada con el hallazgo. Usa `test.todo` o `{ todo: '…' }` de
  `node:test` con el identificador del hallazgo; nunca `skip` silencioso ni una aserción aflojada.
- Solo pruebas defensivas: cuentas ficticias, tu pila local. Nada de fuerza bruta contra
  servicios ajenos.
- Sin diagnósticos de comestibilidad de setas en ningún texto.

## 4. Tareas

Hazlas en este orden de prioridad: A, B, C, G, E, D, F. Cada una produce un informe en
`relevo-gemini/` y, cuando aplique, pruebas. En cada informe separa cuatro categorías con estas
palabras exactas: **Ejecutado** (lo corriste y viste el resultado), **Simulado** (un doble, no
el componente real), **Comprobado por lectura** (leíste el código, no lo ejecutaste),
**Pendiente** (no hecho, y por qué).

### A. Aislamiento y permisos (auditoría independiente)

Entre perfiles locales, lectura, edición, invitaciones y revocaciones. No repitas las 36
pruebas existentes (`supabase/pruebas/*.test.ts`): léelas y busca lo que **no** cubren. Pistas:
funciones `SECURITY DEFINER` y su `search_path`; permisos de ejecución de cada función para
`anon` y `authenticated`; políticas del cubo `medios` con rutas raras (mayúsculas, `..`,
barras dobles, prefijos de otro cuaderno); carreras entre revocar y subir; una invitación
aceptada por otra cuenta con el mismo correo en otra capitalización; una editora que se sube el
papel; una lectora que llama a cada función de escritura; listados de `storage.objects`;
filtración por mensajes de error o por tiempos; perfiles locales (`cliente/src/perfil.ts`): que
el almacén de un cuaderno de la nube no pueda mezclarse con el principal ni con el de otra cuenta.

Entrega: `relevo-gemini/A-aislamiento.md` + `supabase/pruebas/gemini-aislamiento.test.ts`.
Aceptación: cada función y cada política de la migración aparece en una tabla con «quién puede»
y la prueba que lo demuestra (existente o tuya); cada hallazgo trae reproducción mínima.

### B. Compartir un cuaderno completo, en navegador

Dos cuentas ficticias, dos perfiles de navegador temporales. Invitar, aceptar, consultar,
modificar como editora, intentar modificar como lectora, bajar el papel, retirar, y comprobar
**qué pasa con la copia local** de quien pierde el acceso (qué ve, qué puede seguir haciendo,
qué mensaje recibe, si sus apuntes pendientes se pierden o se conservan). Usa los botones de la
pantalla «Cuenta y sincronización», no llamadas directas.

Entrega: `relevo-gemini/B-compartir.md` con pasos numerados, resultado observado y capturas.
Aceptación: los ocho pasos anteriores, cada uno con resultado y captura o volcado del DOM.

### C. Fotografías

Orientación (las ocho orientaciones EXIF), metadatos (GPS, fecha, autor, miniatura incrustada,
XMP, datos tras el fin de imagen), imágenes dañadas o truncadas, miniaturas, muchas fotos en
una observación, almacenamiento agotado, interrupción durante la escritura y recuperación.
Módulos: `cliente/src/sinc/metadatos.ts`, `cliente/src/sinc/archivos.ts`, `cliente/src/medios.ts`,
`cliente/src/imagen/`, `cliente/src/exif.ts`. Los ficheros se fabrican en la prueba.

Entrega: `relevo-gemini/C-fotografias.md` + `cliente/src/sinc/gemini-fotos.test.ts` (y de
navegador si lo necesitas, bajo `relevo-gemini/`).
Aceptación: una fila por caso con resultado; para metadatos, comprobación byte a byte de que
no sobrevive ninguna etiqueta fuera de la lista permitida.

### D. BirdNET+ y modelos locales

Funcionamiento sin red, actualización, compatibilidad de cachés entre versiones, descarga
interrumpida y separación de licencias entre la edición personal y la comercial
(`VITE_EDICION=comercial`, `cliente/src/edicion.ts`, `cliente/src/modelos/paquete.ts`,
`cliente/src/birdnet/`). **Solo recursos ya en disco.** Sin pesos reales, prueba la mecánica con
paquetes sintéticos mínimos y dilo así.

Entrega: `relevo-gemini/D-modelos.md` (+ pruebas `gemini-*.test.ts` si aplican).
Aceptación: tabla caso / categoría / resultado; lista exacta de lo que quedó pendiente por
falta de pesos.

### E. Accesibilidad y experiencia de campo

Móvil (390 px) y escritorio (1.280 px o más), tamaño de los controles táctiles (mínimo
48 × 48 px según la especificación), ampliación al 200 %, uso con una mano, contraste, foco y
teclado, lectores de pantalla (nombres accesibles), claridad de los mensajes de guardado, de
error y de recuperación. Compara con `cuaderno-diseno/ESPECIFICACION.md` y sus bocetos.

Entrega: `relevo-gemini/E-accesibilidad.md`.
Aceptación: una tabla por pantalla con medidas reales (no estimadas) y la lista de
incumplimientos ordenada por gravedad, cada uno con selector o captura.

### F. Costes y capacidad

Tarifas **oficiales y de hoy** de Supabase (y de las alternativas que propongas), con enlace y
fecha de consulta. Parte de `docs/sincronizacion/medicion.json` (consumo medido). Separa con
esas tres palabras lo **medido**, lo **estimado** y lo **supuesto**. Escenarios a uno, cinco y
diez años para: una persona, una pareja, cien y mil usuarios. Propón alternativas de
conservación que no dependan del proveedor (exportación periódica, formato abierto, copia en
almacenamiento propio).

Entrega: `relevo-gemini/F-costes.md`.
Aceptación: toda cifra lleva procedencia y los totales cuadran con sus sumandos; se dice qué
límite se agota primero en cada escenario.

### G. Documentación

1. Contradicciones entre `ACTA.md`, `PROPUESTA.md` y los documentos de `docs/`:
   `relevo-gemini/G-contradicciones.md`. (Ejemplo ya conocido: `PROPUESTA.md` dice que no se ha
   probado en navegador ni en un proyecto gestionado y el acta dice que sí.)
2. Matriz de requisitos: `docs/requisitos.md`. Una fila por requisito del objetivo de Pablo y
   del encargo original, con estado y la prueba o documento que lo sostiene.
3. Manual de recuperación ante pérdida del teléfono: `docs/manual-recuperacion.md`, en español
   llano, para alguien que no programa. Descríbelo según el comportamiento **de la cabeza que
   tengas**; Claude lo ajustará a los cambios de restauración que está haciendo.

## 5. Registro obligatorio

En `C:\Users\Pablo\Documents\naturaleza\_wt\cuaderno-sync\RELEVO-GEMINI-LOG.md`, una entrada al
empezar y otra al terminar cada tarea, y una por hallazgo en cuanto lo confirmes (no esperes al
final: Claude lo lee mientras trabaja):

```
## 2026-12-20 23:10 · A · HALLAZGO G-A-01 · gravedad alta
Qué: …
Reproducción: orden o prueba exacta
Archivo y línea: …
Categoría: Ejecutado | Simulado | Comprobado por lectura
```

Tipos de entrada: `INICIO`, `FIN`, `HALLAZGO`, `BLOQUEO`, `PREGUNTA`. Si algo te bloquea o
dudas de un límite, escribe `BLOQUEO` o `PREGUNTA` y sigue con otra tarea; no te saltes el límite.

## 6. Entrega

- Confirma en tu rama `gemini/relevo`, con mensajes en inglés, un commit por tarea. Sin push.
- Claude integrará trayendo esa rama desde tu carpeta. Por eso solo deben contener archivos
  nuevos de la lista del punto 2.
- Antes de dar una tarea por terminada: `npm run tipos`, `npm run prueba` y, si tocaste pruebas
  de pila, `npm run prueba:sinc` en tu copia. Anota en el registro los recuentos exactos.
- Al acabar todo: entrada `FIN GENERAL` con la lista de entregables, los hallazgos abiertos por
  gravedad y lo pendiente. Después `npx supabase stop` en tu copia.

Idioma: informes y manual en español; código, identificadores y commits en inglés. Sin siglas
sin explicar.
