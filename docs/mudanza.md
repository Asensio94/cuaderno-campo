# Mudanza a un dominio propio

Hoy la aplicación vive en `https://asensio94.github.io/cuaderno-campo/`. Un producto necesita
una dirección propia y estable. Este documento prepara el cambio. **No se ha ejecutado**: no hay
dominio, ni alojamiento, ni redirección.

## Por qué no es un cambio de enlace

El cuaderno vive en el almacén privado del navegador, y ese almacén va ligado a la dirección
exacta. Lo apuntado en `asensio94.github.io` no existe para ninguna otra dirección. Una
redirección automática dejaría a la persona delante de un cuaderno vacío, con el suyo intacto
pero inalcanzable.

Por eso la mudanza la hace la persona, con una copia, y la dirección antigua no se apaga.

## Qué hay preparado

| Pieza | Dónde |
|---|---|
| La aplicación se construye para cualquier ruta | `VITE_BASE=/` al construir (`cliente/vite.config.ts`) |
| Aviso de mudanza en la dirección antigua | `VITE_ORIGEN_NUEVO=https://…` al construir; `AvisoMudanza` |
| Copia completa | «Guardar copia»: registro y archivos originales |
| Restauración idempotente | «Restaurar una copia», en la pantalla de alta de la dirección nueva |
| Comprobación con recuentos y huellas | «Comprobar una copia contra este aparato» |

El aviso no redirige. Explica, pide guardar la copia primero y solo entonces enseña el enlace.
Al decir «ya lo tengo en la dirección nueva», el aviso se recoge y **no se borra nada**.

## El recorrido

1. En la dirección antigua aparece «El cuaderno cambia de dirección».
2. La persona guarda una copia desde ahí.
3. Abre la dirección nueva, la instala y elige «Restaurar una copia».
4. En la dirección nueva, «Comprobar una copia contra este aparato» dice cuántos apuntes,
   observaciones, notas, fotos y audios traía la copia y cuántos están, con la huella de cada
   fichero comprobada.
5. Vuelve cuando quiera a la dirección antigua: sigue ahí, con todo.

## Duplicados y vuelta atrás

- **Restaurar dos veces** no duplica nada: cada apunte y cada fichero tienen identidad propia.
- **Restaurar a medias** (se cerró la aplicación): la comprobación dice qué falta; repetir la
  restauración lo completa.
- **Seguir apuntando en la dirección antigua después de mudarse**: una segunda copia lleva lo
  nuevo. La restauración añade solo lo que falta.
- **Haber empezado un cuaderno distinto en la dirección nueva antes de restaurar**: la copia
  entra en el registro pero no se mezcla ni se enseña, porque el aparato ya es de otro
  cuaderno. Hay que restaurar en un navegador sin cuaderno. Es el único caso que pide cuidado.
- **Vuelta atrás**: no hay nada que deshacer. La dirección antigua nunca se tocó.
- **Con sincronización**: en la dirección nueva se puede entrar con la cuenta y abrir el
  cuaderno de la nube, pero llega sin los metadatos de las fotos y con las posiciones sensibles
  generalizadas. Restaurar después la copia del teléfono recupera los originales, en el orden
  que sea (docs/sincronizacion/diseno.md, «Restaurar después de vincular»).

El aparato de la dirección nueva es, para el registro, un aparato nuevo: recibe su propio
identificador. Los modelos, los mapas y las fichas no viajan en la copia: se vuelven a traer.

## Ensayado y sin ensayar

- **Ensayado sin navegador** (`cliente/src/mudanza.test.ts`): dos almacenes que hacen de las dos
  direcciones. Mudanza completa, restauración doble, restauración a medias con un fichero roto,
  apuntes posteriores, copia con un fichero que ya faltaba.
- **Ensayado en navegador** (`docs/ensayo-actualizacion.md`): dos orígenes reales
  (`localhost` y `127.0.0.1`), con aviso, copia, restauración, comprobación 11/11 y la
  dirección antigua intacta.
- **Sin ensayar**: un teléfono físico, dos dominios HTTPS reales y la aplicación instalada con trabajador de servicio (*service worker*).

## Lo que falta decidir

1. **El dominio**, y con él el nombre. La política de uso de BirdNET pide no usar su nombre
   como marca; «Cuaderno de campo» es genérico y puede no ser registrable.
2. **El alojamiento.** Tiene que servir HTTPS, ficheros estáticos de hasta 75 MB con peticiones
   por rangos, y no prohibir el uso comercial.
3. **Cuánto tiempo sigue viva la dirección antigua.** La propuesta es indefinidamente.
4. **Direcciones de retorno de Supabase**: cambiarlas al dominio nuevo el mismo día.
