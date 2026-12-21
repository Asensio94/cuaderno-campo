// Regresión de la copia: se exporta desde la aplicación y se restaura en un perfil limpio.
//
//   npm run desarrollo -- --host 127.0.0.1 --port 5391 --strictPort
//   node pruebas-navegador/restaurar.mjs [carpeta-de-capturas]
//
// Dos perfiles de navegador distintos, uno tras otro: el segundo no ha visto nunca el cuaderno.
// Lo que tiene que cumplirse en el segundo, solo con el ZIP:
//   - los mismos sucesos y los mismos ficheros (por su huella), ni uno más ni uno menos;
//   - las fotos y el audio se abren, no solo constan;
//   - el historial de la hipótesis conserva quién, qué y cuándo;
//   - el lugar de la salida y la observación sin posición llegan como eran.
import fs from 'node:fs/promises';

import { Acta, LAB, Navegador, dormir, sembrarFicheros, URL_APP } from './banco.mjs';

const SALIDA = (process.argv[2] ?? '').replace(/\\/g, '/');
const DESCARGAS = `${LAB}/descargas`;
const acta = new Acta();
const rutas = await sembrarFicheros();
const cuenta = (n, selector) => n.evaluar(`document.querySelectorAll(${JSON.stringify(selector)}).length`);
const MODULO = `(performance.getEntriesByType('resource').map((r) => r.name).filter((u) => u.split('?')[0].endsWith('/src/campo.ts')).pop() ?? ${JSON.stringify(new URL('src/campo.ts', URL_APP).href)})`;
/** Lo que hay en el aparato, reducido a lo que se puede comparar entre dos perfiles. */
const inventario = (n) =>
  n.evaluar(`(async () => {
    const c = await import(${MODULO});
    const sucesos = (await c.almacen.todos()).map((s) => s.suceso_id + ':' + s.carga_sha256).sort();
    const hojas = await c.libreta();
    return {
      sucesos,
      medios: hojas.flatMap((h) => h.o.medios.map((m) => m.hash)).sort(),
      observaciones: hojas.map((h) => ({
        cuando: h.o.capturadoEn, comentario: h.o.comentario, lugar: h.salida.localidad ?? null,
        posicion: h.o.latitud ?? null,
        actos: h.o.identificaciones.flatMap((i) => i.actos.map((a) => [a.acto, a.cuando, a.aparato, a.motivo ?? null, i.literal, i.referencia ?? null].join('|'))),
      })).sort((a, b) => String(a.comentario).localeCompare(String(b.comentario))),
    };
  })()`);

await fs.rm(DESCARGAS, { recursive: true, force: true });
await fs.mkdir(DESCARGAS, { recursive: true });
let origen = null;
let zip = null;

// --- Primer aparato: se apunta y se saca la copia ---------------------------------------------
let n = await new Navegador({ audio: rutas.audio }).abrir();
try {
  await n.tema('light');
  await n.tamano(390, 844);
  await n.gps(null);
  await n.enviar('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: DESCARGAS.replace(/\//g, '\\') });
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
  await n.pulsar('Poner lugar');
  await n.escribir('Hayedo de', 'Hayedo de prueba');
  await n.pulsar('Guardar lugar');
  await dormir(500);
  await n.pulsar('Audio', { exacto: true });
  await n.esperar('Grabando 0:0');
  await dormir(2200);
  await n.pulsar('Grabando');
  await n.esperarQue(`!!document.querySelector('.audio-borrador audio')`, 8000, 'el audio grabado');
  await n.escribir('Lo que ves', 'Canta desde el avellano, no la veo.');
  await n.pulsar('Guardar', { exacto: true });
  await n.esperar('Guardado en este aparato');
  await dormir(600);

  await n.evaluar(`[...document.querySelectorAll('.linea .entrada-boton')].find((e) => e.innerText.includes('Sombrero')).click()`);
  await n.esperar('Identificación');
  await n.pulsar('Añadir hipótesis');
  await n.escribir('Mirlo acuático', 'Amanita rubescens');
  await n.escribir('Guía de campo', 'Guía de hongos de prueba, p. 214');
  await n.escribir('Qué caracteres', 'Anillo estriado y carne que enrojece al roce.');
  await n.pulsar('Guardar como hipótesis');
  await n.esperarQue(`document.querySelectorAll('.hipotesis-fila').length === 1`, 6000, 'la hipótesis');
  await n.pulsar('Descartar');
  await n.escribir('Por qué se descarta', 'La esporada no encaja con la guía.');
  await n.pulsar('Descartar hipótesis');
  await n.esperar('Descartada');
  await n.tecla('Escape', 'Escape', 27);
  await dormir(300);
  await n.pulsar('Volver');
  await n.esperar('Copia de seguridad');

  origen = await inventario(n);
  acta.ok('el primer aparato tiene dos observaciones y cinco ficheros', origen.observaciones.length === 2 && origen.medios.length === 5, `${origen.observaciones.length} obs., ${origen.medios.length} ficheros, ${origen.sucesos.length} sucesos`);

  await n.pulsar('Guardar copia');
  for (let i = 0; i < 40 && !zip; i++) {
    await dormir(500);
    zip = (await fs.readdir(DESCARGAS)).find((f) => f.endsWith('.zip')) ?? null;
  }
  acta.ok('la copia sale de la aplicación como un ZIP', !!zip, zip ?? 'no apareció ningún ZIP en Descargas');
  if (zip) {
    const bytes = (await fs.stat(`${DESCARGAS}/${zip}`)).size;
    acta.ok('y la aplicación dice qué lleva', (await n.hay('sucesos')) && (await n.hay('5 medios')), `${zip}, ${bytes} bytes`);
  }
  if (SALIDA) await n.captura(`${SALIDA}/r01-copia-guardada-390.png`, { entera: true });
} catch (e) {
  acta.ok('el primer aparato llegó al final', false, e.message.slice(0, 500));
} finally {
  await n.cerrar();
}

// --- Segundo aparato: perfil limpio, solo con el ZIP ---------------------------------------------
if (zip && origen) {
  n = await new Navegador({ perfil: `${LAB}/perfil-limpio` }).abrir();
  try {
    await n.tema('light');
    await n.tamano(1220, 800);
    await n.gps(null);
    await n.ir(URL_APP);
    await n.esperar('Abrir cuaderno');
    acta.ok('el segundo aparato empieza sin cuaderno', !(await n.hay('Registrar observación')));
    await n.ficheros('.restaurar input[type=file]', [`${DESCARGAS}/${zip}`]);
    // Con una salida abierta en la copia, se aterriza en ella: es donde se estaba.
    await n.esperar('Hayedo de prueba', 30000);
    await dormir(800);
    if (!(await n.hay('Hojear y buscar'))) await n.pulsar('Volver');
    await n.esperar('Hojear y buscar');

    const destino = await inventario(n);
    acta.ok('los mismos sucesos, ni uno más ni uno menos', JSON.stringify(destino.sucesos) === JSON.stringify(origen.sucesos), `${destino.sucesos.length} frente a ${origen.sucesos.length}`);
    acta.ok('los mismos ficheros, por su huella', JSON.stringify(destino.medios) === JSON.stringify(origen.medios), `${destino.medios.length} frente a ${origen.medios.length}`);
    acta.ok('las observaciones, su lugar, su hora y el historial, idénticos', JSON.stringify(destino.observaciones) === JSON.stringify(origen.observaciones), JSON.stringify(destino.observaciones).slice(0, 300));

    await n.pulsar('Hojear y buscar');
    await n.esperarQue(`document.querySelectorAll('.libreta-fila').length === 2`, 8000, 'las dos observaciones en la libreta');
    acta.ok('la salida conserva su lugar', await n.hay('Hayedo de prueba'));
    await n.evaluar(`[...document.querySelectorAll('.libreta-fila')].find((e) => e.innerText.includes('Sombrero')).click()`);
    await n.esperar('Identificación');
    await n.esperarQue(`document.querySelectorAll('.fotos.grandes button.abrir-foto').length === 4`, 10000, 'las cuatro fotos abiertas');
    const pintadas = await n.evaluar(`Promise.all([...document.querySelectorAll('.fotos.grandes img')].map((i) => i.decode().then(() => i.naturalWidth > 0, () => false)))`);
    acta.ok('las cuatro fotos se ven, no solo constan', pintadas.length === 4 && pintadas.every(Boolean), JSON.stringify(pintadas));
    acta.ok('la observación sigue sin posición', await n.hay('Sin posición'));
    await n.pulsar('Historial');
    await dormir(200);
    const actos = await n.evaluar(`[...document.querySelectorAll('.historial li')].map((e) => e.innerText)`);
    acta.ok('el historial llega entero: propuesta con página y descarte con motivo', actos.length === 2 && /p\. 214/.test(actos[0]) && /esporada/.test(actos[1]), JSON.stringify(actos));
    if (SALIDA) await n.captura(`${SALIDA}/r02-restaurado-1220.png`);
    await n.tecla('Escape', 'Escape', 27);
    await dormir(300);
    await n.evaluar(`[...document.querySelectorAll('.libreta-fila')].find((e) => e.innerText.includes('avellano')).click()`);
    await n.esperar('Identificación');
    await n.esperarQue(`!!document.querySelector('.sonidos audio')`, 10000, 'el audio restaurado');
    const dura = await n.evaluar(`new Promise((ok) => { const a = document.querySelector('.sonidos audio'); if (a.readyState >= 1) return ok(a.duration); a.addEventListener('loadedmetadata', () => ok(a.duration)); a.addEventListener('error', () => ok(-1)); setTimeout(() => ok(-2), 6000); })`);
    acta.ok('el audio se abre y dura lo que duró', dura > 1, `${dura} s`);
    acta.ok('sin errores de consola', n.erroresConsola.length + n.erroresPagina.length === 0, [...n.erroresConsola, ...n.erroresPagina].join(' | ').slice(0, 400));
  } catch (e) {
    acta.ok('el segundo aparato llegó al final', false, e.message.slice(0, 500));
    if (SALIDA) await n.captura(`${SALIDA}/r99-donde-se-paro.png`).catch(() => null);
  } finally {
    await n.cerrar();
  }
}
console.log(`\n${acta.lineas.length - acta.fallos} bien, ${acta.fallos} mal`);
process.exit(acta.fallos === 0 ? 0 : 1);
