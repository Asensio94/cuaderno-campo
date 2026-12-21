// Regresión del modo de sol (propuesta reversible: se activa a mano y se quita igual).
//
//   node pruebas-navegador/sol.mjs [carpeta-de-capturas]
//
// Lo que tiene que cumplirse:
//   - se pone y se quita desde el inicio, con un botón que dice lo que hace;
//   - negro sobre blanco aunque el aparato esté en oscuro;
//   - sobrevive a recargar (es del aparato, no de la sesión) y no toca el cuaderno;
//   - los textos secundarios y los divisores también suben de contraste;
//   - nada se desborda a 320 px.
import { Acta, Navegador, dormir, sembrarFicheros, URL_APP } from './banco.mjs';

const SALIDA = (process.argv[2] ?? '').replace(/\\/g, '/');
const acta = new Acta();
const rutas = await sembrarFicheros();
const n = await new Navegador().abrir();
const foto = (nombre, opciones) => (SALIDA ? n.captura(`${SALIDA}/${nombre}.png`, opciones) : null);
/** Luminancia relativa y razón de contraste de WCAG, de dos colores `rgb(r, g, b)`. */
const CONTRASTE = `((a, b) => { const l = (c) => { const [r, g, bl] = c.match(/[\\d.]+/g).slice(0, 3).map((v) => { v = v / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * bl; }; const [x, y] = [l(a), l(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); })`;
const colores = () =>
  n.evaluar(`(() => { const b = getComputedStyle(document.body); const t = document.querySelector('.tenue'); const c = ${CONTRASTE};
    const prueba = document.createElement('div'); prueba.style.cssText = 'color: var(--linea)'; document.body.append(prueba); const linea = getComputedStyle(prueba).color; prueba.remove();
    return { fondo: b.backgroundColor, tinta: b.color, tenue: t ? c(getComputedStyle(t).color, b.backgroundColor) : null, linea: c(linea, b.backgroundColor), clase: document.documentElement.classList.contains('sol') }; })()`);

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
  await n.pulsar('Registrar observación');
  await n.esperar('Nueva observación');
  await n.ficheros('input[data-captura=galeria]', [rutas.sombrero, rutas.pie]);
  await n.escribir('Lo que ves', 'Sombrero pardo, láminas blancas, pie con anillo.');
  await n.esperar('Borrador guardado en este aparato');
  await n.pulsar('Guardar', { exacto: true });
  await n.esperar('Guardado en este aparato');
  await n.pulsar('Volver');
  await n.esperar('Hojear y buscar');
  const antes = await n.evaluar(`document.querySelectorAll('.linea .entrada, .salida-tarjeta').length`);

  acta.ok('el inicio ofrece el modo de sol', await n.hay('Modo de sol'));
  await n.pulsar('Modo de sol');
  await dormir(300);
  let c = await colores();
  acta.ok('negro sobre blanco', c.clase && c.fondo === 'rgb(255, 255, 255)' && c.tinta === 'rgb(0, 0, 0)', JSON.stringify(c));
  acta.ok('el texto secundario pasa de 7:1', c.tenue === null || c.tenue >= 7, String(c.tenue));
  acta.ok('los divisores pasan de 3:1', c.linea >= 3, String(c.linea));
  acta.ok('el botón dice que está puesto', await n.evaluar(`[...document.querySelectorAll('button')].some((b) => /sol/i.test(b.innerText) && b.getAttribute('aria-pressed') === 'true')`));
  await foto('m01-sol-inicio-390', { entera: true });

  await n.tema('dark');
  await dormir(300);
  c = await colores();
  acta.ok('con el aparato en oscuro, el sol sigue mandando', c.fondo === 'rgb(255, 255, 255)' && c.tinta === 'rgb(0, 0, 0)', JSON.stringify(c));
  await n.recargar();
  // Con una salida abierta, la aplicación vuelve a ella: es donde se estaba.
  await n.esperar('Sombrero pardo', 20000);
  if (!(await n.hay('Hojear y buscar'))) await n.pulsar('Volver');
  await n.esperar('Hojear y buscar');
  c = await colores();
  acta.ok('sobrevive a recargar', c.clase && c.fondo === 'rgb(255, 255, 255)', JSON.stringify(c));
  acta.ok('y no toca el cuaderno', (await n.evaluar(`document.querySelectorAll('.linea .entrada, .salida-tarjeta').length`)) === antes);

  await n.tema('light');
  await n.pulsar('Registrar observación');
  await n.esperar('Nueva observación');
  await foto('m02-sol-captura-390');
  for (const ancho of [320, 390]) {
    await n.tamano(ancho, 844);
    acta.ok(`la captura al sol no se desborda a ${ancho} px`, (await n.desborde()) <= 0, String(await n.desborde()));
  }
  await n.tecla('Escape', 'Escape', 27);
  await dormir(300);
  if (!(await n.hay('Hojear y buscar'))) await n.pulsar('Volver');
  await n.esperar('Hojear y buscar');
  await n.evaluar(`[...document.querySelectorAll('.linea .entrada-boton, .libreta-fila')][0]?.click()`);
  if (!(await n.hay('Identificación'))) {
    await n.pulsar('Hojear y buscar');
    await n.esperarQue(`document.querySelectorAll('.libreta-fila').length >= 1`, 8000, 'la libreta');
    await n.evaluar(`document.querySelector('.libreta-fila').click()`);
  }
  await n.esperar('Identificación');
  await foto('m03-sol-detalle-390', { entera: true });
  await n.tecla('Escape', 'Escape', 27);
  await dormir(300);
  while (!(await n.hay('Modo de sol'))) await n.pulsar('Volver');

  await n.pulsar('Modo de sol');
  await dormir(300);
  c = await colores();
  acta.ok('se quita igual que se pone', !c.clase && c.fondo !== 'rgb(255, 255, 255)', JSON.stringify(c));
  await n.tema('dark');
  await dormir(300);
  c = await colores();
  acta.ok('y el tema oscuro vuelve a mandar', c.tinta !== 'rgb(0, 0, 0)' && c.tenue >= 4.5, JSON.stringify(c));
  await foto('m04-oscuro-inicio-390', { entera: true });
  acta.ok('sin errores de página', n.erroresPagina.length === 0, n.erroresPagina.join(' | ').slice(0, 300));
} catch (e) {
  acta.ok('el recorrido llegó al final', false, e.message.slice(0, 500));
  await foto('m99-donde-se-paro');
} finally {
  await n.cerrar();
}
console.log(`\n${acta.lineas.length - acta.fallos} bien, ${acta.fallos} mal`);
process.exit(acta.fallos === 0 ? 0 : 1);
