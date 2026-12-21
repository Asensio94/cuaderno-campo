// El trabajador de BirdNET V2.4 (TensorFlow.js). En un fichero aparte para poder dejarlo fuera
// de la edición comercial entero: `vite.config.ts` lo sustituye por `ejecutor-ausente.ts` cuando
// se construye con `VITE_EDICION=comercial`, y ni el trabajador ni TensorFlow.js llegan al
// paquete. Una condición en el código no basta: Vite emite el trabajador en cuanto ve su
// `new URL(…)`, antes de eliminar las ramas muertas.

export function crearTrabajadorTfjs(): Worker {
  return new Worker(new URL('./trabajador.ts', import.meta.url), { type: 'module', name: 'birdnet' });
}
