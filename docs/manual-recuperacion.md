# Manual de recuperación si pierdes o se rompe el teléfono

Esta guía explica paso a paso cómo recuperar tu cuaderno en un teléfono nuevo o en un ordenador, escrita sin tecnicismos y tal como funciona la aplicación en la rama `feat/sync-supabase` (revisada el 21-12-2026 tras los commits posteriores a `26f750d`). Todo lo descrito se ha comprobado con pruebas automáticas y en un navegador de escritorio con datos ficticios; **no se ha probado en un teléfono real ni con el proyecto gestionado en producción**.

Antes de empezar, conviene aclarar dos siglas que verás aquí:

- **ZIP**: un archivo comprimido que guarda dentro varios ficheros juntos (en nuestro caso, todo tu cuaderno: los apuntes, las fotos y los audios).
- **EXIF** (*Exchangeable Image File Format*): los datos ocultos que una cámara o un teléfono incrusta dentro de cada foto (modelo del aparato, fecha de disparo y coordenadas **GPS**, es decir, del sistema de posicionamiento por satélite).

---

## Antes de empezar en el aparato nuevo

1. Abre la aplicación del Cuaderno de campo en el navegador del teléfono nuevo (y, si quieres instalarla en la pantalla de inicio para que el sistema no borre sus datos si falta espacio, instálala desde el aviso o el menú del navegador).
2. **No crees un cuaderno nuevo** si vas a restaurar una copia **ZIP** ni antes de traer el de la nube, salvo que quieras tener un cuaderno aparte. Si acabas de abrir la aplicación por primera vez, verás la pantalla de bienvenida con el petirrojo, el botón **Restaurar una copia** y (si esta edición tiene nube) el enlace **Traerlo de la nube**.

Elige a continuación el escenario que corresponda con lo que tenías antes de perder el teléfono.

---

## Escenario 1: Tenías la sincronización activada (recuperar desde la nube)

Sigue estos pasos si habías entrado con tu cuenta y activado la sincronización de ese cuaderno:

1. En la pantalla inicial de bienvenida, debajo de «¿Lo tienes en tu cuenta?», pulsa **Traerlo de la nube** (si ya tenías otro cuaderno abierto en este aparato, pulsa en **Cuenta y sincronización** en el inicio).
2. En el bloque **Entrar**, escribe tu dirección de correo electrónico en **Tu correo** y pulsa **Pedir código de acceso**.
3. Mira tu correo (el mensaje caduca a los **10 minutos**):
   - Si el correo trae un **código de 8 cifras**, escríbelo en la casilla **Código** y pulsa **Entrar**.
   - Si el correo trae un **enlace** (esto ocurre cuando el servidor usa el correo básico sin plantilla propia), ábrelo **en ese mismo navegador** y vuelve a la pestaña de la aplicación.
4. Una vez dentro, baja hasta el bloque **Cuadernos en tu cuenta**. Si el aparato está vacío y no tiene tu nombre puesto, escribe tu nombre en **Tu nombre en este aparato** (es el nombre con el que se firmarán los apuntes que hagas desde este teléfono nuevo).
5. En la tarjeta de tu cuaderno, pulsa **Abrir en este aparato**.
6. La aplicación se recargará y empezará a descargar tus apuntes, tus audios y las **miniaturas** de tus fotos. Para ver o guardar en el teléfono una foto a tamaño completo, abre la observación y pulsa **Traer la foto entera**.

> **Qué NO vuelve igual desde la nube (muy importante):**
>
> - **Las fotos llegan sin metadatos EXIF.** Antes de subir cada fotografía a la nube, la aplicación borra esos datos ocultos (como el modelo de teléfono o la posición guardada por la cámara) para proteger tu privacidad, y el servidor tampoco los guarda.
> - **Las observaciones marcadas como sensibles llegan con la posición generalizada** (situadas en el centro de una cuadrícula aproximada y sin altitud), nunca con el punto exacto. Si además activaste la opción de sincronizar «sin posiciones», todas las observaciones bajarán con posición aproximada.
> - **Mapas, modelos y fichas:** no suben a la nube; tendrás que volver a cargarlos en el aparato nuevo desde **Mapas** y **Modelos y fichas**.

---

## Escenario 2: Tenías una copia local en archivo ZIP (sin nube, o guardada aparte)

Cuando pulsas **Guardar copia** en la sección **Copia de seguridad** del inicio, la aplicación crea un archivo comprimido con nombre `cuaderno-<nombre>-<fecha>.zip` que contiene el registro completo y todos los archivos originales.

Para recuperarlo en el teléfono nuevo:

1. Abre la aplicación **sin haber creado antes ningún cuaderno** (en la pantalla de bienvenida).
2. En «¿Ya tenías un cuaderno?», pulsa **Restaurar una copia**.
3. Elige tu archivo `.zip` (por ejemplo desde Google Drive, la carpeta Descargas o un cable desde el ordenador).
4. La aplicación comprobará cada apunte y la huella digital de cada foto y cada audio, adoptará ese cuaderno en el teléfono nuevo (con un nombre de aparato propio para no mezclarse con el antiguo) y lo abrirá listo para usar.

> **Si la copia está dañada** (un fichero cortado, un apunte alterado): ya no bloquea toda la restauración. De cada aparato que aparece en la copia entra lo sano hasta el primer apunte dañado o el primer hueco, y la pantalla te dice qué aparato y qué apunte se quedó fuera. Si no hay nada que salvar, la aplicación da el error de siempre y no guarda nada.

> **Qué recupera este método:**
>
> **Todo íntegro.** Recuperas tus observaciones, notas, salidas, audios originales, **fotos originales con sus metadatos EXIF intactos** y las **posiciones GPS exactas**, incluidas las de tus observaciones sensibles. Lo único que no viaja en el ZIP son los mapas sin conexión, los modelos de identificación y las fichas de especies, que se vuelven a meter aparte.

*Nota si ya habías abierto otro cuaderno en el teléfono nuevo:* si entras en un cuaderno distinto y pulsas **Restaurar…** abajo del todo, la aplicación **no mezcla cuadernos distintos** (los apuntes entran en el almacén pero la pantalla no los enseña). Si te pasa esto con un cuaderno vacío de prueba, borra los datos del sitio en los ajustes del navegador para volver a la pantalla de bienvenida limpia y restaura allí.

---

## Escenario 3: Tienes AMBAS cosas (una copia ZIP y sincronización en la nube), en cualquier orden

Es el caso habitual si guardaste un ZIP hace unas semanas pero después seguiste apuntando cosas en el teléfono (o desde el ordenador) y tenías la sincronización encendida.

**El orden ya no importa.** Puedes restaurar la copia ZIP antes de vincular la nube o después de traer el cuaderno de la nube; el resultado es el mismo.

- **Primero la copia, luego la nube:** pulsa **Restaurar una copia** en la bienvenida; después, en **Cuenta y sincronización**, entra con tu correo (código de 8 cifras o enlace) y activa la sincronización de ese cuaderno. Bajan solo los apuntes posteriores.
- **Primero la nube, luego la copia:** pulsa **Traerlo de la nube** y, ya con el cuaderno abierto, **Restaurar…** con tu `.zip`.

Qué ocurre en el segundo caso: los apuntes de tus observaciones sensibles que bajaron de la nube llegaron con la posición generalizada y sin EXIF, y en el `.zip` están con la posición exacta. Al bajar, la nube dice además cuál es la huella del original de cada apunte redactado. La aplicación solo acepta como original el apunte de la copia que tiene **esa** huella, y lo coloca **encima** de lo redactado, sin borrar nada del registro y sin duplicar. Recuperas así las posiciones exactas y los EXIF de las fotos. Lo que el teléfono apuntó y nunca llegó a subir entra como nuevo y se sube en el siguiente ciclo.

Si algo no cuadra, no se pierde ni se impone:

- **Un «original» que la nube no reconoce** (otra huella): se **aparta**. Se ve lo acreditado, la versión dudosa se guarda aparte con su motivo y la restauración te dice cuántos apuntes se apartaron. Lo apartado viaja en las copias que hagas después.
- **Una copia restaurada antes de vincular** no se puede contrastar hasta que el aparato sincroniza. En la primera sincronización, y en cada una después, el aparato pregunta a la nube por la huella de los originales de lo que subió redactado: lo que guardes en una versión compatible pero distinta del original se aparta y pasa a verse lo de la nube; lo que no sea ni compatible se deja como está y la pantalla de la nube te avisa. Restaurar después la copia del aparato que lo apuntó recupera el original.
- **Un fichero de copia es entrada de confianza.** La huella de cada apunte cubre su contenido, no a qué pertenece ni cuándo se registró. Una copia modificada a mano puede colar esos cambios en lo que la nube no conoce. Restaura solo copias que hayas hecho tú.
- **Un apunte dañado, o con otra versión de algo que ya tenías**: entra lo demás, y el mensaje final dice qué apunte y por qué. Solo se detiene un aparato desde el primer apunte que no se puede incorporar (por ejemplo, de un tipo que esta versión no conoce); lo anterior sí entra.

El detalle técnico está en `docs/sincronizacion/diseno.md`, «Restaurar después de vincular».

*Estado de la comprobación:* ejecutado con pruebas automáticas (`cliente/src/sinc/restaurar.test.ts`, sin servidor; `supabase/pruebas/recuperacion.test.ts`, contra la pila local). Sin probar en un teléfono real ni contra el proyecto gestionado.

---

## Cómo comprobar que todo está completo

Tanto después de restaurar una copia ZIP como tras una mudanza de dirección web, puedes verificar con números exactos que no se ha quedado nada atrás:

1. En la pantalla de inicio, baja hasta la sección **Copia de seguridad**.
2. Pulsa **Comprobar una copia contra este aparato…** y selecciona el archivo `.zip` que usaste.
3. La aplicación comparará uno a uno los apuntes y la huella digital de cada fotografía y audio, y te mostrará un resumen con:
   - **Apuntes del registro** (cuántos están de cuántos traía la copia).
   - **Observaciones** y **Notas**.
   - **Fotos (huella comprobada)** y **Audios (huella comprobada)**.
4. Si todo coincide, verás el aviso: **«Todo lo de la copia está en este aparato.»**
5. Si te avisa de que **«A este aparato le falta parte de la copia: restaúrala otra vez»** (por ejemplo, si se cerró el navegador a mitad), vuelve a pulsar **Restaurar…** con el mismo archivo `.zip`. Restaurar es seguro y no duplica nada: solo añade lo que falte.

---

## Si perdiste el teléfono: cierra su sesión

Desde otro aparato, en **Cuenta y sincronización**, pulsa **Cerrar la sesión en los demás aparatos**. Con la migración `sesion_viva` aplicada, el aparato perdido se queda sin acceso a la base de datos y a los archivos en su siguiente petición; sin ella, puede seguir leyendo hasta una hora. **Importante:** esa migración solo está aplicada en la pila local; **todavía no lo está en el proyecto gestionado** (decisión de Pablo), así que allí rige el plazo de hasta una hora. Lo que el teléfono perdido ya había bajado sigue en él: cerrar la sesión no borra a distancia.

## Otros avisos que verás

- **Cuaderno compartido solo para ver (lectora):** la aplicación avisa de que lo que apuntes en ese aparato se queda en él y no sube a la nube (sí entra en tus copias ZIP).
- **Una foto o un audio dañados en el aparato:** la aplicación comprueba la huella de cada medio; si no coincide con su nombre, lo trata como faltante (la copia lo cuenta como tal y no sube nada con una huella falsa). Volver a adjuntar el medio lo repara. Comprobado por lectura del código (`cliente/src/medios.ts`); sin prueba automática propia.
- **Versión nueva de la aplicación:** ya no se impone. Si hay otra pestaña abierta, la versión nueva espera y el botón **Actualizar ahora** solo aparece en la pantalla de inicio, donde no hay nada a medio escribir. Ensayado en navegador de escritorio (`docs/ensayo-actualizacion.md`); no en un teléfono real.

## ¿Qué pasa si también has perdido el acceso a tu correo electrónico?

La aplicación **no usa contraseñas**: la única forma de entrar en tu cuenta de sincronización es recibir el código de 8 cifras (o el enlace) en tu buzón de correo.

- Si has perdido el acceso a esa cuenta de correo (por ejemplo, te han cerrado el buzón o has olvidado cómo entrar en él), **no puedes recuperar el acceso a la nube por tu cuenta desde la aplicación**.
- Tendrás que ponerte en contacto con **la persona titular o administradora del proyecto**, que es quien dio de alta tu cuenta, para que cambie la dirección de correo asociada a tu usuario en el panel de administración del servicio. Una vez cambiada, podrás volver a pedir el código en el correo nuevo.
- Mientras tanto, si conservas un archivo `.zip` guardado en otro sitio, puedes restaurarlo en cualquier teléfono o navegador nuevo siguiendo el **Escenario 2** sin necesitar correo ni conexión a internet.
