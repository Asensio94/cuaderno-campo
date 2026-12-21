// Regresión de lo que pasa cuando el aparato dice que no: micrófono y posición denegados, y el
// almacenamiento lleno. En los tres casos lo apuntado no se pierde y la aplicación lo dice.
//
//   node pruebas-navegador/permisos.mjs [carpeta-de-capturas]
import { Acta, Navegador, dormir, sembrarFicheros, URL_APP } from './banco.mjs';

const SALIDA = (process.argv[2] ?? '').replace(/\\/g, '/');
const acta = new Acta();
const rutas = await sembrarFicheros();
const n = await new Navegador().abrir();
const foto = (nombre, opciones) => (SALIDA ? n.captura(`${SALIDA}/${nombre}.png`, opciones) : null);
const origen = new URL(URL_APP).origin;
const permiso = (nombre, estado) => n.enviar('Browser.setPermission', { origin: origen, permission: { name: nombre }, setting: estado });

try {
  await n.tema('light');
  await n.tamano(390, 844);
  await permiso('geolocation', 'denied');
  // El banco arranca con el micrófono falso siempre concedido; la negativa se pone donde la vería
  // la aplicación: `getUserMedia` rechaza con NotAllowedError, como cuando la persona dice que no.
  await n.enviar('Page.addScriptToEvaluateOnNewDocument', { source: `navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('Permission denied', 'NotAllowedError'));` });
  await n.ir(URL_APP);
  await n.esperar('Abrir cuaderno');
  await n.escribir('Cuaderno del Pas', 'Cuaderno de prueba');
  await n.escribir('Tu nombre', 'Naturalista Ficticia');
  await n.pulsar('Abrir cuaderno');
  await n.esperar('Registrar observación');

  // --- Micrófono denegado ---------------------------------------------------------------------
  await n.pulsar('Registrar observación');
  await n.esperar('Nueva observación');
  await n.escribir('Lo que ves', 'Canta desde el avellano, no la veo.');
  await n.esperar('Borrador guardado en este aparato');
  await n.pulsar('Audio', { exacto: true });
  await dormir(1500);
  const trasAudio = await n.texto();
  acta.ok('con el micrófono denegado se dice por qué no graba', /sin permiso para el\s+micr[oó]fono/i.test(trasAudio), trasAudio.slice(0, 400));
  acta.ok('y no se queda «grabando»', !/Grabando \d/.test(trasAudio));
  acta.ok('lo escrito sigue en la hoja', await n.evaluar(`[...document.querySelectorAll('textarea')].some((t) => t.value.includes('avellano'))`));
  await foto('p01-microfono-denegado-390');

  // --- Posición denegada ----------------------------------------------------------------------
  const sobrePosicion = await n.texto();
  acta.ok('con la posición denegada se dice, sin bloquear', /Sin posición \(permiso denegado\)/.test(sobrePosicion));
  await n.pulsar('Guardar', { exacto: true });
  await n.esperar('Guardado en este aparato');
  acta.ok('y se guarda igual, sin posición', await n.hay('Sin posición'));

  // --- Almacenamiento lleno --------------------------------------------------------------------
  await dormir(600);
  await n.pulsar('Texto', { exacto: true });
  await n.esperar('Nueva observación');
  await n.escribir('Lo que ves', 'Seta con el aparato lleno.');
  await n.esperar('Borrador guardado en este aparato');
  const uso = await n.evaluar(`navigator.storage.estimate().then((e) => e.usage)`);
  await n.enviar('Storage.overrideQuotaForOrigin', { origin: origen, quotaSize: Math.max(1, uso) });
  await n.ficheros('input[data-captura=galeria]', [rutas.sombrero, rutas.pie, rutas.laminas, rutas.entorno]);
  await dormir(1500);
  await n.pulsar('Guardar', { exacto: true }).catch(() => null);
  await dormir(2500);
  const lleno = await n.texto();
  acta.ok('con el almacenamiento lleno se dice que no cabe', /No queda sitio en el aparato/.test(lleno) && /Lo apuntado sigue aquí/.test(lleno), lleno.slice(0, 500));
  acta.ok('y lo escrito sigue en la hoja para reintentar', await n.evaluar(`[...document.querySelectorAll('textarea')].some((t) => t.value.includes('aparato lleno'))`));
  await foto('p02-almacenamiento-lleno-390');
  await n.enviar('Storage.overrideQuotaForOrigin', { origin: origen });
  await dormir(300);
  if (await n.hay('Guardar')) {
    await n.pulsar('Guardar', { exacto: true });
    await n.esperar('Guardado en este aparato', 15000);
    await dormir(500);
    const filas = await n.evaluar(`[...document.querySelectorAll('.linea .entrada')].filter((e) => e.innerText.includes('aparato lleno')).length`);
    acta.ok('al liberar espacio se guarda, una sola vez', filas === 1, String(filas));
  }
  acta.ok('sin errores de página', n.erroresPagina.length === 0, n.erroresPagina.join(' | ').slice(0, 400));
} catch (e) {
  acta.ok('el recorrido llegó al final', false, e.message.slice(0, 600));
  await foto('p99-donde-se-paro');
} finally {
  await n.cerrar();
}
console.log(`\n${acta.lineas.length - acta.fallos} bien, ${acta.fallos} mal`);
process.exit(acta.fallos === 0 ? 0 : 1);
