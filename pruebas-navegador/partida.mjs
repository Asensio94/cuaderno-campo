// Capturas de partida: recorre la aplicación tal como está en 69376a1 y guarda lo que se ve.
// No afirma nada; es la galería «antes». Servidor: `npm run desarrollo -- --host 127.0.0.1 --port 5391`.
//   node pruebas-navegador/partida.mjs <carpeta-de-capturas>
import { Navegador, sembrarFicheros, dormir, URL_APP } from './banco.mjs';

const SALIDA = (process.argv[2] ?? 'capturas-partida').replace(/\\/g, '/');
const PAS = { latitud: 43.1552, longitud: -3.7841, precision: 8 };

const rutas = await sembrarFicheros();
const n = await new Navegador({ audio: rutas.audio }).abrir();
const foto = (nombre, opciones) => n.captura(`${SALIDA}/${nombre}.png`, opciones);
const paso = async (nombre, f) => {
  try {
    await f();
  } catch (e) {
    console.log(`(${nombre}) ${e.message.slice(0, 300)}`);
    await foto(`error-${nombre}`);
  }
};

try {
  await n.tema('light');
  await n.tamano(390, 844);
  await n.gps(null);
  await n.ir(URL_APP);
  await n.esperar('Abrir cuaderno');
  await foto('01-alta-390');
  await n.escribir('Cuaderno del Pas', 'Cuaderno de prueba');
  await n.escribir('Tu nombre', 'Naturalista Ficticia');
  await n.pulsar('Abrir cuaderno');
  await n.esperar('Empezar salida');
  await foto('02-inicio-vacio-390');
  await foto('02-inicio-vacio-390-entera', { entera: true });

  await n.escribir('Dónde', 'Hayedo de prueba');
  await n.pulsar('Empezar salida');
  await n.esperar('Nada apuntado');
  await foto('03-salida-vacia-390');

  await paso('obs-sin-gps', async () => {
    await n.pulsar('Observación');
    await dormir(800);
    await n.escribir('Bajo el puente', 'Seta de sombrero pardo, láminas blancas, bajo un haya.');
    await foto('04-observacion-sin-posicion-390');
    await foto('04-observacion-sin-posicion-390-entera', { entera: true });
    const bloqueado = await n.evaluar(
      `[...document.querySelectorAll('button')].find((b) => b.innerText.includes('Guardar observación'))?.disabled`,
    );
    console.log('guardar bloqueado sin posición:', bloqueado);
  });

  await paso('obs-con-gps', async () => {
    await n.gps(PAS);
    await dormir(2500);
    await n.ficheros('input[type=file]', [rutas.sombrero]);
    await foto('05-observacion-con-foto-390');
    await n.pulsar('Guardar observación');
    await n.esperar('Seta de sombrero pardo');
    await foto('06-salida-con-observacion-390');
    await n.pulsar('Seta de sombrero pardo');
    await dormir(1200);
    await foto('07-detalle-390');
    await foto('07-detalle-390-entera', { entera: true });
  });

  await paso('escritorio', async () => {
    await n.tamano(1220, 800);
    await foto('08-detalle-1220');
    await n.tecla('Escape', 'Escape', 27);
    await dormir(500);
    await foto('09-salida-1220');
    await n.pulsar('Volver');
    await dormir(600);
    await foto('10-inicio-1220');
  });

  await paso('estrecho-y-oscuro', async () => {
    await n.tamano(320, 640);
    await foto('11-inicio-320');
    console.log('desborde a 320 px:', await n.desborde());
    await n.tamano(390, 844);
    await n.tema('dark');
    await foto('12-inicio-oscuro-390');
  });
  console.log('errores de consola:', n.erroresConsola.length, n.erroresPagina.length);
} finally {
  await n.cerrar();
}
