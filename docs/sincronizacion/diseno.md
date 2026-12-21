# Sincronización: diseño

Dos personas, cada una con su cuenta y su cuaderno, usándolo en el teléfono y en el ordenador
con el otro aparato apagado. Opcional: sin cuenta, el cuaderno es el de siempre.

## Lo que no cambia

- **Local primero.** Apuntar no depende de la red ni de tener cuenta. El almacén del teléfono
  (SQLite sobre OPFS, el sistema de ficheros privado del navegador) sigue siendo la verdad.
- **El registro es de solo añadir.** La sincronización no introduce ni una actualización ni un
  borrado en el registro local.
- **El formato.** Ni el esquema del registro ni el de las copias cambian. Un cuaderno instalado
  hoy abre igual con esta versión.

## Qué vive dónde

| Cosa | En el aparato | En el servidor |
|---|---|---|
| Registro de apuntes | Entero, con posiciones exactas | Entero, con las posiciones sensibles generalizadas |
| Fotos | El fichero original, con sus metadatos | Sin metadatos, más una miniatura de 640 px |
| Audios | El WAV grabado | El mismo WAV |
| Modelos, mapas, fichas, cachés | Sí | Nunca |
| Quién puede ver un cuaderno | — | Tablas `cuaderno`, `miembro`, `invitacion` |

## El registro ya era la cola

Cada aparato numera sus apuntes con un `seq` sin huecos. Lo que falta por subir es «lo que
tengo de cada aparato por encima de lo que el servidor dice tener», y se recalcula en cada
ciclo. No hay una cola aparte que pueda perderse o quedar a medias.

Un ciclo hace tres cosas, en este orden: baja lo que no tiene, sube el registro, sube los
archivos. Se puede cortar en cualquier punto; repetirlo termina lo que faltaba sin duplicar.

- **Idempotencia.** El servidor reconoce un apunte ya subido y lo cuenta como repetido.
- **Sin huecos.** Si llega un `seq` que no es el siguiente, el lote entero se rechaza.
- **Un aparato, una cuenta.** El primero que sube con un identificador de aparato se lo queda;
  otra cuenta con el mismo identificador se rechaza.

## Permisos, en el servidor

Tres papeles por cuaderno: propietario, editor y lector. Un cuaderno nace privado.

- **Lecturas**: por reglas de seguridad a nivel de fila (RLS, *row level security*). Cada
  consulta pregunta el papel de quien llama; el papel no viaja en la sesión.
- **Escrituras**: no hay ninguna regla que las permita ni permiso sobre las tablas. Todas pasan
  por funciones que comprueban el papel.
- **Archivos**: la ruta es el permiso (`<cuaderno>/<original|mini>/<hash>`). Las reglas del
  cubo aplican los mismos papeles que las filas.

| Acción | Propietario | Editor | Lector |
|---|---|---|---|
| Leer apuntes y archivos | Sí | Sí | Sí |
| Añadir apuntes | Sí | Sí | No |
| Subir el archivo de un medio | Solo quien lo adjuntó | Solo quien lo adjuntó | No |
| Invitar, cambiar papeles, retirar acceso | Sí | No | No |
| Borrar archivos, eliminar el cuaderno | Sí | No | No |

**Invitaciones.** Van ligadas a un correo, hay una sola viva por correo y cuaderno, caducan (siete días por defecto, treinta como
máximo) y se pueden anular. Solo las acepta la cuenta con ese correo confirmado. Una invitación
caducada, anulada, ajena o inexistente responde lo mismo, para no dar pistas.

**Revocar** surte efecto en la siguiente petición y anula lo que esa persona tuviera pendiente
de aceptar. **Lo que esa persona ya bajó a su aparato se
queda en su aparato**: el servidor no puede borrar un disco ajeno. Tampoco recibe lo que se
apunte después. La pantalla lo dice al retirar el acceso.

**Eliminar** un cuaderno exige borrar antes sus archivos, para no dejar objetos sin dueño
ocupando. Su identificador queda vetado: ni se recrea ni admite apuntes de un aparato que no
se enteró. En el aparato no se borra nada.

## Lo que no sale del aparato

Se aplica justo antes de subir y nunca al dato local (`cliente/src/sinc/redaccion.ts`).

| Dato | Qué sube |
|---|---|
| Posición de una observación pública | Exacta |
| Posición «difusa 1 km» o «10 km» | El centro de la celda de esa malla |
| Posición «retenida» | El centro de una celda de un grado (unos 100 km) |
| Altitud de una observación no pública | Nada |
| Metadatos de una foto (EXIF, XMP, IPTC) | Solo la orientación, reescrita aparte. Nada más, ni en el apunte ni en el fichero |
| Lo que cuelga tras el final de un JPEG (segunda imagen, vídeo de una «foto con movimiento») | Nada |
| Recorrido GPS de una salida | Nada, salvo que se active en el alcance |
| Formato de imagen que no se sabe limpiar (HEIC) | No sube; se avisa |

Con el alcance «sin posiciones», toda posición se trata como retenida. «Retenida» no puede
quedar vacía porque la latitud y la longitud son campos obligatorios del registro.

Un apunte al que se le quita algo sube con **su propio hash**, coherente consigo mismo, y lleva
al lado el hash del original. Así otro aparato lo verifica sin saber que está redactado.

**Marcar una observación como sensible después de haberla sincronizado** sustituye en el
servidor lo que ya había subido. Lo hace la cuenta que subió el apunte, en su siguiente ciclo,
sea cual sea el aparato o la persona que la marcó. En cada ciclo se pregunta al servidor qué
queda sin redactar, así que un corte no lo deja a medias. Los aparatos que ya lo bajaron
conservan la posición exacta. El servidor solo acepta que una redacción quite detalle de la
posición: no sirve para reescribir un apunte.

## Dos aparatos cambian lo mismo

Las dos versiones quedan en el registro de los dos aparatos; se enseña la de reloj más alto.
El aparato que tenía un cambio sin subir cuando llegó el otro lo detecta y deja un aviso en el
servidor, visible para todos los miembros, con las dos versiones. Nadie elige por la persona.

Lo retractado no vuelve: una edición posterior de otro aparato no deshace una retractación.

## Varios cuadernos en un aparato

El cuaderno de siempre sigue en su sitio, sin renombrar nada. Un cuaderno que se abre desde la
nube además del propio va a un perfil aparte, con su base, sus ficheros y su identidad. Dos
cuadernos nunca comparten almacén. Cambiar de cuaderno recarga la aplicación.

## Cuentas

- Entrar con una cuenta no sube nada. Sube activar la sincronización de un cuaderno, después
  de ver qué va a salir y marcar que se ha visto.
- El vínculo guarda con qué cuenta se hizo. Si en ese aparato entra otra cuenta, ese cuaderno
  no se sincroniza con ella ni se le ofrece.
- Aceptar una invitación no baja nada: baja abrir el cuaderno en ese aparato.

## Límites conocidos

- ~~Un aparato que bajó el cuaderno de la nube no puede restaurar después una copia del
  teléfono de origen.~~ **Resuelto** (ver «Restaurar después de vincular», abajo).
- Un apunte que un aparato no entiende (de una versión más nueva) detiene el registro del
  aparato que lo escribió en ese aparato, y se avisa. El resto sigue.
- El conflicto lo detecta un solo lado; el otro lo ve por el aviso del servidor.
- No hay cifrado de extremo a extremo: el titular del proyecto puede leer la base.
- Un cuaderno restaurado de una copia del servidor queda con todos sus aparatos a nombre de
  quien restaura.
- Dos cuentas no pueden abrir el mismo cuaderno compartido en el mismo navegador: la segunda
  recibe un aviso y tiene que usar otro navegador u otro perfil.
- Quien conozca el identificador de un cuaderno que aún no está en la nube puede crearlo a su
  nombre e impedir que su dueña lo active. **Aceptado**: el identificador es aleatorio
  (122 bits) y solo sale del aparato dentro de una copia, y quien tiene la copia ya tiene todo
  el cuaderno. La aplicación lo dice al activar y no sube nada.
- La cuota se comprueba antes de conocer el tamaño del archivo: el exceso máximo es un archivo
  (25 MiB sobre 500 MB). **Aceptado**.
- Revocar una sesión («Cerrar la sesión en los demás aparatos») corta el acceso a la base y a
  los archivos en la siguiente petición (migración `sesion_viva`). Lo que ese aparato ya había
  bajado sigue en él: la revocación no borra a distancia.
- La sincronización corre con la aplicación abierta; no hay sincronización en segundo plano.
- Una foto en HEIC no sube.

## Restaurar después de vincular

Un aparato que bajó el cuaderno de la nube guarda los apuntes sensibles **redactados**: el mismo
identificador y el mismo `seq` que el original del teléfono, con otra carga. Al restaurar
después una copia de ese teléfono llega el original con el mismo identificador. Antes, el
almacén lo tomaba por corrupción y paraba la restauración entera.

- **El registro no cambia.** `suceso` sigue siendo de solo añadir, con sus dos disparadores. El
  original se guarda al lado, en `cdc_original`, y las lecturas del almacén (`todos`, `desde`,
  el escritor y la comprobación de repetidos) lo toman de la vista `suceso_vigente`. La
  proyección se repliega entera.
- **Parentesco exacto.** Un apunte que llega sustituye a uno guardado solo si redactar el que
  llega reproduce byte a byte la carga guardada, con alguna de las 16 combinaciones de política
  (4), alcance de posiciones (2) y recorridos (2), y con todos los demás campos idénticos
  (`esRedaccionDe` en `cliente/src/sinc/redaccion.ts`). Al revés, si lo guardado es el original
  y llega su redacción, se queda el original y cuenta como repetido. Cualquier otra diferencia
  sigue siendo conflicto, y la ingesta se para sin escribir nada.
- **Reversible.** `Almacen.deshacerSustituciones()` marca la superposición como retirada sin
  borrarla; una restauración posterior la reactiva.
- **Sin duplicados.** No entra ninguna fila nueva en `suceso` por una sustitución. Lo que el
  teléfono apuntó y nunca subió entra como nuevo, con su `seq`, y el aparato que restauró lo
  sube redactado en su siguiente ciclo.
- **Compatible.** Sin conciliador, el almacén se comporta como el gemelo de Python, que nunca
  recibe apuntes redactados; la superposición solo existe en el cliente. Las copias antiguas se
  restauran igual que antes.
- **Copias dañadas** (`cliente/src/rescate.ts`). Si la copia entera no entra, se intenta aparato
  por aparato: de cada uno entra lo que va hasta el primer apunte que no cuadra con su huella o
  hasta el primer hueco. Lo descartado se enseña con el aparato y el número de apunte.

Pruebas: `cliente/src/sinc/restaurar.test.ts` (sin servidor) y
`supabase/pruebas/recuperacion.test.ts` (pila local: teléfono perdido, teléfono nuevo, copia,
subida de lo pendiente, tercer aparato; copia más antigua que la nube).

## Revisión independiente del 21-12-2026 (Fable): qué cambió y qué queda

- **Procedencia en los dos órdenes.** Si se restauró una copia antes de vincular y la nube declara
  otra huella para el original, lo guardado se **desplaza**: la versión acreditada pasa a vigente
  por encima (clase `acreditada` en `cdc_original`) y lo guardado va a `cdc_apartado`. Deshacer
  una restauración posterior vuelve a lo acreditado, nunca a lo falso. Con la huella declarada,
  un original se acepta aunque el código de redacción de hoy ya no reproduzca la redacción
  guardada.
- **Lo apartado viaja en la copia** (`apartados.jsonl`, opcional; un lector anterior lo ignora).
- **Redacción tardía.** Se piden al servidor los apuntes propios con posición de los sujetos con
  política no pública, también los ya redactados, para que endurecer la política llegue a la
  nube (`para_redactar`, por clave). El servidor solo admite generalizar a una malla igual o más
  gruesa. La celda se calcula en decimal exacto en los dos lados. Un rechazo no corta el ciclo:
  se dice y se reintenta.
- **Reloj.** El escritor recibe el reloj más alto que conoce, al abrir y con cada bajada: lo que
  se escribe después va detrás, también de un aparato con la hora adelantada. Un apunte con más
  de un día de adelanto se avisa.
- **Tipos.** El servidor solo guarda tipos de suceso dados de alta (`tipo_suceso`).

### Límites que quedan

- **El sobre del apunte no está en su huella.** `carga_sha256` cubre la carga; el sujeto, la
  fecha de registro y el tipo no. Una copia manipulada puede cambiarlos sin que se note. La
  comprobación de la cadena (`anterior_sha256`) no lo resolvería, y rechazaría copias legítimas
  sacadas de un aparato que bajó apuntes redactados. Resolverlo es un formato nuevo del registro y
  de las copias: decisión pendiente.
- **Direcciones firmadas.** El cliente no las usa, pero quien tenga acceso puede pedir una con la
  duración que quiera, y sigue valiendo tras la revocación. Equivale a haber descargado el
  fichero: no se puede retirar lo que ya se dio.
- **`redactado` y `original_sha256` los declara quien sube.** Una editora podría declarar una
  huella falsa para sus propios apuntes; lo único que consigue es que sus originales verdaderos se
  aparten en otros aparatos.

## Segunda revisión independiente del 21-12-2026 (Fable): qué cambió

El segundo dictamen encontró que tres correcciones de la primera vuelta habían roto el caso
vecino, y que una no llegaba al camino real. Migración `20261222000001_segunda_revision_fable.sql`;
pruebas en `supabase/pruebas/segunda-revision-fable.test.ts` (servidor),
`supabase/pruebas/segunda-revision-motor.test.ts` (motor contra la pila) y
`cliente/src/sinc/restaurar.test.ts` («Fable 2»).

- **Reloj (N1, N10).** El servidor no admite un apunte fechado más de un día por delante de su
  hora. El reloj de cada aparato no adopta una marca ajena más allá de ese margen, y cuando el
  contador de un milisegundo se agota pasa al milisegundo siguiente en vez de fallar: ningún
  apunte puede dejar un cuaderno sin poder escribirse. El gemelo de Python hace lo mismo. Un
  aparato con la hora adelantada más de un día no sube sus apuntes hasta que la hora real la
  alcance; se le dice, y lo de los demás aparatos sigue.
- **Mis cuadernos (N2).** Las reglas de lectura parten de la pertenencia (cuadernos propios y
  filas de `miembro`), no de todos los cuadernos del servidor. Medido en la pila local: leer tres
  apuntes propios con 5.000 cuadernos ajenos, 3 ms (antes 479 ms).
- **Redactar (N3, N8).** La malla en que está un apunte se deduce de su posición (¿de qué malla
  es centro de celda?), no de su incertidumbre: una observación con 1.500 m de precisión de
  origen se redacta a 1 km. Lo ya redactado solo pasa a una malla igual o más gruesa, también
  sin campo de incertidumbre. Manda la política más estricta entre la que trae el apunte y la
  fijada después. Una redacción que no cambia nada se rechaza.
- **Contrastar con la nube (N4).** En cada ciclo el aparato pide lo que la nube declara de los
  apuntes redactados (`declaraciones_redaccion`: identificador, huella del original y huella de
  lo que hay arriba) y trae los que guarda en una versión que no es ninguna de las dos. Un
  «original» compatible pero no acreditado se desplaza y queda apartado; uno incompatible no se
  toca y se avisa. De paso, un aparato que bajó una redacción recibe la más gruesa si se
  endureció después.
- **Rescate (N5).** Si el lote de una copia falla, se parte por mitades: el tramo sano entra de
  una vez y solo se llega al apunte suelto donde está el problema.
- **Lo que entra (N6, parte de I5).** El servidor comprueba, además del tipo, que el sujeto sea
  el de ese tipo, que la carga sea un objeto y que un identificador UUID versión 7 lleve el
  mismo milisegundo que `registrado_en`.
- **Celdas (N7).** `generalizar` parte de la escritura decimal del número (`String(valor)`), que
  es la que viaja en el JSON.

### Límites que quedan tras la segunda revisión

- **Enmendar algo que no existe** sigue entrando en el servidor (depende del estado, que el
  servidor no pliega). El aparato que lo baja informa de que ese aparato está atascado; no
  afecta a los demás.
- **Un apunte con reloj imposible que llegue por una copia** (el servidor ya no lo admite) se
  conserva, pero corregirlo desde otro aparato falla a la vista: la corrección quedaría antes
  que el alta. Lo demás se sigue pudiendo escribir y sincronizar.
- **Un aparato con la hora más de un día adelantada** no sincroniza hasta que la hora real
  alcance sus marcas. No hay reparación desde la aplicación.
- **El coste local de la redacción tardía** con alcance «ninguna» (N11) se ha reducido (lo que ya
  está a un grado se salta sin consultar), pero no está medido en un teléfono.
- **Una copia `.zip` es entrada de confianza** en lo que la huella no cubre (sujeto, tipo, fecha
  de registro): decisión 13 del acta. Lo que la nube conoce sí se contrasta (N4).

