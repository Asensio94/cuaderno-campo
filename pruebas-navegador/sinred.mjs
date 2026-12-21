// Regresión sin red, sobre la versión construida (la que de verdad lleva el móvil), no sobre el
// servidor de desarrollo, que no instala el trabajador de servicio.
//
//   npm run construir
//   npx vite preview --config cliente/vite.config.ts --host 127.0.0.1 --port 5392 --strictPort
//   CDC_URL=http://127.0.0.1:5392/cuaderno-campo/ node pruebas-navegador/sinred.mjs [carpeta]
//
// Lo que tiene que cumplirse con la red cortada, tras una primera visita con red:
//   - la aplicación arranca tras recargar;
//   - se apunta una observación con cuatro fotos y otra con audio, y se guardan;
//   - siguen ahí tras otra recarga, todavía sin red;
//   - el detalle abre las fotos y la libreta busca;
//   - no se intenta ninguna petición fuera del propio origen.
import { Acta, Navegador, dormir, sembrarFicheros, URL_APP } from './banco.mjs';

const SALIDA = (process.argv[2] ?? '').replace(/\\/g, '/');
const acta = new Acta();
const rutas = await sembrarFicheros();
const n = await new Navegador({ audio: rutas.audio }).abrir();
const foto = (nombre, opciones) => (SALIDA ? n.captura(`${SALIDA}/${nombre}.png`, opciones) : null);
const cuenta = (selector) => n.evaluar(`document.querySelectorAll(${JSON.stringify(selector)}).length`);

try {
  if (/:5391\//.test(URL_APP)) throw new Error('Esta prueba va contra la versión construida: pon CDC_URL con el puerto de `vite preview`.');
  await n.tema('light');
  await n.tamano(390, 844);
  await n.gps(null);
  const fuera = [];
  await n.enviar('Network.enable');
  n.ws.addEventListener('message', (m) => {
    try {
      const d = JSON.parse(m.data);
      if (d.method === 'Network.requestWillBeSent') {
        const u = d.params.request.url;
        if (/^https?:/.test(u) && !u.startsWith(new URL(URL_APP).origin)) fuera.push(u);
      }
    } catch {
      // un mensaje que no es JSON no es una petición
    }
  });

  // --- Primera visita, con red: se instala lo que hace falta para vivir sin ella ----------------
  await n.ir(URL_APP);
  await n.esperar('Abrir cuaderno');
  const controla = await n.evaluar(`(async () => { const r = await Promise.race([navigator.serviceWorker.ready, new Promise((ok) => setTimeout(() => ok(null), 60000))]); return !!r; })()`);
  acta.ok('la versión construida instala su trabajador de servicio', controla);
  await dormir(1500);
  await n.escribir('Cuaderno del Pas', 'Cuaderno de prueba');
  await n.escribir('Tu nombre', 'Naturalista Ficticia');
  await n.pulsar('Abrir cuaderno');
  await n.esperar('Registrar observación');

  // --- Se va la cobertura ------------------------------------------------------------------------
  await n.sinRed(true);
  await n.recargar();
  await n.esperar('Registrar observación', 30000);
  acta.ok('sin red, la aplicación arranca tras recargar', true);
  await foto('s01-sin-red-inicio-390');

  await n.pulsar('Registrar observación');
  await n.esperar('Nueva observación');
  await n.ficheros('input[data-captura=galeria]', [rutas.sombrero, rutas.pie, rutas.laminas, rutas.entorno]);
  await n.escribir('Lo que ves', 'Sombrero pardo, láminas blancas, pie con anillo. Bajo un haya.');
  await n.esperar('Borrador guardado en este aparato');
  await n.pulsar('Guardar', { exacto: true });
  await n.esperar('Guardado en este aparato');
  acta.ok('sin red se guarda una observación con cuatro fotos', true);
  acta.ok('y se dice que no sale del aparato', await n.hay('no sale de aquí'));
  await n.pulsar('Audio', { exacto: true });
  await n.esperar('Grabando 0:0');
  await dormir(2200);
  await n.pulsar('Grabando');
  await n.esperarQue(`!!document.querySelector('.audio-borrador audio')`, 8000, 'el audio grabado');
  await n.escribir('Lo que ves', 'Canta desde el avellano, no la veo.');
  await n.pulsar('Guardar', { exacto: true });
  await n.esperar('Guardado en este aparato');
  await dormir(600);
  acta.ok('y otra con audio', (await cuenta('.linea .entrada')) === 2);

  // --- Se apaga y se enciende, todavía sin red -----------------------------------------------------
  await n.recargar();
  await n.esperar('Sombrero pardo', 30000);
  acta.ok('tras recargar sin red, las dos siguen ahí', (await cuenta('.linea .entrada')) === 2);
  await n.evaluar(`[...document.querySelectorAll('.linea .entrada-boton')].find((e) => e.innerText.includes('Sombrero')).click()`);
  await n.esperar('Identificación');
  await n.esperarQue(`document.querySelectorAll('.fotos.grandes button.abrir-foto').length === 4`, 10000, 'las cuatro fotos');
  await n.evaluar(`document.querySelector('.fotos.grandes button.abrir-foto').click()`);
  await n.esperarQue(`document.querySelectorAll('.visor .visor-marco img').length === 1`, 6000, 'el visor');
  acta.ok('sin red, las fotos se amplían', true);
  await n.tecla('Escape', 'Escape', 27);
  await dormir(300);
  await n.tecla('Escape', 'Escape', 27);
  await dormir(300);
  await n.pulsar('Volver');
  await n.esperar('Hojear y buscar');
  await n.pulsar('Hojear y buscar');
  await n.esperarQue(`document.querySelectorAll('.libreta-fila').length === 2`, 8000, 'la libreta');
  await n.escribir('Buscar en la libreta', 'avellano');
  await n.esperarQue(`document.querySelectorAll('.libreta-fila').length === 1`, 6000, 'la búsqueda');
  acta.ok('sin red, la libreta busca', true);
  await foto('s02-sin-red-libreta-390', { entera: true });

  acta.ok('ninguna petición sale del propio origen', fuera.length === 0, [...new Set(fuera)].slice(0, 5).join(' | '));
  const graves = [...n.erroresPagina];
  acta.ok('sin errores de página', graves.length === 0, graves.join(' | ').slice(0, 400));
} catch (e) {
  acta.ok('el recorrido llegó al final', false, e.message.slice(0, 500));
  await foto('s99-donde-se-paro');
} finally {
  await n.sinRed(false).catch(() => null);
  await n.cerrar();
}
console.log(`\n${acta.lineas.length - acta.fallos} bien, ${acta.fallos} mal`);
process.exit(acta.fallos === 0 ? 0 : 1);
