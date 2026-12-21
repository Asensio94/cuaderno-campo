// Regresión de la libreta: hojear y buscar en el cuaderno entero, en el ordenador y en el móvil.
//
//   npm run desarrollo -- --host 127.0.0.1 --port 5391 --strictPort
//   node pruebas-navegador/libreta.mjs [carpeta-de-capturas]
//
// Lo que tiene que cumplirse:
//   - vacía, la libreta ofrece apuntar y no un callejón;
//   - las observaciones salen por salida, con fecha, lugar y portada;
//   - se busca por texto sin tildes; los filtros se combinan; sin resultados se ofrece quitarlos;
//   - a 1220 px la lista y el detalle se ven a la vez, y al cerrar el detalle la búsqueda sigue;
//   - los filtros sobreviven a salir de la libreta y volver;
//   - se dice si el cuaderno sale o no de este aparato;
//   - no desborda a 390 ni a 320 px y los controles miden 44 px o más.
import { Acta, Navegador, dormir, sembrarFicheros, URL_APP } from './banco.mjs';

const SALIDA = (process.argv[2] ?? '').replace(/\\/g, '/');
const acta = new Acta();
const rutas = await sembrarFicheros();
const n = await new Navegador({ audio: rutas.audio }).abrir();
const foto = (nombre, opciones) => (SALIDA ? n.captura(`${SALIDA}/${nombre}.png`, opciones) : null);
const cuenta = (selector) => n.evaluar(`document.querySelectorAll(${JSON.stringify(selector)}).length`);
const filas = () => cuenta('.libreta-fila');
const esperarFilas = (k) => n.esperarQue(`document.querySelectorAll('.libreta-fila').length === ${k}`, 6000, `${k} filas en la libreta`);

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

  // --- Vacía --------------------------------------------------------------------------------
  await n.pulsar('Hojear y buscar');
  await n.esperar('Todavía no hay nada apuntado');
  acta.ok('vacía, ofrece apuntar', (await cuenta('.libreta .vacio button')) >= 1);
  acta.ok('dice que no sale del aparato', await n.hay('Solo en este aparato'));
  await foto('l01-libreta-vacia-1220');
  await n.pulsar('Volver');
  await n.esperar('Registrar observación');

  // --- Dos salidas, tres observaciones ----------------------------------------------------------
  await n.pulsar('Registrar observación');
  await n.esperar('Nueva observación');
  await n.ficheros('input[data-captura=galeria]', [rutas.sombrero, rutas.pie, rutas.laminas, rutas.entorno]);
  await n.escribir('Lo que ves', 'Sombrero pardo, láminas blancas, pie con anillo. Bajo un haya.');
  await n.esperar('Borrador guardado en este aparato');
  await n.pulsar('Guardar', { exacto: true });
  await n.esperar('Guardado en este aparato');
  await n.pulsar('Poner lugar');
  await n.escribir('Hayedo de', 'Hayedo de prueba');
  await n.pulsar('Guardar lugar');
  await dormir(500);
  await n.pulsar('Cerrar salida');
  await n.pulsar('Cerrar salida', { exacto: true });
  await n.esperar('Hojear y buscar');

  await n.pulsar('Registrar observación');
  await n.esperar('Nueva observación');
  await n.escribir('Lo que ves', 'Huellas en el barro del camino, sin foto.');
  await n.pulsar('Guardar', { exacto: true });
  await n.esperar('Guardado en este aparato');
  await n.pulsar('Audio', { exacto: true });
  await n.esperar('Grabando 0:0');
  await dormir(1500);
  await n.pulsar('Grabando');
  await n.esperarQue(`!!document.querySelector('.audio-borrador audio')`, 8000, 'el audio grabado');
  await n.escribir('Lo que ves', 'Canta desde el avellano, no la veo.');
  await n.pulsar('Guardar', { exacto: true });
  await n.esperar('Guardado en este aparato');
  await n.pulsar('Poner lugar');
  await n.escribir('Hayedo de', 'Río de prueba');
  await n.pulsar('Guardar lugar');
  await dormir(500);
  await n.pulsar('Volver');
  await n.esperar('Hojear y buscar');
  acta.ok('el inicio dice cuánto hay en la libreta', await n.hay('3 observaciones en 2 salidas'));

  // --- Hojear -------------------------------------------------------------------------------------
  await n.pulsar('Hojear y buscar');
  await esperarFilas(3);
  acta.ok('las tres observaciones, de las dos salidas', (await cuenta('.libreta-salida')) === 2);
  const cabeceras = await n.evaluar(`[...document.querySelectorAll('.libreta-salida')].map((e) => e.innerText)`);
  acta.ok('cada salida con su lugar', cabeceras.some((c) => c.includes('Hayedo de prueba')) && cabeceras.some((c) => c.includes('Río de prueba')), JSON.stringify(cabeceras));
  acta.ok('y su fecha', cabeceras.every((c) => /\d{1,2} \p{L}{3}/u.test(c)), JSON.stringify(cabeceras));
  await n.esperarQue(`document.querySelectorAll('.libreta-salida img').length >= 1`, 6000, 'la portada');
  acta.ok('la salida con fotos tiene portada', (await cuenta('.libreta-salida img')) === 1);
  await foto('l02-libreta-1220');

  // --- Buscar y filtrar -----------------------------------------------------------------------------
  await n.escribir('Buscar en la libreta', 'laminas');
  await esperarFilas(1);
  acta.ok('«laminas» encuentra «láminas»', await n.hay('1 de 3'));
  await n.escribir('Buscar en la libreta', 'rio');
  await esperarFilas(2);
  acta.ok('el lugar también se busca', true);
  await n.pulsar('Con audio', { exacto: true });
  await esperarFilas(1);
  acta.ok('texto y medio se combinan', await n.hay('Canta desde el avellano'));
  await foto('l03-libreta-filtrada-1220');
  await n.escribir('Buscar en la libreta', 'zzzz');
  await esperarFilas(0);
  acta.ok('sin resultados se dice y se ofrece salir', (await n.hay('Nada con estos filtros')) && (await cuenta('.libreta .vacio button')) >= 1);
  await n.pulsar('Quitar filtros');
  await esperarFilas(3);
  acta.ok('quitar filtros devuelve todo', (await n.evaluar(`document.querySelector('input[aria-label="Buscar en la libreta"]').value`)) === '');

  // --- Lista y detalle a la vez; la búsqueda se conserva -------------------------------------------
  await n.pulsar('Sin identificar', { exacto: true });
  await n.pulsar('Con foto', { exacto: true });
  await esperarFilas(1);
  await n.evaluar(`document.querySelector('.libreta-fila').click()`);
  await n.esperar('Identificación');
  const lado = await n.evaluar(`(() => { const l = document.querySelector('.libreta-fila').getBoundingClientRect(); const d = document.querySelector('.hoja.detalle').getBoundingClientRect(); const encima = document.elementFromPoint(l.left + 20, l.top + 10); return l.right <= d.left + 1 && d.width >= 600 && !!encima?.closest('.libreta-fila'); })()`);
  acta.ok('a 1220 px la lista sigue a la vista junto al detalle', lado);
  acta.ok('la fila abierta queda marcada', (await cuenta('.libreta-fila[aria-current=true]')) === 1);
  await foto('l04-libreta-con-detalle-1220');
  await n.tecla('Escape', 'Escape', 27);
  await dormir(400);
  acta.ok('al cerrar el detalle se sigue en la libreta', (await n.hay('1 de 3')) && (await filas()) === 1);
  acta.ok('con los filtros puestos', (await cuenta('.libreta-chips button[aria-pressed=true]')) === 2);
  await n.pulsar('Volver');
  await n.esperar('Registrar observación');
  await n.pulsar('Hojear y buscar');
  await esperarFilas(1);
  acta.ok('salir y volver conserva la búsqueda', (await cuenta('.libreta-chips button[aria-pressed=true]')) === 2);

  // --- Más filtros: lugar -------------------------------------------------------------------------
  await n.pulsar('Quitar filtros');
  await esperarFilas(3);
  await n.pulsar('Más filtros');
  await n.evaluar(`(() => { const s = document.querySelector('select[aria-label="Lugar"]'); const o = [...s.options].find((x) => x.textContent.includes('Hayedo')); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, o.value); s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await esperarFilas(1);
  acta.ok('por lugar', await n.hay('Sombrero pardo'));
  await n.pulsar('Abrir salida');
  await n.esperarQue(`document.querySelector('.barra h1')?.innerText === 'Hayedo de prueba'`, 6000, 'la salida abierta desde la libreta');
  acta.ok('desde la libreta se abre la salida entera', true);
  await n.pulsar('Volver');
  await esperarFilas(1);
  acta.ok('y «Volver» regresa a la libreta, con su filtro', await n.hay('1 de 3'));

  // --- Móvil -----------------------------------------------------------------------------------------
  for (const [ancho, alto] of [[390, 844], [320, 640]]) {
    await n.tamano(ancho, alto);
    await dormir(300);
    acta.ok(`la libreta no desborda a ${ancho} px`, (await n.desborde()) <= 0, `${await n.desborde()} px`);
    await foto(`l05-libreta-${ancho}`, { entera: true });
  }
  await n.tamano(390, 844);
  const pequenos = await n.evaluar(`[...document.querySelectorAll('.libreta button, .libreta summary, .libreta input, .libreta select')]
    .filter((e) => e.getClientRects().length > 0)
    .map((e) => ({ t: (e.innerText || e.getAttribute('aria-label') || e.placeholder || '').trim().slice(0, 30), h: Math.round(e.getBoundingClientRect().height) }))
    .filter((e) => e.h < 44)`);
  acta.ok('ningún control de la libreta mide menos de 44 px', pequenos.length === 0, JSON.stringify(pequenos));
  await n.tema('dark');
  await dormir(200);
  await foto('l06-libreta-oscuro-390', { entera: true });
  await n.tema('light');

  acta.ok('sin errores de consola', n.erroresConsola.length + n.erroresPagina.length === 0, [...n.erroresConsola, ...n.erroresPagina].join(' | ').slice(0, 400));
} catch (e) {
  acta.ok('el recorrido llegó al final', false, e.message.slice(0, 500));
  await foto('l99-donde-se-paro');
} finally {
  await n.cerrar();
}
console.log(`\n${acta.lineas.length - acta.fallos} bien, ${acta.fallos} mal`);
process.exit(acta.fallos === 0 ? 0 : 1);
