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
| Añadir apuntes y archivos | Sí | Sí | No |
| Invitar, cambiar papeles, retirar acceso | Sí | No | No |
| Borrar archivos, eliminar el cuaderno | Sí | No | No |

**Invitaciones.** Van ligadas a un correo, caducan (siete días por defecto, treinta como
máximo) y se pueden anular. Solo las acepta la cuenta con ese correo confirmado. Una invitación
caducada, anulada, ajena o inexistente responde lo mismo, para no dar pistas.

**Revocar** surte efecto en la siguiente petición. **Lo que esa persona ya bajó a su aparato se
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
| Metadatos de una foto (EXIF, XMP, IPTC) | Nada, ni en el apunte ni en el fichero |
| Recorrido GPS de una salida | Nada, salvo que se active en el alcance |
| Formato de imagen que no se sabe limpiar (HEIC) | No sube; se avisa |

Con el alcance «sin posiciones», toda posición se trata como retenida. «Retenida» no puede
quedar vacía porque la latitud y la longitud son campos obligatorios del registro.

Un apunte al que se le quita algo sube con **su propio hash**, coherente consigo mismo, y lleva
al lado el hash del original. Así otro aparato lo verifica sin saber que está redactado.

**Marcar una observación como sensible después de haberla sincronizado** sustituye en el
servidor lo que ya había subido. Los aparatos que ya lo bajaron conservan la posición exacta.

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

- El conflicto lo detecta un solo lado; el otro lo ve por el aviso del servidor.
- No hay cifrado de extremo a extremo: el titular del proyecto puede leer la base.
- Un cuaderno restaurado de una copia del servidor queda con todos sus aparatos a nombre de
  quien restaura.
- La sincronización corre con la aplicación abierta; no hay sincronización en segundo plano.
- Una foto en HEIC no sube.
