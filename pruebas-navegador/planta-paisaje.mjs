// Regresión de los recorridos de la planta y de la nota de paisaje.
//
//   node pruebas-navegador/planta-paisaje.mjs [carpeta-de-capturas]
//
// La planta: fotos, nota, una hipótesis escrita a mano (el árbol local es de aves: el nombre entra
// como texto, sin que la aplicación lo dé por bueno) y se encuentra después por ese nombre.
// La nota de paisaje: no es una observación, no pide especie ni foto, y por la tarde se encuentra
// en la libreta buscando una palabra suya, con su salida y su hora, sin contarse como observación.
import { Acta, Navegador, dormir, sembrarFicheros, URL_APP } from './banco.mjs';

const SALIDA = (process.argv[2] ?? '').replace(/\\/g, '/');
const acta = new Acta();
const rutas = await sembrarFicheros();
const n = await new Navegador().abrir();
const foto = (nombre, opciones) => (SALIDA ? n.captura(`${SALIDA}/${nombre}.png`, opciones) : null);
const cuenta = (selector) => n.evaluar(`document.querySelectorAll(${JSON.stringify(selector)}).length`);
const buscar = async (texto) => {
  await n.escribir('Buscar en la libreta', texto);
  await dormir(500);
};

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

  // --- La planta ------------------------------------------------------------------------------
  await n.pulsar('Registrar observación');
  await n.esperar('Nueva observación');
  await n.ficheros('input[data-captura=galeria]', [rutas.laminas, rutas.entorno]);
  await n.escribir('Lo que ves', 'Hoja lobulada, bellota con pedúnculo largo. En el borde del prado.');
  await n.esperar('Borrador guardado en este aparato');
  await n.pulsar('Guardar', { exacto: true });
  await n.esperar('Guardado en este aparato');
  await n.evaluar(`[...document.querySelectorAll('.linea .entrada-boton')].find((e) => e.innerText.includes('bellota')).click()`);
  await n.esperar('Identificación');
  await n.pulsar('Añadir hipótesis');
  await n.escribir('Mirlo acuático', 'Quercus robur');
  await n.escribir('Guía de campo', 'Flora de prueba, p. 88');
  await n.escribir('Qué caracteres', 'Pedúnculo largo y hoja casi sin pecíolo.');
  await n.pulsar('Guardar como hipótesis');
  await n.esperarQue(`document.querySelectorAll('.hipotesis-fila').length === 1`, 6000, 'la hipótesis de la planta');
  const fila = await n.evaluar(`document.querySelector('.hipotesis-fila').innerText`);
  acta.ok('la planta admite una hipótesis escrita a mano, sin aceptar', /Quercus robur/.test(fila) && /sin aceptar/i.test(fila), fila);
  acta.ok('con su guía y su motivo', /p\. 88/.test(fila) && /Pedúnculo/.test(fila), fila);
  const hoja = await n.texto();
  acta.ok('sin consejos de uso ni de consumo', !/comestible|se puede comer|t[oó]xic|venenos|medicinal/i.test(hoja.replace(/no dice si algo se puede comer[^.]*\./i, '')));
  await n.tecla('Escape', 'Escape', 27);
  await dormir(400);

  // --- La nota de paisaje -----------------------------------------------------------------------
  await n.pulsar('Nota de paisaje');
  await n.esperar('Guardar nota');
  const pide = await n.texto();
  acta.ok('la nota no pide especie ni foto', !/Qué crees que es|Añadir fotos/.test(pide.split('Guardar nota')[0].split('Nota de paisaje').pop() ?? ''));
  await n.evaluar(`(() => { const t = [...document.querySelectorAll('textarea')].filter((e) => e.getClientRects().length).pop(); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(t, 'Niebla en el fondo del valle; el hayedo con la hojarasca empapada y el río crecido.'); t.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await n.pulsar('Guardar nota');
  await n.esperar('Niebla en el fondo del valle');
  acta.ok('la nota queda en la salida', true);
  await foto('n01-salida-con-nota-390', { entera: true });
  await n.pulsar('Volver');
  await n.esperar('Hojear y buscar');

  // --- Por la tarde, en el ordenador ------------------------------------------------------------
  await n.tamano(1220, 800);
  await n.pulsar('Hojear y buscar');
  await n.esperarQue(`document.querySelectorAll('.libreta-fila').length >= 1`, 8000, 'la libreta');
  acta.ok('la libreta enseña la nota junto a la observación', (await cuenta('.libreta-fila')) === 2 && (await cuenta('.libreta-fila.nota')) === 1, `${await cuenta('.libreta-fila')} filas, ${await cuenta('.libreta-fila.nota')} notas`);
  acta.ok('y no la cuenta como observación', /1 observación/.test(await n.evaluar(`document.querySelector('.libreta-cuenta').innerText`)), await n.evaluar(`document.querySelector('.libreta-cuenta').innerText`));
  await buscar('hojarasca');
  acta.ok('buscando una palabra suya sale la nota', (await cuenta('.libreta-fila')) === 1 && (await cuenta('.libreta-fila.nota')) === 1, String(await cuenta('.libreta-fila')));
  const notaTexto = await n.evaluar(`document.querySelector('.libreta-fila.nota')?.innerText ?? ''`);
  acta.ok('dice que es una nota de paisaje y a qué hora', /nota de paisaje/i.test(notaTexto) && /\d{1,2}:\d{2}/.test(notaTexto), notaTexto);
  await foto('n02-libreta-nota-1220');
  await buscar('quercus');
  acta.ok('y buscando el nombre propuesto sale la planta', (await cuenta('.libreta-fila')) === 1 && (await cuenta('.libreta-fila.nota')) === 0);
  await buscar('');
  await n.pulsar('Sin identificar', { exacto: true });
  await dormir(400);
  acta.ok('«Sin identificar» no trae notas: no son algo que identificar', (await cuenta('.libreta-fila.nota')) === 0 && (await cuenta('.libreta-fila')) === 1, String(await cuenta('.libreta-fila')));
  await n.pulsar('Sin identificar', { exacto: true });
  await dormir(300);
  await n.evaluar(`document.querySelector('.libreta-fila.nota').click()`);
  await n.esperar('Nota de paisaje');
  await dormir(500);
  acta.ok('al tocarla se abre su salida, con la nota', (await n.hay('Niebla en el fondo del valle')) && (await cuenta('.libreta-fila')) === 0);
  await n.pulsar('Volver');
  await n.esperarQue(`document.querySelectorAll('.libreta-fila').length === 2`, 6000, 'la vuelta a la libreta');
  acta.ok('y «Volver» regresa a la libreta', true);
  for (const ancho of [320, 390]) {
    await n.tamano(ancho, 844);
    acta.ok(`la libreta con notas no se desborda a ${ancho} px`, (await n.desborde()) <= 0, String(await n.desborde()));
  }
  await foto('n03-libreta-nota-390', { entera: true });
  acta.ok('sin errores de página', n.erroresPagina.length === 0, n.erroresPagina.join(' | ').slice(0, 300));
} catch (e) {
  acta.ok('el recorrido llegó al final', false, e.message.slice(0, 600));
  await foto('n99-donde-se-paro');
} finally {
  await n.cerrar();
}
console.log(`\n${acta.lineas.length - acta.fallos} bien, ${acta.fallos} mal`);
process.exit(acta.fallos === 0 ? 0 : 1);
