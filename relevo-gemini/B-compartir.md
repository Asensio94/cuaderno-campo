# Tarea B · Compartir un cuaderno completo, en navegador

Fecha: 2026-12-21  
Rama auditada: `gemini/relevo` (desde `26f750d`)  
Entorno: Edge headless (dos perfiles aislados independientes en `.laboratorio/perfil-ana` y `.laboratorio/perfil-berta`, puertos CDP 9620 y 9621), servidor Vite local (`http://127.0.0.1:5273/cuaderno-campo/`), pila local de Supabase (`cuaderno-gemini`, API `http://127.0.0.1:56321`, Mailpit `http://127.0.0.1:56324`).  
Cuentas ficticias usadas: `ana.mxx2soik@prueba.invalid` (propietaria) y `berta.mxx2soik@prueba.invalid` (invitada).  
Todas las acciones de usuario se ejecutaron pulsando botones reales de la interfaz (incluido el alta de sesión con código de un solo uso leído de Mailpit).

---

## 1. Ejecutado

Recorrido completo de los 8 pasos en navegador real, sin errores de consola ni excepciones de página en ninguno de los dos perfiles (`anaConsoleErrors: []`, `anaPageErrors: []`, `bertaConsoleErrors: []`, `bertaPageErrors: []`).

| Paso | Actor | Acción realizada en la interfaz | Resultado observado | Evidencia (captura y volcado) |
|---|---|---|---|---|
| 1 | Ana (propietaria) | Crea el cuaderno «Cuaderno Pas Compartido», abre una salida, guarda la nota «Nota inicial de Ana en el Pas.», entra en «Cuenta y sincronización» con código OTP real, marca el consentimiento, pulsa «Activar la sincronización», rellena `Invitar a` con el correo de Berta, elige `Ver y editar` y pulsa `Invitar`. | Se sincronizan 3 apuntes del registro (`Última vez: 3 subidos, 0 bajados, 0 archivos`). Muestra el aviso «Invitación creada. La otra persona la verá al entrar con ese correo.» y lista a Berta en «Invitación pendiente (editar) · caduca 28 dic 2026» con botón `Anular`. | [paso-01-ana-invita.png](capturas-b/paso-01-ana-invita.png) |
| 2 | Berta (invitada) | Abre el navegador con perfil limpio, crea su propio cuaderno «Cuaderno propio de Berta», entra en «Cuenta y sincronización» con su código OTP real, ve la invitación «Te invitan a un cuaderno (ver y editar) · Aceptar no baja nada a este aparato.» y pulsa `Aceptar`. | Muestra «Invitación aceptada.» y **sin recargar la página** sustituye la invitación por la tarjeta «Cuaderno Pas Compartido · puedes editar» con los botones `Abrir en este aparato` y `Salir`. El cuaderno propio de Berta no se sincroniza ni se altera. | [paso-02a-berta-invitacion.png](capturas-b/paso-02a-berta-invitacion.png), [paso-02b-berta-aceptada.png](capturas-b/paso-02b-berta-aceptada.png) |
| 3 | Berta (editora) | Pulsa `Abrir en este aparato` sobre «Cuaderno Pas Compartido». | La aplicación crea un perfil local independiente, recarga y abre directamente la salida en curso del cuaderno compartido mostrando `Nota inicial de Ana en el Pas.`. | [paso-03-berta-consulta.png](capturas-b/paso-03-berta-consulta.png) |
| 4 | Berta (editora) y Ana (propietaria) | Berta pulsa `Nota`, escribe «Apunte de Berta como editora.», pulsa `Guardar nota`, va a «Cuenta y sincronización» y pulsa `Sincronizar ahora`. Ana pulsa `Sincronizar ahora` y vuelve a su salida. | Berta ve `Compartido contigo: puedes editar. Al día` y `Última vez: 1 subidos, 0 bajados, 0 archivos`, y en «Cuadernos en este aparato» aparecen separados «El cuaderno de este aparato» y «Cuaderno Pas Compartido (traído de la nube · ABIERTO)». Ana recibe y visualiza «Apunte de Berta como editora.» junto a su nota original. | [paso-04a-berta-edita.png](capturas-b/paso-04a-berta-edita.png), [paso-04b-ana-recibe.png](capturas-b/paso-04b-ana-recibe.png) |
| 5 | Ana (propietaria) | En «Cuenta y sincronización» → «Compartir», pulsa `Pasar a lectura` en la fila de Berta. | Sin recargar, la fila pasa a mostrar `Solo lectura · desde 21 dic 2026` y el botón cambia a `Dejar editar`. | [paso-05-ana-baja-rol.png](capturas-b/paso-05-ana-baja-rol.png) |
| 6 | Berta (ahora lectora) | Pulsa `Sincronizar ahora` (la UI actualiza su papel a `Compartido contigo: solo lectura`). Vuelve a la salida, pulsa `Nota`, escribe «Intento de edición de Berta ya como lectora.» y pulsa `Guardar nota`. Vuelve a «Cuenta y sincronización» y pulsa `Sincronizar ahora`. | **Hallazgo `G-B-01` (gravedad media):** la pantalla de salida permite crear y guardar la nota localmente sin avisar de que el cuaderno es de solo lectura. Al pulsar `Sincronizar ahora`, el cliente omite la subida por rol `lector` pero muestra **`Compartido contigo: solo lectura. Al día · 21 dic 2026, 10:32`** sin advertir que existe 1 apunte local pendiente que no ha subido ni subirá a la nube. El servidor no recibe la nota (protección de servidor íntegra). | [paso-06-berta-lectora-intenta.png](capturas-b/paso-06-berta-lectora-intenta.png) |
| 7 | Ana (propietaria) | En «Cuenta y sincronización» → «Compartir», pulsa `Retirar acceso` en la fila de Berta. | Muestra el aviso «berta.mxx2soik@prueba.invalid ya no tiene acceso. Lo que bajó antes a su aparato, lo conserva.» y Berta desaparece de la lista de miembros sin recargar. | [paso-07-ana-retira.png](capturas-b/paso-07-ana-retira.png) |
| 8 | Berta (sin acceso) | Pulsa `Sincronizar ahora` en «Cuenta y sincronización» y después vuelve a la salida para comprobar su copia local. | En «Cuenta y sincronización» muestra el mensaje claro: **`Ya no tienes acceso a este cuaderno en la nube. Lo que hay en este aparato se queda.`** Al volver al cuaderno local, **se conservan íntegramente** las tres notas: la inicial de Ana, la añadida por Berta como editora y la nota local pendiente que escribió ya como lectora. Además conserva el selector «Cuadernos en este aparato» para volver a su cuaderno propio. | [paso-08a-berta-sin-acceso-nube.png](capturas-b/paso-08a-berta-sin-acceso-nube.png), [paso-08b-berta-copia-local.png](capturas-b/paso-08b-berta-copia-local.png) |

Volcado completo del texto visible de cada paso: [capturas-b/resumen-b.json](capturas-b/resumen-b.json).

---

## 2. Hallazgos reproducidos

### `G-B-01` · Gravedad media · Un lector puede añadir apuntes en un cuaderno compartido y la pantalla de sincronización afirma «Al día»

- **Categoría:** Ejecutado (paso 6, [paso-06-berta-lectora-intenta.png](capturas-b/paso-06-berta-lectora-intenta.png)).
- **Qué ocurre:** Cuando el papel de una persona en un cuaderno compartido es `lector`, la interfaz de captura (`cliente/src/aplicacion.tsx`) sigue ofreciendo `Nota`, `Observación` y `Cerrar salida` sin aviso ni restricción. Si el usuario añade un apunte, este se guarda en su SQLite local. Al ir a «Cuenta y sincronización» y pulsar `Sincronizar ahora`, el motor salta la subida (correcto por permiso), pero `cliente/src/pantalla-nube.tsx` muestra `Compartido contigo: solo lectura. Al día · <fecha>` sin indicar que hay apuntes locales que no se han subido ni se subirán.
- **Impacto:** El usuario puede creer que sus apuntes de campo han quedado sincronizados con el cuaderno compartido cuando en realidad solo existen en ese navegador.
- **Propuesta para Claude:**
  1. En `PantallaSalida` / `Inicio`, cuando el cuaderno activo esté vinculado con `rol === 'lector'`, mostrar un aviso persistente («Solo lectura: lo que apuntes aquí se queda solo en este aparato y no sube al cuaderno compartido») o desactivar la edición según criterio de producto.
  2. En `PantallaNube` (`Vinculado`), si `rol === 'lector'` y existen sucesos locales propios sin subir, no mostrar «Al día» a secas; indicar explícitamente cuántos apuntes locales no suben por ser solo lectura.

---

## 3. Simulado

Ninguno. Todos los componentes del recorrido (interfaz React, almacenamiento OPFS/SQLite, autenticación OTP por correo en Mailpit, funciones y RLS de PostgreSQL 17 en Supabase local) fueron reales.

---

## 4. Comprobado por lectura

- `cliente/src/pantalla-nube.tsx:351-488`: revisión de los componentes `Compartir`, `EnLaNube` y `PerfilesLocales` para confirmar los textos de aviso al retirar acceso y el aislamiento entre perfiles locales.

---

## 5. Pendiente

- Ensayo con un teléfono Android real (y PWA instalada abriendo el enlace mágico o código desde otra aplicación de correo), fuera del alcance del laboratorio local sin dispositivo físico.
- Envío de una fotografía con miniatura dentro del flujo de compartición entre dos perfiles de navegador (las fotografías y sus metadatos se auditan en profundidad en la Tarea C).
