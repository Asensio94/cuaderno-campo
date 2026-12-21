// Regresión del detalle en el ordenador (1220 px): la tarde de la seta, con la guía al lado.
//
//   npm run desarrollo -- --host 127.0.0.1 --port 5391 --strictPort
//   node pruebas-navegador/detalle.mjs [carpeta-de-capturas]
//
// Lo que tiene que cumplirse:
//   - una foto se amplía dentro de la aplicación, con teclado, y Escape devuelve el foco;
//   - dos fotos se miran a la vez;
//   - una hipótesis lleva guía y página, motivo, quién y cuándo;
//   - rectificarla no pierde quién propuso qué ni cuándo: el motivo del descarte no pisa el de la
//     propuesta, y el historial enseña los tres actos en orden;
//   - puede quedarse sin identificar, y se dice sin reproche;
//   - en ningún sitio se habla de si se come;
//   - a la salida que nació sola se le pone lugar; a la observación, hora y posición a mano.
import { Acta, Navegador, dormir, sembrarFicheros, URL_APP } from './banco.mjs';

const SALIDA = (process.argv[2] ?? '').replace(/\\/g, '/');
const acta = new Acta();
const rutas = await sembrarFicheros();
const n = await new Navegador({ audio: rutas.audio }).abrir();
const foto = (nombre, opciones) => (SALIDA ? n.captura(`${SALIDA}/${nombre}.png`, opciones) : null);
const cuenta = (selector) => n.evaluar(`document.querySelectorAll(${JSON.stringify(selector)}).length`);
const textoDe = (selector) => n.evaluar(`document.querySelector(${JSON.stringify(selector)})?.innerText ?? ''`);
const pulsarEn = (selector) =>
  n.evaluar(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e) return false; e.click(); return true; })()`);
// Qué foto enseña cada lado, por su número («Foto 2 de 4»): la dirección del objeto no vale, que
// cada lado se hace la suya aunque la foto sea la misma.
const fuentes = () =>
  n.evaluar(`[...document.querySelectorAll('.visor .visor-marco img')].filter((i) => i.getClientRects().length > 0).map((i) => i.alt)`);

try {
  await n.tema('light');
  await n.tamano(1220, 800);
  await n.gps(null);
  await n.ir(URL_APP);
  await n.esperar('Abrir cuaderno');
  await n.escribir('Cuaderno del Pas', 'Cuaderno de prueba');
  await n.escribir('Tu nombre', 'Naturalista Ficticia');
  await n.pulsar('Abrir cuaderno');
  await n.esperar('Registrar observación');

  await n.pulsar('Registrar observación');
  await n.esperar('Nueva observación');
  await n.ficheros('input[data-captura=galeria]', [rutas.sombrero, rutas.pie, rutas.laminas, rutas.entorno]);
  await n.escribir('Lo que ves', 'Sombrero pardo, láminas blancas, pie con anillo. Bajo un haya.');
  await n.esperar('Borrador guardado en este aparato');
  await n.pulsar('Guardar', { exacto: true });
  await n.esperar('Guardado en este aparato');
  await dormir(600);

  // --- La salida que nació sola: se le pone lugar -------------------------------------------
  acta.ok('la salida sin lugar ofrece ponérselo', await n.hay('Poner lugar'));
  await n.pulsar('Poner lugar');
  await n.escribir('Hayedo de', 'Hayedo de prueba');
  await n.pulsar('Guardar lugar');
  await n.esperarQue(`document.querySelector('.barra h1')?.innerText === 'Hayedo de prueba'`, 6000, 'el lugar en el título');
  acta.ok('el lugar queda en el título de la salida', true);

  // --- El detalle ------------------------------------------------------------------------------
  await pulsarEn('.linea .entrada-boton');
  await n.esperar('Identificación');
  acta.ok('sin identificar se dice sin reproche', await n.hay('Sin identificar. Puede quedarse así'));
  await foto('d01-detalle-1220');
  await foto('d01-detalle-1220-entera', { entera: true });

  // --- Visor: ampliar con teclado y volver -----------------------------------------------------
  await n.esperarQue(`document.querySelectorAll('.fotos.grandes button.abrir-foto').length === 4`, 8000, 'las cuatro fotos cargadas');
  await pulsarEn('.fotos.grandes button.abrir-foto');
  await n.esperarQue(`!!document.querySelector('.visor[role=dialog]')`, 6000, 'el visor');
  await n.esperarQue(`document.querySelectorAll('.visor .visor-marco img').length === 1`, 6000, 'la foto en el visor');
  acta.ok('la foto se abre dentro de la aplicación', (await cuenta('.visor .visor-marco img')) === 1);
  const escala = () => n.evaluar(`Number(document.querySelector('.visor .visor-panel')?.dataset.escala ?? 0)`);
  const antes = await escala();
  await n.tecla('+', 'Equal', 187);
  await n.tecla('+', 'Equal', 187);
  await dormir(200);
  acta.ok('la tecla + amplía', (await escala()) > antes, `${antes} → ${await escala()}`);
  await foto('d02-visor-ampliada-1220');
  const primera = (await fuentes())[0];
  await n.tecla('ArrowRight', 'ArrowRight', 39);
  await dormir(300);
  acta.ok('la flecha pasa a la foto siguiente', (await fuentes())[0] !== primera);
  acta.ok('dice cuál es', await n.hay('2 de 4'));

  // --- Dos a la vez ------------------------------------------------------------------------------
  await n.pulsar('Comparar');
  await n.esperarQue(`document.querySelectorAll('.visor .visor-marco img').length === 2`, 6000, 'dos fotos');
  const dos = await fuentes();
  acta.ok('dos fotos distintas a la vez', dos.length === 2 && dos[0] !== dos[1]);
  const lado = await n.evaluar(`(() => { const p = [...document.querySelectorAll('.visor .visor-panel')].map((e) => e.getBoundingClientRect()); return p.length === 2 && p[0].right <= p[1].left + 1 && Math.min(p[0].width, p[1].width) > 400; })()`);
  acta.ok('a 1220 px van lado a lado y con sitio', lado);
  const tapado = await n.evaluar(`(() => { const v = document.querySelector('.visor'); const r = v.getBoundingClientRect(); const puntos = [[r.width / 2, r.height - 30], [r.width / 2, r.height / 2], [r.width - 20, 20], [20, r.height - 10]]; return puntos.filter(([x, y]) => !v.contains(document.elementFromPoint(x, y))).length; })()`);
  acta.ok('nada del detalle asoma por encima del visor', tapado === 0, `${tapado} puntos tapados`);
  const anchoCabecera = await n.evaluar(`Math.round(document.querySelector('.visor-cabecera').getBoundingClientRect().width)`);
  acta.ok('la cabecera del visor ocupa todo el ancho', anchoCabecera >= 1200, `${anchoCabecera} px`);
  await foto('d03-comparar-1220');
  await n.tamano(390, 844);
  await dormir(300);
  acta.ok('comparar no desborda a 390 px', (await n.desborde()) <= 0, `${await n.desborde()} px`);
  await foto('d03-comparar-390');
  await n.tamano(320, 640);
  await dormir(300);
  acta.ok('comparar no desborda a 320 px', (await n.desborde()) <= 0, `${await n.desborde()} px`);
  await n.tamano(1220, 800);
  await n.tecla('Escape', 'Escape', 27);
  await dormir(300);
  acta.ok('Escape cierra el visor y no la observación', (await cuenta('.visor')) === 0 && (await n.hay('Identificación')));
  acta.ok(
    'el foco vuelve a la foto que se abrió',
    await n.evaluar(`document.activeElement?.classList.contains('abrir-foto') ?? false`),
  );

  // --- Hipótesis con guía, página y motivo -----------------------------------------------------
  await n.pulsar('Añadir hipótesis');
  await n.escribir('Mirlo acuático', 'Amanita rubescens');
  await n.escribir('Guía de campo', 'Guía de hongos de prueba, p. 214');
  await n.escribir('Qué caracteres', 'Anillo estriado y carne que enrojece al roce.');
  await foto('d04-hipotesis-formulario-1220');
  await n.pulsar('Guardar como hipótesis');
  await n.esperarQue(`document.querySelectorAll('.hipotesis-fila').length === 1`, 6000, 'la hipótesis');
  let fila = await textoDe('.hipotesis-fila');
  acta.ok('la hipótesis dice quién la propuso', fila.includes('Naturalista Ficticia'), fila);
  acta.ok('y cuándo', /\d{1,2}:\d{2}/.test(fila), fila);
  acta.ok('lleva la guía y la página', fila.includes('p. 214'), fila);
  acta.ok('y el motivo', fila.includes('carne que enrojece'), fila);
  acta.ok('una hipótesis no es una determinación', !(await n.hay('Determinada')) && (await n.hay('Sin aceptar')));

  // --- Días después: rectificar ------------------------------------------------------------------
  await n.pulsar('Descartar');
  await n.escribir('Por qué se descarta', 'La esporada no encaja con la guía.');
  await n.pulsar('Descartar hipótesis');
  await n.esperar('Descartada');
  fila = await textoDe('.hipotesis-fila');
  acta.ok('el descarte lleva su motivo', fila.includes('La esporada no encaja'), fila);
  acta.ok('y no pisa el motivo de la propuesta', fila.includes('carne que enrojece'), fila);
  acta.ok('descartada la única, vuelve a estar sin identificar', await n.hay('Sin identificar. Puede quedarse así'));

  await n.pulsar('Añadir hipótesis');
  await n.escribir('Mirlo acuático', 'Amanita excelsa');
  await n.escribir('Guía de campo', 'Guía de hongos de prueba, p. 216');
  await n.escribir('Qué caracteres', 'Carne que no cambia de color.');
  await n.pulsar('Guardar como hipótesis');
  await n.esperarQue(`document.querySelectorAll('.hipotesis-fila').length === 2`, 6000, 'la segunda hipótesis');

  await n.pulsar('Historial');
  await dormir(200);
  const actos = await n.evaluar(`[...document.querySelectorAll('.historial li')].map((e) => e.innerText)`);
  acta.ok('el historial tiene los tres actos', actos.length === 3, JSON.stringify(actos));
  acta.ok(
    'en orden: propuesta, descarte, propuesta',
    /propuso/.test(actos[0] ?? '') && /descart/.test(actos[1] ?? '') && /propuso/.test(actos[2] ?? ''),
    JSON.stringify(actos),
  );
  acta.ok('cada acto con su fecha y hora', actos.every((a) => /\d{1,2}:\d{2}/.test(a)), JSON.stringify(actos));
  acta.ok('la primera propuesta conserva nombre, página y motivo',
    /rubescens/.test(actos[0] ?? '') && /p\. 214/.test(actos[0] ?? '') && /enrojece/.test(actos[0] ?? ''), actos[0]);
  await foto('d05-hipotesis-historial-1220');
  await foto('d05-hipotesis-historial-1220-entera', { entera: true });

  const todo = (await n.texto()).toLowerCase();
  acta.ok('nada sobre si se come', !/comestib|venenos|tóxic|toxic|se puede comer/.test(todo));

  // --- Hora y posición a mano ---------------------------------------------------------------------
  await n.pulsar('Corregir cuándo y dónde');
  await n.escribir('43,1552', '43,1552');
  await n.escribir('-3,7841', '-3,7841');
  await n.escribir('metros', '150');
  await n.pulsar('Guardar cuándo y dónde');
  await n.esperar('43.15520, -3.78410');
  acta.ok('la posición puesta a mano lleva la incertidumbre que se declaró', await n.hay('±150 m'));
  await n.pulsar('Corregir cuándo y dónde');
  await n.pulsar('Quitar la posición');
  await n.pulsar('Guardar cuándo y dónde');
  await n.esperar('Sin posición');
  acta.ok('y se puede quitar', true);
  await n.pulsar('Corregir cuándo y dónde');
  await n.escribir('Cuándo se vio', '2026-12-20T09:15');
  await n.pulsar('Guardar cuándo y dónde');
  await n.esperar('20 dic, 09:15');
  acta.ok('la hora corregida es la que se lee, en hora de aquí', true);

  // --- Tamaños --------------------------------------------------------------------------------------
  for (const [ancho, alto] of [[320, 640], [390, 844], [1220, 800]]) {
    await n.tamano(ancho, alto);
    await dormir(250);
    acta.ok(`el detalle no desborda a ${ancho} px`, (await n.desborde()) <= 0, `${await n.desborde()} px`);
    await foto(`d06-detalle-${ancho}`, { entera: true });
  }
  await n.tamano(390, 844);
  const pequenos = await n.evaluar(`[...document.querySelectorAll('.hoja button, .hoja summary')]
    .filter((e) => e.getClientRects().length > 0)
    .map((e) => ({ t: (e.innerText || e.getAttribute('aria-label') || '').trim().slice(0, 30), h: Math.round(e.getBoundingClientRect().height) }))
    .filter((e) => e.h < 44)`);
  acta.ok('ningún control del detalle mide menos de 44 px', pequenos.length === 0, JSON.stringify(pequenos));
  await n.tema('dark');
  await dormir(200);
  await foto('d07-detalle-oscuro-390', { entera: true });
  await n.tema('light');

  acta.ok('sin errores de consola', n.erroresConsola.length + n.erroresPagina.length === 0, [...n.erroresConsola, ...n.erroresPagina].join(' | ').slice(0, 400));
} catch (e) {
  acta.ok('el recorrido llegó al final', false, e.message.slice(0, 500));
  await foto('d99-donde-se-paro');
} finally {
  await n.cerrar();
}
console.log(`\n${acta.lineas.length - acta.fallos} bien, ${acta.fallos} mal`);
process.exit(acta.fallos === 0 ? 0 : 1);
