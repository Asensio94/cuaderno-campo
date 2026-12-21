// Banco común de los recorridos de navegador: Edge sin cabeza por CDP, con perfil temporal propio,
// cámara y micrófono simulados y solo datos fabricados aquí mismo. No toca ningún perfil real.
//
// Lo usan `recorridos.mjs` y las regresiones de interfaz. Variables:
//   CDC_URL     dirección de la aplicación (por defecto http://127.0.0.1:5391/cuaderno-campo/)
//   CDC_LAB     carpeta de trabajo desechable (perfil y ficheros sintéticos)
//   CDC_CDP     puerto de depuración de Edge (por defecto 9671)
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

export const URL_APP = process.env.CDC_URL ?? 'http://127.0.0.1:5391/cuaderno-campo/';
export const LAB = (process.env.CDC_LAB ?? path.join(tmpdir(), 'cdc-recorridos')).replace(/\\/g, '/');
const EDGE = process.env.CDC_EDGE ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PUERTO = Number(process.env.CDC_CDP ?? 9671);

export const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

// --- Ficheros sintéticos ------------------------------------------------------------------

const crcTabla = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = crcTabla[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function trozo(tipo, datos) {
  const cab = Buffer.alloc(8);
  cab.writeUInt32BE(datos.length, 0);
  cab.write(tipo, 4, 'ascii');
  const fin = Buffer.alloc(4);
  fin.writeUInt32BE(crc32(Buffer.concat([cab.subarray(4), datos])), 0);
  return Buffer.concat([cab, datos, fin]);
}

/** Un PNG fabricado: degradado de dos colores con franjas, para que cada «foto» se distinga y se
 * note si se recorta o se deforma. `semilla` cambia el dibujo. */
export function pngSintetico(ancho, alto, semilla = 1) {
  const fila = ancho * 3 + 1;
  const crudo = Buffer.alloc(fila * alto);
  const a = [(semilla * 67) % 200, (semilla * 131) % 200, (semilla * 29) % 200];
  const b = [255 - a[1], 255 - a[2], 255 - a[0]];
  for (let y = 0; y < alto; y++) {
    crudo[y * fila] = 0;
    for (let x = 0; x < ancho; x++) {
      const t = (x / ancho + y / alto) / 2;
      const franja = (Math.floor((x + y * semilla) / 24) % 2) * 26;
      const cx = x - ancho / 2;
      const cy = y - alto / 2;
      const disco = cx * cx + cy * cy < (Math.min(ancho, alto) / 4) ** 2 ? 40 : 0;
      for (let k = 0; k < 3; k++) {
        const v = a[k] + (b[k] - a[k]) * t + franja - disco;
        crudo[y * fila + 1 + x * 3 + k] = Math.max(0, Math.min(255, Math.round(v)));
      }
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(ancho, 0);
  ihdr.writeUInt32BE(alto, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    trozo('IHDR', ihdr),
    trozo('IDAT', zlib.deflateSync(crudo)),
    trozo('IEND', Buffer.alloc(0)),
  ]);
}

/** Un WAV mono de 16 bits: barridos de tono que suben y bajan, con silencios. No es ningún ave:
 * es una señal de prueba reproducible bit a bit. */
export function wavSintetico(segundos = 6, frecuencia = 48000) {
  const n = Math.floor(segundos * frecuencia);
  const datos = Buffer.alloc(n * 2);
  let fase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / frecuencia;
    const ciclo = t % 1.5;
    const suena = ciclo < 0.9;
    const f = 2400 + 1800 * Math.sin(2 * Math.PI * 3 * ciclo) + (Math.floor(t / 1.5) % 2) * 900;
    fase += (2 * Math.PI * f) / frecuencia;
    const envolvente = suena ? Math.sin((Math.PI * ciclo) / 0.9) : 0;
    datos.writeInt16LE(Math.round(Math.sin(fase) * envolvente * 12000), i * 2);
  }
  const cab = Buffer.alloc(44);
  cab.write('RIFF', 0, 'ascii');
  cab.writeUInt32LE(36 + datos.length, 4);
  cab.write('WAVEfmt ', 8, 'ascii');
  cab.writeUInt32LE(16, 16);
  cab.writeUInt16LE(1, 20);
  cab.writeUInt16LE(1, 22);
  cab.writeUInt32LE(frecuencia, 24);
  cab.writeUInt32LE(frecuencia * 2, 28);
  cab.writeUInt16LE(2, 32);
  cab.writeUInt16LE(16, 34);
  cab.write('data', 36, 'ascii');
  cab.writeUInt32LE(datos.length, 40);
  return Buffer.concat([cab, datos]);
}

/** Escribe en el laboratorio las «fotos» y el audio de prueba y devuelve sus rutas. */
export async function sembrarFicheros() {
  const dir = LAB + '/ficheros';
  await fs.mkdir(dir, { recursive: true });
  const fotos = {
    sombrero: [1600, 1200, 3],
    pie: [900, 1600, 5],
    laminas: [1200, 1200, 7],
    entorno: [2000, 900, 11],
    planta: [1200, 1600, 13],
  };
  const rutas = {};
  for (const [nombre, [w, h, s]] of Object.entries(fotos)) {
    rutas[nombre] = `${dir}/${nombre}.png`;
    await fs.writeFile(rutas[nombre], pngSintetico(w, h, s));
  }
  rutas.audio = `${dir}/canto-sintetico.wav`;
  await fs.writeFile(rutas.audio, wavSintetico());
  return rutas;
}

// --- Navegador ----------------------------------------------------------------------------

export class Navegador {
  constructor({ puerto = PUERTO, perfil = LAB + '/perfil', audio } = {}) {
    this.puerto = puerto;
    this.perfil = perfil;
    this.audio = audio;
    this.siguiente = 1;
    this.pendientes = new Map();
    this.erroresConsola = [];
    this.erroresPagina = [];
  }

  /** `conservar` deja el perfil como estaba: es apagar el aparato y volver a encenderlo. */
  async abrir({ conservar = false } = {}) {
    if (!conservar) await fs.rm(this.perfil, { recursive: true, force: true });
    await fs.mkdir(this.perfil, { recursive: true });
    this.proc = spawn(
      EDGE,
      [
        '--headless=new',
        '--disable-gpu',
        '--no-first-run',
        '--no-default-browser-check',
        '--use-fake-ui-for-media-stream',
        '--use-fake-device-for-media-stream',
        // Los toques del banco son `click()` sin gesto de persona: sin esto, el navegador no deja
        // sonar un audio que en el teléfono suena al tocar.
        '--autoplay-policy=no-user-gesture-required',
        ...(this.audio ? [`--use-file-for-fake-audio-capture=${this.audio.replace(/\//g, '\\')}`] : []),
        `--remote-debugging-port=${this.puerto}`,
        `--user-data-dir=${this.perfil}`,
        '--window-size=1280,900',
        'about:blank',
      ],
      { stdio: 'ignore' },
    );
    let ws = null;
    for (let i = 0; i < 80 && !ws; i++) {
      try {
        const paginas = await (await fetch(`http://127.0.0.1:${this.puerto}/json/list`)).json();
        ws = paginas.find((p) => p.type === 'page' && p.webSocketDebuggerUrl)?.webSocketDebuggerUrl;
      } catch {
        // todavía arrancando
      }
      if (!ws) await dormir(250);
    }
    if (!ws) throw new Error(`Edge no abrió el puerto ${this.puerto}`);
    await new Promise((res, rej) => {
      this.ws = new WebSocket(ws);
      this.ws.addEventListener('open', res);
      this.ws.addEventListener('error', rej);
      this.ws.addEventListener('message', (ev) => {
        const m = JSON.parse(String(ev.data));
        if (m.id && this.pendientes.has(m.id)) {
          const { res: r, rej: j } = this.pendientes.get(m.id);
          this.pendientes.delete(m.id);
          if (m.error) j(new Error(`${m.error.message} (${m.error.code})`));
          else r(m.result);
        } else if (m.method === 'Runtime.exceptionThrown') {
          const d = m.params?.exceptionDetails;
          this.erroresPagina.push(d?.exception?.description || d?.text || 'excepción');
        } else if (m.method === 'Runtime.consoleAPICalled' && m.params?.type === 'error') {
          this.erroresConsola.push(
            (m.params.args || []).map((a) => a.value ?? a.description ?? '').join(' '),
          );
        }
      });
    });
    await this.enviar('Page.enable');
    await this.enviar('Runtime.enable');
    await this.enviar('DOM.enable');
    await this.enviar('Network.enable');
    return this;
  }

  enviar(metodo, params = {}) {
    const id = this.siguiente++;
    return new Promise((res, rej) => {
      this.pendientes.set(id, { res, rej });
      this.ws.send(JSON.stringify({ id, method: metodo, params }));
    });
  }

  async evaluar(expr) {
    const r = await this.enviar('Runtime.evaluate', {
      expression: expr,
      awaitPromise: true,
      returnByValue: true,
    });
    if (r.exceptionDetails) {
      throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    }
    return r.result?.value;
  }

  async tamano(ancho, alto, { movil = ancho < 700, escala = movil ? 2 : 1 } = {}) {
    await this.enviar('Emulation.setDeviceMetricsOverride', {
      width: ancho,
      height: alto,
      deviceScaleFactor: escala,
      mobile: movil,
    });
    await this.enviar('Emulation.setTouchEmulationEnabled', { enabled: movil });
    await dormir(250);
  }

  async tema(esquema) {
    await this.enviar('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-color-scheme', value: esquema }],
    });
    await dormir(150);
  }

  /** `null` es no tener arreglo: el permiso sigue concedido, pero la posición no llega. */
  async gps(posicion) {
    const origen = new URL(URL_APP).origin;
    await this.enviar('Browser.grantPermissions', {
      origin: origen,
      permissions: ['geolocation', 'audioCapture', 'videoCapture'],
    });
    if (posicion) {
      await this.enviar('Emulation.setGeolocationOverride', {
        latitude: posicion.latitud,
        longitude: posicion.longitud,
        accuracy: posicion.precision ?? 8,
      });
    } else {
      // Sin argumentos, Chromium responde «posición no disponible».
      await this.enviar('Emulation.setGeolocationOverride', {});
    }
  }

  async denegar(permisos) {
    await this.enviar('Browser.resetPermissions');
    const origen = new URL(URL_APP).origin;
    for (const p of permisos) {
      await this.enviar('Browser.setPermission', {
        origin: origen,
        permission: { name: p },
        setting: 'denied',
      });
    }
  }

  async sinRed(cortada) {
    await this.enviar('Network.emulateNetworkConditions', {
      offline: cortada,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1,
    });
  }

  async ir(url = URL_APP) {
    await this.enviar('Page.navigate', { url });
    await dormir(1200);
  }

  async recargar() {
    await this.enviar('Page.reload');
    await dormir(1500);
  }

  texto() {
    return this.evaluar('document.body ? document.body.innerText : ""');
  }

  async esperar(trozoTexto, ms = 15000) {
    const aguja = trozoTexto.toLowerCase();
    const t0 = Date.now();
    let ultimo = '';
    while (Date.now() - t0 < ms) {
      ultimo = (await this.texto()) || '';
      if (ultimo.toLowerCase().includes(aguja)) return ultimo;
      await dormir(200);
    }
    throw new Error(`No apareció «${trozoTexto}». Se veía: ${ultimo.slice(0, 400)}`);
  }

  async esperarQue(expr, ms = 15000, que = expr) {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      if (await this.evaluar(expr)) return;
      await dormir(200);
    }
    throw new Error(`No se cumplió: ${que}`);
  }

  /** Pulsa el primer control visible cuyo texto o `aria-label` contiene `texto`. */
  async pulsar(texto, { exacto = false, veces = 1 } = {}) {
    const ok = await this.evaluar(`(() => {
      const aguja = ${JSON.stringify(texto)}.toLowerCase();
      const visible = (e) => e.getClientRects().length > 0;
      const nombre = (e) => ((e.getAttribute('aria-label') || '') + ' ' + (e.innerText || '')).trim().toLowerCase();
      const els = [...document.querySelectorAll('button, a, label, summary, [role=button], [role=tab]')].filter(visible);
      const el = els.find((e) => ${exacto ? 'nombre(e) === aguja' : 'nombre(e).includes(aguja)'});
      if (!el) return false;
      el.scrollIntoView({ block: 'center' });
      for (let i = 0; i < ${veces}; i++) el.click();
      return true;
    })()`);
    if (!ok) throw new Error(`No hay nada que pulsar con «${texto}». Se veía: ${(await this.texto()).slice(0, 400)}`);
    await dormir(350);
  }

  async hay(texto) {
    return ((await this.texto()) || '').toLowerCase().includes(texto.toLowerCase());
  }

  /** Escribe en el campo cuyo marcador, etiqueta o `aria-label` contiene `pista`. */
  async escribir(pista, valor) {
    const ok = await this.evaluar(`(() => {
      const aguja = ${JSON.stringify(pista)}.toLowerCase();
      const visible = (e) => e.getClientRects().length > 0;
      const pistas = (e) => [e.placeholder, e.getAttribute('aria-label'), e.closest('label')?.innerText, e.name]
        .filter(Boolean).join(' ').toLowerCase();
      const el = [...document.querySelectorAll('input:not([type=file]), textarea')].filter(visible).find((e) => pistas(e).includes(aguja));
      if (!el) return false;
      const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, ${JSON.stringify(valor)});
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`);
    if (!ok) throw new Error(`No hay campo «${pista}». Se veía: ${(await this.texto()).slice(0, 400)}`);
    await dormir(150);
  }

  /** Pone ficheros en un `<input type=file>`, como si se hubieran elegido o disparado. */
  async ficheros(selector, rutas) {
    const { root } = await this.enviar('DOM.getDocument', { depth: 0 });
    const { nodeId } = await this.enviar('DOM.querySelector', { nodeId: root.nodeId, selector });
    if (!nodeId) throw new Error(`No hay ${selector}`);
    await this.enviar('DOM.setFileInputFiles', {
      nodeId,
      files: rutas.map((r) => r.replace(/\//g, '\\')),
    });
    await dormir(500);
  }

  async tecla(key, code = key, keyCode = 0) {
    for (const type of ['keyDown', 'keyUp']) {
      await this.enviar('Input.dispatchKeyEvent', {
        type,
        key,
        code,
        windowsVirtualKeyCode: keyCode,
        nativeVirtualKeyCode: keyCode,
      });
    }
    await dormir(100);
  }

  async captura(fichero, { entera = false } = {}) {
    await fs.mkdir(path.dirname(fichero), { recursive: true });
    const { data } = await this.enviar('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: entera,
    });
    await fs.writeFile(fichero, Buffer.from(data, 'base64'));
  }

  /** Lo que desborda a lo ancho: 0 es que no hay barra horizontal. */
  desborde() {
    return this.evaluar('document.documentElement.scrollWidth - document.documentElement.clientWidth');
  }

  async cerrar() {
    try {
      await this.enviar('Browser.close');
    } catch {
      // ya estaba cerrado
    }
    try {
      this.ws?.close();
    } catch {
      // nada
    }
    await dormir(400);
    if (this.proc && this.proc.exitCode === null) this.proc.kill();
    await dormir(300);
  }
}

/** Una comprobación con nombre: si falla, el recorrido sigue y al final se cuenta. */
export class Acta {
  constructor() {
    this.lineas = [];
    this.fallos = 0;
  }
  ok(nombre, condicion, detalle = '') {
    if (!condicion) this.fallos += 1;
    const linea = `${condicion ? 'ok  ' : 'FALLA'} ${nombre}${detalle ? ` · ${detalle}` : ''}`;
    this.lineas.push(linea);
    console.log(linea);
  }
  nota(texto) {
    this.lineas.push(`     ${texto}`);
    console.log(`     ${texto}`);
  }
}
