// Regresión de la captura en el móvil (390 px), con datos fabricados por el banco.
//
//   npm run desarrollo -- --host 127.0.0.1 --port 5391 --strictPort
//   node pruebas-navegador/captura.mjs [carpeta-de-capturas]
//
// Lo que tiene que cumplirse:
//   - se apunta desde el inicio, sin crear antes una salida;
//   - sin posición se guarda igual, y se dice;
//   - caben cuatro fotos, con su proporción;
//   - recargar a media captura no pierde nada (borrador recuperable);
//   - dos toques en «Guardar» dan una observación, no dos;
//   - el audio se graba, dice «Grabando» con el tiempo, y se guarda;
//   - solo texto, sin foto ni lugar, también es una observación;
//   - con posición, se guarda con su incertidumbre.
import { Acta, Navegador, dormir, sembrarFicheros, URL_APP } from './banco.mjs';

const SALIDA = (process.argv[2] ?? '').replace(/\\/g, '/');
const PAS = { latitud: 43.1552, longitud: -3.7841, precision: 8 };
const acta = new Acta();
const rutas = await sembrarFicheros();
const n = await new Navegador({ audio: rutas.audio }).abrir();
const foto = (nombre, opciones) => (SALIDA ? n.captura(`${SALIDA}/${nombre}.png`, opciones) : null);
const cuenta = (selector) => n.evaluar(`document.querySelectorAll(${JSON.stringify(selector)}).length`);

try {
  await n.tema('light');
  await n.tamano(390, 844);
  await n.gps(null);
  await n.ir(URL_APP);
  await n.esperar('Abrir cuaderno');
  await n.escribir('Cuaderno del Pas', 'Cuaderno de prueba');
  await n.escribir('Tu nombre', 'Naturalista Ficticia');
  await n.pulsar('Abrir cuaderno');
  await n.esperar('Registrar observación');
  await foto('c01-inicio-390');
  await foto('c01-inicio-390-entera', { entera: true });

  // --- La seta: cuatro fotos, nota, sin posición ni salida previa -------------------------
  await n.pulsar('Registrar observación');
  await n.esperar('Nueva observación');
  await foto('c02-captura-vacia-390');
  await n.ficheros('input[data-captura=galeria]', [rutas.sombrero, rutas.pie, rutas.laminas, rutas.entorno]);
  await n.escribir('Lo que ves', 'Sombrero pardo, láminas blancas, pie con anillo. Bajo un haya.');
  await n.esperar('Borrador guardado en este aparato');
  acta.ok('caben cuatro fotos en la captura', (await cuenta('.tira-fotos img')) === 4);
  const proporciones = await n.evaluar(`[...document.querySelectorAll('.tira-fotos img')].map((i) => {
    const r = i.getBoundingClientRect();
    return Math.abs(r.width / r.height - i.naturalWidth / i.naturalHeight) < 0.03;
  })`);
  acta.ok('cada foto conserva su proporción', proporciones.every(Boolean), JSON.stringify(proporciones));
  acta.ok('sin posición se dice que se guarda sin ella', await n.hay('se guarda sin ella'));
  await foto('c03-captura-seta-390');
  await foto('c03-captura-seta-390-entera', { entera: true });

  // --- Interrupción: la página se recarga a media captura ----------------------------------
  await n.recargar();
  await n.esperar('Tienes una observación a medias');
  acta.ok('tras recargar se ofrece seguir', await n.hay('4 fotos'));
  await foto('c04-borrador-recuperable-390');
  await n.pulsar('Seguir con ella');
  await n.esperar('Nueva observación');
  await dormir(600);
  acta.ok('el borrador vuelve con sus cuatro fotos', (await cuenta('.tira-fotos img')) === 4);
  acta.ok(
    'y con la nota',
    (await n.evaluar(`document.querySelector('.hoja textarea')?.value ?? ''`)).includes('pie con anillo'),
  );

  // --- Doble toque ---------------------------------------------------------------------------
  await n.pulsar('Guardar', { exacto: true, veces: 2 });
  await n.esperar('Guardado en este aparato');
  await dormir(800);
  acta.ok('dos toques guardan una sola observación', (await cuenta('.linea .entrada')) === 1, `hay ${await cuenta('.linea .entrada')}`);
  acta.ok('con sus cuatro fotos', (await cuenta('.linea .entrada .foto')) === 4);
  acta.ok('la tarjeta dice «Sin posición»', await n.hay('Sin posición'));
  acta.ok('dice que no sale del aparato', await n.hay('Sin cuenta: no sale de aquí'));
  await foto('c05-guardada-sin-posicion-390');
  await n.recargar();
  await n.esperar('Sombrero pardo');
  acta.ok('tras guardar no queda borrador', !(await n.hay('observación a medias')));
  acta.ok('sigue habiendo una sola', (await cuenta('.linea .entrada')) === 1);

  // --- El ave: audio ---------------------------------------------------------------------------
  await n.pulsar('Audio', { exacto: true });
  await n.esperar('Grabando 0:0');
  await dormir(2600);
  acta.ok('la grabación dice su tiempo', /Grabando 0:0[2-9]/.test(await n.texto()));
  await foto('c06-grabando-390');
  await n.pulsar('Grabando');
  await n.esperarQue(`!!document.querySelector('.audio-borrador audio')`, 8000, 'el audio grabado');
  await n.escribir('Lo que ves', 'Canta desde el avellano, no la veo.');
  await foto('c07-captura-ave-390');
  await n.pulsar('Guardar', { exacto: true });
  await n.esperar('Guardado en este aparato');
  await dormir(600);
  acta.ok('la observación con audio está en la salida', (await cuenta('.linea .entrada')) === 2);
  acta.ok('y lleva la marca de sonido', await n.hay('Sonido'));

  // --- Solo texto, sin foto ni lugar -------------------------------------------------------------
  await n.pulsar('Texto', { exacto: true });
  await n.esperar('Nueva observación');
  acta.ok(
    'entrar por texto abre con la nota enfocada',
    await n.evaluar(`document.activeElement?.tagName === 'TEXTAREA'`),
  );
  await n.escribir('Lo que ves', 'Huellas en el barro del camino, sin foto.');
  await n.pulsar('Guardar', { exacto: true });
  await n.esperar('Guardado en este aparato');
  await dormir(600);
  acta.ok('solo texto también es una observación', (await cuenta('.linea .entrada')) === 3);

  // --- Con posición, y eligiendo no guardarla -------------------------------------------------------
  await n.gps(PAS);
  await n.recargar();
  await n.esperar('Huellas en el barro');
  await dormir(2500);
  await n.pulsar('Texto', { exacto: true });
  await n.esperar('±8 m');
  await n.escribir('Lo que ves', 'Planta de hoja lobulada junto al muro.');
  await foto('c08-captura-con-posicion-390');
  await n.pulsar('Guardar', { exacto: true });
  await n.esperar('Guardado en este aparato');
  await dormir(600);
  acta.ok('con arreglo se guarda con su incertidumbre', await n.hay('43.15520, -3.78410 · ±8 m'));

  await n.pulsar('Texto', { exacto: true });
  await n.esperar('±8 m');
  await n.pulsar('No guardar el lugar');
  await n.escribir('Lo que ves', 'Nido; no quiero el lugar apuntado.');
  await n.esperar('se guarda sin posición');
  await n.pulsar('Guardar', { exacto: true });
  await n.esperar('Guardado en este aparato');
  await dormir(600);
  const tarjetas = await n.evaluar(`[...document.querySelectorAll('.linea .entrada')].map((e) => e.innerText)`);
  const nido = tarjetas.find((t) => t.includes('Nido'));
  acta.ok('habiendo arreglo, se puede guardar sin lugar', !!nido && nido.includes('Sin posición'), nido);
  await foto('c09-salida-390');
  await foto('c09-salida-390-entera', { entera: true });

  // --- Tamaños y tema -------------------------------------------------------------------------
  await n.pulsar('Texto', { exacto: true });
  await n.esperar('Nueva observación');
  for (const [ancho, alto] of [[320, 640], [390, 844], [1220, 800]]) {
    await n.tamano(ancho, alto);
    acta.ok(`la captura no desborda a ${ancho} px`, (await n.desborde()) <= 0, `${await n.desborde()} px`);
    await foto(`c10-captura-${ancho}`);
  }
  await n.tamano(390, 844);
  const pequenos = await n.evaluar(`[...document.querySelectorAll('.hoja button, .hoja label.pulgar-boton, .hoja summary')]
    .filter((e) => e.getClientRects().length > 0)
    .map((e) => { const r = e.getBoundingClientRect(); return { t: (e.innerText || e.getAttribute('aria-label') || '').slice(0, 30), w: Math.round(r.width), h: Math.round(r.height) }; })
    .filter((x) => x.h < 44 || x.w < 44)`);
  acta.ok('ningún control de la captura mide menos de 44 px', pequenos.length === 0, JSON.stringify(pequenos));
  const pulgar = await n.evaluar(`[...document.querySelectorAll('.hoja .pulgar-boton')].map((e) => Math.round(e.getBoundingClientRect().height))`);
  acta.ok('los botones del pulgar miden 76 px o más', pulgar.every((h) => h >= 76), JSON.stringify(pulgar));
  await n.tema('dark');
  await foto('c11-captura-oscuro-390');
  await n.tema('light');

  acta.ok('sin errores de consola', n.erroresConsola.length + n.erroresPagina.length === 0, [...n.erroresConsola, ...n.erroresPagina].join(' | ').slice(0, 400));
} catch (e) {
  acta.ok('el recorrido llegó al final', false, e.message.slice(0, 500));
  await foto('c99-donde-se-paro');
} finally {
  await n.cerrar();
}
console.log(`\n${acta.lineas.length - acta.fallos} bien, ${acta.fallos} mal`);
process.exit(acta.fallos === 0 ? 0 : 1);
