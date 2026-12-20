// Qué edición es esta: la personal de siempre o la comercial.
//
// La edición comercial (`VITE_EDICION=comercial` al construir) no puede llevar, ni dejar meter
// después, un modelo cuya licencia prohíba el uso comercial o no esté acreditada
// (docs/licencias.md). Eso son dos cosas distintas y se hacen las dos:
//
//   - **Lo que va en el paquete.** El ejecutor de BirdNET V2.4 (TensorFlow.js y su trabajador)
//     no se construye: la condición es una constante de construcción y el empaquetador elimina
//     la rama entera.
//   - **Lo que se mete luego.** Un `.modelo` trae su licencia en la cabecera. En la edición
//     comercial solo entran, y solo se usan, los de la lista de abajo; uno con «NC», o con una
//     licencia que no esté en la lista, se rechaza al importar y al descargar, y si ya estaba en
//     el aparato de antes, se enseña como no utilizable y no se carga.
//
// La lista es cerrada a propósito: una licencia desconocida no es «seguramente vale», es «sin
// acreditar».

export const EDICION: 'personal' | 'comercial' =
  import.meta.env?.VITE_EDICION === 'comercial' ? 'comercial' : 'personal';

export const ES_COMERCIAL = EDICION === 'comercial';

/** Licencias de pesos acreditadas como compatibles con uso comercial (docs/licencias.md). */
const ADMITIDAS = ['apache-2.0', 'apache 2.0', 'mit', 'bsd-3-clause', 'cc by 4.0', 'cc-by-4.0', 'cc0', 'cc0-1.0'];

export function licenciaComercial(licencia: string | undefined): boolean {
  const l = (licencia ?? '').trim().toLowerCase();
  if (!l || /\bnc\b|non-?commercial|no comercial/.test(l)) return false;
  return ADMITIDAS.includes(l);
}

/** ¿Se puede usar en esta edición un modelo con esa licencia? En la personal, todos. */
export function modeloAdmitido(licencia: string | undefined): boolean {
  return !ES_COMERCIAL || licenciaComercial(licencia);
}

export const MOTIVO_NO_ADMITIDO =
  'Esta edición solo admite modelos con licencia compatible con uso comercial. Ese no lo es o no está acreditado.';
