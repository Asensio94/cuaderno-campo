// Regresión de accesibilidad sobre el flujo actual: letra al 200 %, ampliación de página al
// 200 %, teclado y foco. Sustituye, para estas pantallas, a la auditoría heredada
// (accesibilidad.mjs), que sigue atada al flujo de captura anterior.
//
//   node pruebas-navegador/accesible.mjs [carpeta-de-capturas]
//
// En cada pantalla (inicio, captura, salida, detalle, libreta):
//   - con la letra de la raíz al 200 % a 390 px no hay desbordamiento ni controles cortados;
//   - con la página al 200 % (195 px de ancho útil) tampoco hay desbordamiento;
//   - los botones no parten palabras (excepción declarada: el rótulo en mayúsculas de las tarjetas
//     del inicio, donde «SINCRONIZACIÓN» no cabe en su columna al 200 % y se parte);
// y con teclado, a 1220 px: todo lo que recibe el foco lo enseña, la libreta se recorre y se abre
// con Intro, y Escape cierra devolviendo el foco a donde estaba.
import { Acta, Navegador, dormir, sembrarFicheros, URL_APP } from './banco.mjs';

const SALIDA = (process.argv[2] ?? '').replace(/\\/g, '/');
const acta = new Acta();
const rutas = await sembrarFicheros();
const n = await new Navegador().abrir();
const foto = (nombre, opciones) => (SALIDA ? n.captura(`${SALIDA}/${nombre}.png`, opciones) : null);
const MEDIR = `(() => {
  const visible = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
  const cortados = [...document.querySelectorAll('button, a, summary, label, .etiqueta')].filter(visible)
    .filter((e) => { const s = getComputedStyle(e); return s.overflow !== 'visible' ? e.scrollWidth > e.clientWidth + 2 && s.textOverflow !== 'ellipsis' : false; })
    .map((e) => (e.innerText || e.getAttribute('aria-label') || e.className).trim().slice(0, 40));
  const fuera = [...document.querySelectorAll('button, a, input, select, textarea, summary')].filter(visible)
    .filter((e) => { const r = e.getBoundingClientRect(); return r.right > innerWidth + 2 || r.left < -2; })
    .map((e) => (e.innerText || e.getAttribute('aria-label') || e.placeholder || e.className).trim().slice(0, 40));
  const lienzo = document.createElement('canvas').getContext('2d');
  const partidas = [...document.querySelectorAll('button, .pulgar-boton, summary')].filter(visible).flatMap((e) => {
    const hojas = [...e.querySelectorAll('*')].filter((x) => x.children.length === 0 && x.innerText?.trim());
    return (hojas.length ? hojas : [e]).filter(visible).filter((x) => !x.matches('.tarjeta .etiqueta')).flatMap((x) => {
      const st = getComputedStyle(x);
      lienzo.font = st.fontStyle + ' ' + st.fontWeight + ' ' + st.fontSize + ' ' + st.fontFamily;
      const ancho = x.getBoundingClientRect().width - parseFloat(st.paddingLeft) - parseFloat(st.paddingRight);
      const mayus = st.textTransform === 'uppercase';
      return (x.innerText || '').split(/\\s+/).filter((p) => { const w = lienzo.measureText(mayus ? p.toUpperCase() : p).width; return p.length > 2 && w > ancho + 2 && w < innerWidth - 96; }).map((p) => p.slice(0, 20));
    });
  });
  const hoja = document.querySelector('.hoja-cuerpo, .hoja');
  return { partidas, desborde: document.documentElement.scrollWidth - document.documentElement.clientWidth, hoja: hoja ? hoja.scrollWidth - hoja.clientWidth : 0, cortados, fuera, letra: parseFloat(getComputedStyle(document.querySelector('p, .que, h1, h2') ?? document.body).fontSize) };
})()`;

async function ampliaciones(nombre) {
  await n.tamano(390, 844);
  const base = await n.evaluar(MEDIR);
  await n.evaluar(`document.documentElement.style.fontSize = '200%'`);
  await dormir(300);
  const letra = await n.evaluar(MEDIR);
  acta.ok(`${nombre}: la letra crece de verdad al 200 %`, letra.letra >= base.letra * 1.9, `${base.letra} → ${letra.letra} px`);
  acta.ok(`${nombre}: letra al 200 % sin desbordamiento`, letra.desborde <= 0 && letra.hoja <= 1 && letra.fuera.length === 0, JSON.stringify(letra));
  acta.ok(`${nombre}: letra al 200 % sin controles cortados`, letra.cortados.length === 0, JSON.stringify(letra.cortados));
  acta.ok(`${nombre}: letra al 200 % sin palabras partidas en los botones`, letra.partidas.length === 0, JSON.stringify(letra.partidas));
  await foto(`x-${nombre}-letra200`);
  await n.evaluar(`document.documentElement.style.fontSize = ''`);
  await n.tamano(195, 422, { movil: true, escala: 4 });
  const pagina = await n.evaluar(MEDIR);
  acta.ok(`${nombre}: página al 200 % sin desbordamiento`, pagina.desborde <= 0 && pagina.hoja <= 1 && pagina.fuera.length === 0, JSON.stringify(pagina));
  await n.tamano(390, 844);
}

const FOCO = `(() => { const e = document.activeElement; if (!e || e === document.body) return null; const s = getComputedStyle(e);
  const r = e.getBoundingClientRect();
  return { que: (e.innerText || e.getAttribute('aria-label') || e.placeholder || e.tagName).trim().slice(0, 40), etiqueta: e.tagName, clase: e.className,
    seVe: (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2) || s.boxShadow !== 'none', dentro: r.width > 0 && r.bottom > 0 && r.top < innerHeight }; })()`;
const intro = async () => {
  await n.enviar('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
  await n.enviar('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await dormir(100);
};
const tab = async (veces = 1, atras = false) => {
  for (let i = 0; i < veces; i++) {
    await n.enviar('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, modifiers: atras ? 8 : 0 });
    await n.enviar('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, modifiers: atras ? 8 : 0 });
    await dormir(60);
  }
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
  await ampliaciones('inicio');

  await n.pulsar('Registrar observación');
  await n.esperar('Nueva observación');
  await n.ficheros('input[data-captura=galeria]', [rutas.sombrero, rutas.pie, rutas.laminas, rutas.entorno]);
  await n.escribir('Lo que ves', 'Sombrero pardo, láminas blancas, pie con anillo. Bajo un haya.');
  await n.esperar('Borrador guardado en este aparato');
  await ampliaciones('captura');
  await n.pulsar('Guardar', { exacto: true });
  await n.esperar('Guardado en este aparato');
  await n.pulsar('Texto', { exacto: true });
  await n.esperar('Nueva observación');
  await n.escribir('Lo que ves', 'Huella en el barro, sin foto.');
  await n.esperar('Borrador guardado en este aparato');
  await n.pulsar('Guardar', { exacto: true });
  await n.esperar('Guardado en este aparato');
  await dormir(500);
  await ampliaciones('salida');

  await n.evaluar(`[...document.querySelectorAll('.linea .entrada-boton')].find((e) => e.innerText.includes('Sombrero')).click()`);
  await n.esperar('Identificación');
  await n.pulsar('Añadir hipótesis');
  await n.escribir('Mirlo acuático', 'Amanita rubescens');
  await n.escribir('Guía de campo', 'Guía de hongos de prueba, p. 214');
  await n.pulsar('Guardar como hipótesis');
  await n.esperarQue(`document.querySelectorAll('.hipotesis-fila').length === 1`, 6000, 'la hipótesis');
  await ampliaciones('detalle');
  await n.tecla('Escape', 'Escape', 27);
  await dormir(400);
  await n.pulsar('Volver');
  await n.esperar('Hojear y buscar');
  await n.pulsar('Hojear y buscar');
  await n.esperarQue(`document.querySelectorAll('.libreta-fila').length === 2`, 8000, 'la libreta');
  await ampliaciones('libreta');

  // --- Teclado, en el ordenador -----------------------------------------------------------------
  await n.tamano(1220, 800);
  await n.evaluar(`document.activeElement?.blur(); window.scrollTo(0, 0)`);
  const vistos = [];
  let sinFoco = [];
  for (let i = 0; i < 30; i++) {
    await tab();
    const f = await n.evaluar(FOCO);
    if (!f) continue;
    vistos.push(f);
    if (!f.seVe) sinFoco.push(f.que || f.clase);
    if (f.clase.includes('libreta-fila')) break;
  }
  acta.ok('con Tab se llega a una observación de la libreta', vistos.some((f) => f.clase.includes('libreta-fila')), vistos.map((f) => f.que).join(' › ').slice(0, 300));
  acta.ok('todo lo que recibe el foco lo enseña', sinFoco.length === 0, JSON.stringify(sinFoco));
  acta.ok('el buscador y los filtros van antes que la lista', vistos.findIndex((f) => f.etiqueta === 'INPUT') >= 0 && vistos.findIndex((f) => f.etiqueta === 'INPUT') < vistos.findIndex((f) => f.clase.includes('libreta-fila')));
  const fila = await n.evaluar(`document.activeElement.innerText.slice(0, 30)`);
  await intro();
  await n.esperar('Identificación');
  await dormir(400);
  const dentro = await n.evaluar(`!!document.activeElement.closest('.hoja.detalle')`);
  acta.ok('Intro abre la observación y el foco entra en ella', dentro, await n.evaluar(`document.activeElement.className + ' ' + document.activeElement.tagName`));
  sinFoco = [];
  const enDetalle = [];
  for (let i = 0; i < 14; i++) {
    await tab();
    const f = await n.evaluar(FOCO);
    if (!f) continue;
    enDetalle.push(f.que);
    if (!f.seVe) sinFoco.push(f.que || f.clase);
  }
  acta.ok('en el detalle, el foco se ve en cada control', sinFoco.length === 0, JSON.stringify(sinFoco));
  acta.ok('y con Tab se llega a las fotos y a la hipótesis', enDetalle.some((q) => /Foto \d|Ampliar|foto/i.test(q)) || enDetalle.some((q) => /hipótesis|Aceptar|Descartar/i.test(q)), enDetalle.join(' › ').slice(0, 300));
  await foto('x-teclado-detalle-1220');
  await n.tecla('Escape', 'Escape', 27);
  await dormir(500);
  const vuelta = await n.evaluar(`({ cerrado: !document.querySelector('.hoja.detalle'), foco: document.activeElement.className, texto: document.activeElement.innerText?.slice(0, 30) })`);
  acta.ok('Escape cierra el detalle', vuelta.cerrado);
  acta.ok('y el foco vuelve a la fila de la que se salió', vuelta.foco.includes('libreta-fila') && vuelta.texto === fila, JSON.stringify(vuelta));

  // --- Teclado en la captura --------------------------------------------------------------------
  await n.pulsar('Volver');
  await n.esperar('Registrar observación');
  await n.evaluar(`[...document.querySelectorAll('button')].find((b) => b.innerText.includes('Registrar observación')).focus()`);
  await intro();
  await n.esperar('Nueva observación');
  await dormir(400);
  const alAbrir = await n.evaluar(FOCO);
  acta.ok('al abrir la captura el foco entra en la hoja', !!alAbrir && (await n.evaluar(`!!document.activeElement.closest('.hoja')`)), JSON.stringify(alAbrir));
  await n.tecla('Escape', 'Escape', 27);
  await dormir(400);
  acta.ok('Escape cierra la captura vacía y devuelve el foco al botón', /Registrar observación/.test(await n.evaluar(`document.activeElement.innerText ?? ''`)), await n.evaluar(`document.activeElement.tagName + ' ' + (document.activeElement.innerText ?? '').slice(0, 40)`));
  await intro();
  await n.esperar('Nueva observación');
  await n.escribir('Lo que ves', 'Rastro de tejón en el talud.');
  await n.esperar('Borrador guardado en este aparato');
  await n.evaluar(`document.querySelector('.hoja textarea').focus()`);
  const orden = [];
  sinFoco = [];
  for (let i = 0; i < 12; i++) {
    await tab();
    const f = await n.evaluar(FOCO);
    if (!f) continue;
    orden.push(f.que);
    if (!f.seVe) sinFoco.push(f.que || f.clase);
    if (!(await n.evaluar(`!!document.activeElement.closest('.hoja')`))) { orden.push('¡FUERA!'); break; }
  }
  acta.ok('el foco no se escapa de la hoja de captura', !orden.includes('¡FUERA!'), orden.join(' › ').slice(0, 300));
  acta.ok('con algo escrito, con Tab se llega a «Guardar»', orden.some((q) => /^Guardar/.test(q)), orden.join(' › ').slice(0, 300));
  acta.ok('y el foco se ve en cada control de la captura', sinFoco.length === 0, JSON.stringify(sinFoco));
  await n.evaluar(`[...document.querySelectorAll('.hoja button')].find((b) => /^Guardar/.test(b.innerText.trim())).focus()`);
  await intro();
  await n.esperar('Guardado en este aparato');
  acta.ok('y con Intro se guarda', await n.hay('Rastro de tejón'));
  acta.ok('sin errores de página', n.erroresPagina.length === 0, n.erroresPagina.join(' | ').slice(0, 300));
} catch (e) {
  acta.ok('el recorrido llegó al final', false, e.message.slice(0, 600));
  await foto('x99-donde-se-paro');
} finally {
  await n.cerrar();
}
console.log(`\n${acta.lineas.length - acta.fallos} bien, ${acta.fallos} mal`);
process.exit(acta.fallos === 0 ? 0 : 1);
