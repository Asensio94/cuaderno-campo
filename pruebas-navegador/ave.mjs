// Regresión del ave que canta: grabar, guardar aunque falte el modelo, y revisar lo que diga un
// modelo sin que nada se determine solo.
//
//   npm run desarrollo -- --host 127.0.0.1 --port 5391 --strictPort
//   node pruebas-navegador/ave.mjs [carpeta-de-capturas]
//
// El audio es el tono sintético del banco, por el micrófono falso del navegador. Los pesos de
// BirdNET no están en el laboratorio (75 MB, de fuera), así que la predicción se escribe con la
// misma función que usa la aplicación tras oír (`anotarAnalisisAcustico`), con etiquetas
// inventadas: lo que se prueba aquí es qué hace la interfaz con una predicción, no el modelo. La
// conversión de ventanas en hipótesis tiene su prueba en `cliente/src/birdnet/logica.test.ts`.
//
// Lo que tiene que cumplirse:
//   - sin modelo, la observación con audio se guarda y se dice que ya está guardada;
//   - una predicción entra como hipótesis sin aceptar, con su confianza y sus alternativas;
//   - se oye el fragmento exacto que la apoya, y se para donde acaba;
//   - aceptar es un acto de una persona, y queda en el historial;
//   - el audio original es el mismo antes y después.
import { Acta, Navegador, dormir, sembrarFicheros, URL_APP } from './banco.mjs';

const SALIDA = (process.argv[2] ?? '').replace(/\\/g, '/');
const acta = new Acta();
const rutas = await sembrarFicheros();
const n = await new Navegador({ audio: rutas.audio }).abrir();
const foto = (nombre, opciones) => (SALIDA ? n.captura(`${SALIDA}/${nombre}.png`, opciones) : null);
const cuenta = (selector) => n.evaluar(`document.querySelectorAll(${JSON.stringify(selector)}).length`);
// El módulo tal como lo cargó la página, con su marca de recarga en caliente si la lleva: importarlo
// por otra dirección daría una segunda copia, con un segundo almacén abierto.
const MODULO = `(performance.getEntriesByType('resource').map((r) => r.name).filter((u) => u.split('?')[0].endsWith('/src/campo.ts')).pop() ?? ${JSON.stringify(new URL('src/campo.ts', URL_APP).href)})`;
const medios = () =>
  n.evaluar(`(async () => { const c = await import(${MODULO}); const e = await c.estado(); return e.observaciones.flatMap((o) => o.medios.map((m) => m.hash + ':' + m.tipo)); })()`);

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

  // --- Grabar y guardar, sin modelo ---------------------------------------------------------
  await n.pulsar('Registrar observación');
  await n.esperar('Nueva observación');
  await n.pulsar('Audio', { exacto: true });
  await n.esperar('Grabando 0:0');
  await dormir(5200);
  await n.pulsar('Grabando');
  await n.esperarQue(`!!document.querySelector('.audio-borrador audio')`, 8000, 'el audio grabado');
  await n.escribir('Lo que ves', 'Canta desde el avellano, no la veo.');
  await n.pulsar('Guardar', { exacto: true });
  await n.esperar('Guardado en este aparato');
  const antes = await medios();
  acta.ok('sin modelo, la observación se guarda con su audio', antes.length === 1 && antes[0].endsWith(':Sound'), JSON.stringify(antes));

  await n.esperarQue(`!!document.querySelector('.linea .entrada-boton')`, 8000, 'la observación en la salida');
  await n.evaluar(`document.querySelector('.linea .entrada-boton').click()`);
  await n.esperar('Identificación');
  await n.esperarQue(`!!document.querySelector('.sonidos audio')`, 8000, 'el reproductor del audio');
  acta.ok('falta el modelo y se dice cómo traerlo', await n.hay('Traer el modelo de aves'));
  acta.ok('y que la observación ya está guardada', await n.hay('ya está guardada con su audio'));
  acta.ok('sin modelo sigue pudiéndose identificar a mano', await n.hay('Añadir hipótesis'));
  await foto('a01-ave-sin-modelo-390', { entera: true });

  // --- Lo que diría un modelo, escrito por la misma puerta que usa la aplicación ------------------
  await n.evaluar(`(async () => {
    const c = await import(${MODULO});
    const e = await c.estado();
    const o = e.observaciones[0];
    await c.anotarAnalisisAcustico({
      ocurrenciaId: o.id,
      medioId: o.medios[0].id,
      salidaId: e.salida.id,
      identificadoPor: 'modelo-de-prueba',
      version: '0.0',
      versionArbol: 'prueba',
      hipotesis: [{
        etiqueta: 'Avis ficticia_Pájaro de prueba',
        confianza: 0.87,
        topK: [
          { etiqueta: 'Avis ficticia_Pájaro de prueba', confianza: 0.87 },
          { etiqueta: 'Avis altera_Otro pájaro de prueba', confianza: 0.41 },
          { etiqueta: 'Avis tertia_Tercer pájaro de prueba', confianza: 0.12 },
        ],
        observaciones: 'BirdNET 0.0: máximo en la ventana 1–3 s de 2 ventanas de 3 s; sin filtro por lugar',
      }],
      senales: [],
    });
  })()`);
  await n.recargar();
  await n.esperar('Canta desde el avellano');
  const tarjeta = await n.evaluar(`document.querySelector('.linea .entrada').innerText`);
  acta.ok('en la salida, la predicción sale como sin aceptar', /sin aceptar/i.test(tarjeta), tarjeta);
  await n.esperarQue(`!!document.querySelector('.linea .entrada-boton')`, 8000, 'la observación en la salida');
  await n.evaluar(`document.querySelector('.linea .entrada-boton').click()`);
  await n.esperar('Identificación');
  await n.esperarQue(`document.querySelectorAll('.hipotesis-fila').length === 1`, 6000, 'la predicción');
  const fila = await n.evaluar(`document.querySelector('.hipotesis-fila').innerText`);
  acta.ok('se dice que es de un modelo', fila.toLowerCase().includes('predicción de modelo'), fila);
  acta.ok('con su confianza tal cual', fila.includes('87 %'), fila);
  acta.ok('y sus alternativas', fila.includes('Otro pájaro de prueba') && fila.includes('41 %') && fila.includes('12 %'), fila);
  acta.ok('una predicción no es una determinación', /sin aceptar/i.test(fila) && !/determinación/i.test(fila) && (await n.hay('Sin determinar todavía')), fila);
  await foto('a02-ave-prediccion-390', { entera: true });

  // --- El fragmento exacto --------------------------------------------------------------------------
  acta.ok('ofrece oír el fragmento que la apoya', await n.hay('Oír el fragmento 1–3 s'));
  await n.pulsar('Oír el fragmento');
  await dormir(900);
  const sonando = await n.evaluar(`(() => { const a = document.querySelector('.hipotesis-fila audio'); return a ? { t: a.currentTime, p: a.paused } : null; })()`);
  acta.ok('suena desde el segundo 1', !!sonando && !sonando.p && sonando.t >= 1 && sonando.t < 3, JSON.stringify(sonando));
  await dormir(2200);
  const parado = await n.evaluar(`(() => { const a = document.querySelector('.hipotesis-fila audio'); return a ? { t: a.currentTime, p: a.paused } : null; })()`);
  acta.ok('y se para al acabar el fragmento', !!parado && parado.p && parado.t >= 2.9 && parado.t <= 3.4, JSON.stringify(parado));

  // --- Una alternativa se puede proponer; aceptar es de una persona ----------------------------------
  await n.pulsar('Proponer Avis altera');
  await n.esperarQue(`document.querySelectorAll('.hipotesis-fila').length === 2`, 6000, 'la alternativa propuesta');
  acta.ok('la alternativa propuesta tampoco se acepta sola', (await cuenta('.hipotesis-fila.accepted')) === 0);
  await n.pulsar('Aceptar', { exacto: true });
  await n.esperarQue(`document.querySelectorAll('.hipotesis-fila.accepted').length === 1`, 6000, 'la determinación');
  await n.pulsar('Historial');
  await dormir(200);
  const actos = await n.evaluar(`[...document.querySelectorAll('.historial li')].map((e) => e.innerText)`);
  acta.ok('el historial distingue al modelo de quien acepta', actos.some((a) => /modelo-de-prueba/.test(a) && /propuso/.test(a)) && actos.some((a) => /aceptó/.test(a) && /naturalista-ficticia/.test(a)), JSON.stringify(actos));
  await foto('a03-ave-aceptada-390', { entera: true });

  const despues = await medios();
  acta.ok('el audio original es el mismo antes y después', JSON.stringify(antes) === JSON.stringify(despues), JSON.stringify(despues));

  for (const [ancho, alto] of [[320, 640], [1220, 800]]) {
    await n.tamano(ancho, alto);
    await dormir(300);
    acta.ok(`el detalle del ave no desborda a ${ancho} px`, (await n.desborde()) <= 0, `${await n.desborde()} px`);
    await foto(`a04-ave-${ancho}`, { entera: true });
  }
  await n.tamano(390, 844);
  const pequenos = await n.evaluar(`[...document.querySelectorAll('.hoja button, .hoja summary')]
    .filter((e) => e.getClientRects().length > 0)
    .map((e) => ({ t: (e.innerText || e.getAttribute('aria-label') || '').trim().slice(0, 30), h: Math.round(e.getBoundingClientRect().height) }))
    .filter((e) => e.h < 44)`);
  acta.ok('ningún control mide menos de 44 px', pequenos.length === 0, JSON.stringify(pequenos));

  acta.ok('sin errores de consola', n.erroresConsola.length + n.erroresPagina.length === 0, [...n.erroresConsola, ...n.erroresPagina].join(' | ').slice(0, 400));
} catch (e) {
  acta.ok('el recorrido llegó al final', false, e.message.slice(0, 500));
  await foto('a99-donde-se-paro');
} finally {
  await n.cerrar();
}
console.log(`\n${acta.lineas.length - acta.fallos} bien, ${acta.fallos} mal`);
process.exit(acta.fallos === 0 ? 0 : 1);
