# Manual de recuperación si pierdes o se rompe el teléfono

Esta guía explica paso a paso cómo recuperar tu cuaderno en un teléfono nuevo o en un ordenador, escrita sin tecnicismos y exactamente tal como funciona la aplicación en esta versión (`26f750d`).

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

> **Qué recupera este método:**
>
> **Todo íntegro.** Recuperas tus observaciones, notas, salidas, audios originales, **fotos originales con sus metadatos EXIF intactos** y las **posiciones GPS exactas**, incluidas las de tus observaciones sensibles. Lo único que no viaja en el ZIP son los mapas sin conexión, los modelos de identificación y las fichas de especies, que se vuelven a meter aparte.

*Nota si ya habías abierto otro cuaderno en el teléfono nuevo:* si entras en un cuaderno distinto y pulsas **Restaurar…** abajo del todo, la aplicación **no mezcla cuadernos distintos** (los apuntes entran en el almacén pero la pantalla no los enseña). Si te pasa esto con un cuaderno vacío de prueba, borra los datos del sitio en los ajustes del navegador para volver a la pantalla de bienvenida limpia y restaura allí.

---

## Escenario 3: Tienes AMBAS cosas (una copia ZIP y sincronización en la nube)

Es el caso habitual si guardaste un ZIP hace unas semanas pero después seguiste apuntando cosas en el teléfono (o desde el ordenador) y tenías la sincronización encendida.

**ORDEN OBLIGATORIO: PRIMERO restaura la copia ZIP y DESPUÉS vincula la nube.**

Sigue exactamente este orden en el aparato nuevo:

1. **Paso 1 (sin entrar todavía en la nube):** En la pantalla de bienvenida, pulsa **Restaurar una copia** y selecciona tu archivo `.zip`. Así entran primero todas las fotos originales con sus datos EXIF y las coordenadas exactas de tus observaciones sensibles.
2. **Paso 2 (ya con tu cuaderno abierto):** Ve a **Cuenta y sincronización** en el inicio, inicia sesión con tu correo (código de 8 cifras o enlace) y activa la sincronización de ese cuaderno. Como el identificador del cuaderno es el mismo que ya estaba en la nube, la aplicación bajará únicamente los apuntes posteriores que hubiera en el servidor sin estropear los originales exactos que ya metiste desde el ZIP.

### ¿Por qué al revés NO funciona?

Si en un teléfono nuevo **primero** bajas el cuaderno desde la nube (**Traerlo de la nube**) y **luego** intentas restaurar encima el archivo `.zip` antiguo, **la restauración se detiene sin guardar nada**.

El motivo es que los apuntes de tus observaciones sensibles que bajaron de la nube llegaron con la posición generalizada, mientras que en el `.zip` están con la posición exacta. Para evitar que un archivo dañado o manipulado altere tus datos, la aplicación detecta que un mismo apunte tiene dos contenidos distintos y frena la restauración por seguridad.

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

## ¿Qué pasa si también has perdido el acceso a tu correo electrónico?

La aplicación **no usa contraseñas**: la única forma de entrar en tu cuenta de sincronización es recibir el código de 8 cifras (o el enlace) en tu buzón de correo.

- Si has perdido el acceso a esa cuenta de correo (por ejemplo, te han cerrado el buzón o has olvidado cómo entrar en él), **no puedes recuperar el acceso a la nube por tu cuenta desde la aplicación**.
- Tendrás que ponerte en contacto con **la persona titular o administradora del proyecto**, que es quien dio de alta tu cuenta, para que cambie la dirección de correo asociada a tu usuario en el panel de administración del servicio. Una vez cambiada, podrás volver a pedir el código en el correo nuevo.
- Mientras tanto, si conservas un archivo `.zip` guardado en otro sitio, puedes restaurarlo en cualquier teléfono o navegador nuevo siguiendo el **Escenario 2** sin necesitar correo ni conexión a internet.
