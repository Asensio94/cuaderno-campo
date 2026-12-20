# Datos personales: inventario, retención, compartición, exportación y borrado

Borrador técnico para revisión legal. Describe lo que hace el código de esta rama; no es una
política de privacidad publicable ni sustituye a un asesor. Lo pendiente de decisión legal está
al final.

Hay dos modos de uso y no se parecen:

- **Sin cuenta.** Todo vive en el aparato de la persona. No hay tratamiento por parte de nadie más.
- **Con sincronización activada.** Una copia va a un proyecto de Supabase del titular de la
  aplicación, en la Unión Europea.

## Inventario

| Dato | Dónde | Con sincronización | Quién lo ve |
|---|---|---|---|
| Correo de la cuenta | Servidor (Auth) | Sí | El titular del proyecto |
| Fechas de acceso y registro de Auth | Servidor | Sí | El titular |
| Nombre del observador (lo escribe la persona) | Aparato y servidor | Sí, dentro de los apuntes | Miembros del cuaderno, titular |
| Apuntes: observaciones, notas, identificaciones | Aparato y servidor | Sí | Miembros, titular |
| Posición exacta de observaciones públicas | Aparato y servidor | Sí, salvo alcance «sin posiciones» | Miembros, titular |
| Posición exacta de observaciones sensibles | **Solo el aparato** | No: sube generalizada | Nadie más |
| Fotos y audios | Aparato y servidor | Sí, si el alcance incluye archivos | Miembros, titular |
| Metadatos de las fotos (posición de la cámara, modelo) | **Solo el aparato** | No | Nadie más |
| Recorrido GPS de las salidas | Aparato | Solo si se activa | Miembros, titular |
| Identificador del aparato (apodo más seis caracteres al azar) | Aparato y servidor | Sí | Miembros, titular |
| Correo de las personas invitadas | Servidor | Sí | El propietario del cuaderno, titular |
| Modelos, mapas, fichas, cachés | Solo el aparato | No | Nadie |

Los audios pueden contener voces de terceros. La aplicación no los analiza para identificar
personas; BirdNET+ V3.0 marca «voz humana» como señal del entorno.

No hay analítica, publicidad, cookies de terceros ni envío de datos a Terra Aperta. El único
vínculo con Terra Aperta es una dirección pública que la persona pega a mano en una nota.

## Encargados y transferencias

- **Supabase** (base de datos, autenticación, archivos), región de la Unión Europea. Hace falta
  firmar su acuerdo de encargo de tratamiento y revisar sus subencargados.
- **Proveedor de correo** para los códigos de acceso: por decidir.
- **Alojamiento de la aplicación**: hoy GitHub Pages; ve la dirección IP de quien la abre.
- **Zenodo**, solo al construir: de ahí sale el modelo. La persona no contacta con Zenodo.

## Retención

| Dato | Cuánto dura |
|---|---|
| Lo que hay en el aparato | Hasta que la persona lo borre o desinstale. La aplicación no borra apuntes |
| Cuaderno en el servidor | Hasta que su propietario lo elimine |
| Cuenta | Hasta que la persona la borre |
| Invitación | Siete días por defecto; el registro de la invitación, mientras exista el cuaderno |
| Código de acceso | Diez minutos |
| Copias de seguridad del proveedor | El plazo de Supabase para el plan contratado: **por confirmar** |

No hay borrado automático por inactividad. Es una decisión pendiente.

## Compartir

- Un cuaderno es privado al crearse.
- Solo su propietario invita, y a un correo concreto. Elige entre «solo ver» y «ver y editar».
- Quien edita añade apuntes firmados con su propio aparato. No puede borrar ni modificar los
  de otros, invitar, ni eliminar el cuaderno.
- El propietario retira el acceso cuando quiere, y surte efecto de inmediato en el servidor.
- **Lo que la otra persona ya bajó a su aparato antes de retirarle el acceso, lo conserva.** La
  aplicación lo dice al invitar y al retirar. Compartir es entregar una copia.
- Quien comparte un cuaderno comparte también las posiciones exactas de sus observaciones
  públicas. Para no hacerlo: marcarlas como sensibles o usar el alcance «sin posiciones».

## Exportación

- **Guardar copia**, en la aplicación: el registro entero (`sucesos.jsonl`) y todos los
  archivos originales, en un ZIP. Formato abierto y documentado. Funciona sin red y sin cuenta.
- **Darwin Core Archive**, en el ordenador, para llevar las observaciones a otra plataforma.
- La copia del lado del servidor (`supabase/herramientas/copia.ts`) saca lo que hay en la nube.

## Borrado

| Qué | Cómo | Qué queda |
|---|---|---|
| Un cuaderno de la nube | «Eliminar de la nube» (propietario) | Nada en el servidor salvo su identificador, vetado. En los aparatos, todo |
| La cuenta | «Borrar mi cuenta», tras eliminar sus cuadernos | Nada suyo |
| La cuenta de alguien que editó cuadernos ajenos | No puede borrarla sola: sus apuntes están en el cuaderno de otro | Ver pendientes |
| Un apunte | No se borra: se retracta. Sigue en el registro, tachado | El apunte y su retractación |
| Lo que hay en un aparato | Borrar los datos del sitio o desinstalar | Nada |

## Pendiente de revisión legal

1. **Responsable del tratamiento.** Hoy es Pablo como persona física. Un producto comercial
   pide decidir la forma jurídica.
2. **Base legal** de cada tratamiento y texto de la política de privacidad y de las condiciones.
3. **El registro no borra.** Retractar deja el dato. Hay que decidir cómo se atiende una
   petición de supresión de un apunte concreto, y de los apuntes de un editor en cuaderno ajeno.
4. **Posiciones exactas.** Son datos de localización de la persona. Las sensibles no suben; las
   públicas, sí, y se comparten con los miembros.
5. **Voces de terceros** en los audios.
6. **Menores.** No hay comprobación de edad.
7. **Plazo de las copias de seguridad** de Supabase y qué ocurre con lo borrado dentro de él.
8. **Sin cifrado de extremo a extremo**: el titular puede leer la base. Hay que decirlo.
9. **Especies protegidas.** La posición de una especie amenazada no se publica nunca; si un
   cuaderno compartido la contiene como «pública», viaja a los miembros.
10. **Comestibilidad.** La aplicación no emite ningún juicio y lo dice. Conviene que las
    condiciones lo recojan como exclusión expresa de responsabilidad.
11. **Notificación de brechas** y registro de actividades de tratamiento.
12. **Alojamiento.** GitHub Pages no está pensado para un servicio comercial.
