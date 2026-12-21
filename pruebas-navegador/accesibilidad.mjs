// Adaptado del banco de Gemini (relevo-gemini/B y E): pila local `cuaderno-campo` (55321/55324),
// servidor de desarrollo en 127.0.0.1:5181 (`npm run desarrollo -- --host 127.0.0.1 --port 5181`)
// y Edge headless con perfil temporal. LAB = carpeta de trabajo (CDC_LAB o el temporal del sistema).
import { tmpdir as __tmp } from 'node:os';
const LAB = process.env.CDC_LAB ?? (__tmp().replace(/\\/g, '/') + '/cdc-e-acces');
// Auditoría de accesibilidad y experiencia de campo (Tarea E).
// Usa Edge headless en perfil temporal propio (.laboratorio/perfil-e) y puerto CDP 9625.
// No modifica ningún archivo del proyecto; solo genera capturas y medidas en relevo-gemini/capturas-e/.

import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const PROFILE_DIR = LAB + '/perfil';
const SHOTS_DIR = LAB + '/capturas';
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const APP_URL = process.env.CDC_URL ?? 'http://127.0.0.1:5181/cuaderno-campo/';
const CDP_PORT = 9642;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class CdpBrowser {
  constructor(port, profileDir) {
    this.port = port;
    this.profileDir = profileDir;
    this.proc = null;
    this.ws = null;
    this.nextId = 1;
    this.pending = new Map();
    this.consoleErrors = [];
    this.pageErrors = [];
  }

  async start() {
    await fs.rm(this.profileDir, { recursive: true, force: true });
    await fs.mkdir(this.profileDir, { recursive: true });
    this.proc = spawn(
      EDGE,
      [
        '--headless=new',
        '--disable-gpu',
        '--no-first-run',
        '--no-default-browser-check',
        `--remote-debugging-port=${this.port}`,
        `--user-data-dir=${this.profileDir}`,
        '--window-size=1280,900',
        'about:blank',
      ],
      { stdio: 'ignore' },
    );

    let wsUrl = null;
    for (let i = 0; i < 60; i++) {
      try {
        const res = await fetch(`http://127.0.0.1:${this.port}/json/list`);
        const pages = await res.json();
        const page = pages.find((p) => p.type === 'page' && p.webSocketDebuggerUrl);
        if (page) {
          wsUrl = page.webSocketDebuggerUrl;
          break;
        }
      } catch {
        // retry
      }
      await sleep(250);
    }
    if (!wsUrl) throw new Error(`Edge no expuso CDP en el puerto ${this.port}`);

    await new Promise((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      this.ws = ws;
      ws.addEventListener('open', resolve);
      ws.addEventListener('error', reject);
      ws.addEventListener('message', (ev) => {
        const msg = JSON.parse(String(ev.data));
        if (msg.id && this.pending.has(msg.id)) {
          const { res, rej } = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          if (msg.error) rej(new Error(`${msg.error.message} (${msg.error.code})`));
          else res(msg.result);
        } else if (msg.method === 'Runtime.exceptionThrown') {
          this.pageErrors.push(msg.params?.exceptionDetails?.text || 'exception');
        } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params?.type === 'error') {
          const txt = (msg.params.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
          this.consoleErrors.push(txt);
        }
      });
    });

    await this.send('Page.enable');
    await this.send('Runtime.enable');
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((res, rej) => {
      this.pending.set(id, { res, rej });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval(expr) {
    const r = await this.send('Runtime.evaluate', {
      expression: expr,
      awaitPromise: true,
      returnByValue: true,
    });
    if (r.exceptionDetails) {
      throw new Error(
        `Eval error: ${r.exceptionDetails.exception?.description || r.exceptionDetails.text}`,
      );
    }
    return r.result?.value;
  }

  async setViewport(width, height, mobile = true, deviceScaleFactor = 2) {
    await this.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor,
      mobile,
    });
    await sleep(250);
  }

  async setColorScheme(scheme) {
    await this.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-color-scheme', value: scheme }],
    });
    await sleep(150);
  }

  async goto(url) {
    await this.send('Page.navigate', { url });
    await sleep(1500);
  }

  async waitText(substr, timeoutMs = 15000) {
    const t0 = Date.now();
    const needle = substr.toLowerCase();
    while (Date.now() - t0 < timeoutMs) {
      const txt = (await this.eval('document.body ? document.body.innerText : ""')) || '';
      if (txt.toLowerCase().includes(needle)) return txt;
      await sleep(250);
    }
    const last = (await this.eval('document.body ? document.body.innerText : ""')) || '';
    throw new Error(`Timeout esperando "${substr}". Último texto: ${last.slice(0, 300)}`);
  }

  async screenshot(filename, captureBeyondViewport = false) {
    const { data } = await this.send('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport,
    });
    await fs.writeFile(path.join(SHOTS_DIR, filename), Buffer.from(data, 'base64'));
  }

  async pressKey(key, code, keyCode) {
    await this.send('Input.dispatchKeyEvent', {
      type: 'keyDown',
      key,
      code,
      windowsVirtualKeyCode: keyCode,
      nativeVirtualKeyCode: keyCode,
    });
    await this.send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key,
      code,
      windowsVirtualKeyCode: keyCode,
      nativeVirtualKeyCode: keyCode,
    });
    await sleep(80);
  }

  async close() {
    try {
      this.ws?.close();
    } catch {
      // ignore
    }
    if (this.proc && !this.proc.killed) {
      try {
        this.proc.kill('SIGTERM');
      } catch {
        // ignore
      }
      await sleep(300);
      if (!this.proc.killed) {
        try {
          this.proc.kill('SIGKILL');
        } catch {
          // ignore
        }
      }
    }
  }
}

// Función que se ejecuta dentro de la página para medir DOM real
const DOM_AUDIT_FN = `(() => {
  function cssPath(el) {
    if (!el || el.nodeType !== 1) return '';
    if (el.id) return '#' + el.id;
    const parts = [];
    let cur = el;
    while (cur && cur.nodeType === 1 && cur !== document.body && parts.length < 4) {
      let s = cur.tagName.toLowerCase();
      if (cur.classList && cur.classList.length) {
        s += '.' + [...cur.classList].slice(0, 3).join('.');
      }
      const parent = cur.parentElement;
      if (parent) {
        const same = [...parent.children].filter(c => c.tagName === cur.tagName);
        if (same.length > 1) s += ':nth-of-type(' + (same.indexOf(cur) + 1) + ')';
      }
      parts.unshift(s);
      cur = cur.parentElement;
    }
    return parts.join(' > ');
  }

  function isVisible(el) {
    const st = getComputedStyle(el);
    if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) return false;
    // Si es un input[type=file] oculto visualmente dentro de una .tesela con opacity 0, ya lo filtra opacity===0,
    // pero queremos comprobar también su label padre si es interactivo.
    return true;
  }

  function parseRgba(str) {
    if (!str || str === 'transparent') return [0, 0, 0, 0];
    const m = str.match(/rgba?\\(\\s*([\\d.]+)[,\\s]+([\\d.]+)[,\\s]+([\\d.]+)(?:[,\\/\\s]+([\\d.]+))?\\s*\\)/);
    if (!m) return null;
    return [parseFloat(m[1]), parseFloat(m[2]), parseFloat(m[3]), m[4] === undefined ? 1 : parseFloat(m[4])];
  }

  function blend(fg, bg) {
    const a = fg[3];
    return [
      fg[0] * a + bg[0] * (1 - a),
      fg[1] * a + bg[1] * (1 - a),
      fg[2] * a + bg[2] * (1 - a),
      1,
    ];
  }

  function effectiveBg(el) {
    const layers = [];
    let cur = el;
    while (cur && cur.nodeType === 1) {
      const c = parseRgba(getComputedStyle(cur).backgroundColor);
      if (c && c[3] > 0) layers.push(c);
      cur = cur.parentElement;
    }
    // Base blanca o del html/body
    let acc = [255, 255, 255, 1];
    for (let i = layers.length - 1; i >= 0; i--) {
      acc = blend(layers[i], acc);
    }
    return acc;
  }

  function relLum([r, g, b]) {
    const [rs, gs, bs] = [r, g, b].map(v => {
      const x = v / 255;
      return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * rs + 0.7152 * gs + 0.0722 * bs;
  }

  function contrastRatio(c1, c2) {
    const l1 = relLum(c1);
    const l2 = relLum(c2);
    const hi = Math.max(l1, l2);
    const lo = Math.min(l1, l2);
    return (hi + 0.05) / (lo + 0.05);
  }

  function rgbHex([r, g, b]) {
    return '#' + [r, g, b].map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
  }

  function accessibleName(el) {
    const al = el.getAttribute('aria-label');
    if (al && al.trim()) return { name: al.trim(), source: 'aria-label' };
    const alb = el.getAttribute('aria-labelledby');
    if (alb) {
      const txt = alb.split(/\\s+/).map(id => document.getElementById(id)?.innerText || '').join(' ').trim();
      if (txt) return { name: txt, source: 'aria-labelledby' };
    }
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') {
      if (el.labels && el.labels.length > 0) {
        const txt = [...el.labels].map(l => l.innerText.trim()).join(' ').trim();
        if (txt) return { name: txt, source: 'label' };
      }
      const ph = el.getAttribute('placeholder');
      if (ph && ph.trim()) return { name: '', source: 'only-placeholder', placeholder: ph.trim() };
    }
    const text = (el.innerText || el.textContent || '').replace(/\\s+/g, ' ').trim();
    if (text) return { name: text, source: 'text' };
    const title = el.getAttribute('title');
    if (title && title.trim()) return { name: title.trim(), source: 'title' };
    return { name: '', source: 'none' };
  }

  const hoja = document.querySelector('.hoja');
  const scope = hoja || document.body;

  // 1. Desbordamiento horizontal
  const docOverflow = {
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    overflowPx: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
  };
  let hojaOverflow = null;
  if (hoja) {
    const cuerpo = hoja.querySelector('.hoja-cuerpo') || hoja;
    hojaOverflow = {
      scrollWidth: cuerpo.scrollWidth,
      clientWidth: cuerpo.clientWidth,
      overflowPx: Math.max(0, cuerpo.scrollWidth - cuerpo.clientWidth),
    };
  }

  // 2. Controles interactivos dentro del alcance activo
  const selector = 'button, a[href], input:not([type="hidden"]), textarea, select, summary, label.comprobar-copia, label.otra-foto, label.tesela, [role="button"], [role="radio"], [tabindex]:not([tabindex="-1"])';
  const rawControls = [...scope.querySelectorAll(selector)];
  const controls = [];
  for (const el of rawControls) {
    if (!isVisible(el)) continue;
    // Evitar duplicar input file dentro de label.tesela (ya está opacity:0 y filtrado)
    const r = el.getBoundingClientRect();
    const w = Math.round(r.width * 10) / 10;
    const h = Math.round(r.height * 10) / 10;
    const acc = accessibleName(el);
    const disabled = Boolean(el.disabled || el.closest('fieldset:disabled') || el.getAttribute('aria-disabled') === 'true');
    controls.push({
      tag: el.tagName.toLowerCase(),
      selector: cssPath(el),
      text: (el.innerText || el.value || '').replace(/\\s+/g, ' ').trim().slice(0, 60),
      accName: acc.name.slice(0, 60),
      accSource: acc.source,
      placeholder: acc.placeholder || null,
      w,
      h,
      meets48: w >= 48 && h >= 48,
      meets44: w >= 44 && h >= 44,
      disabled,
      top: Math.round(r.top),
      bottom: Math.round(r.bottom),
      left: Math.round(r.left),
      right: Math.round(r.right),
      clippedRight: r.right > (hoja ? hoja.getBoundingClientRect().right + 1 : document.documentElement.clientWidth + 1),
    });
  }

  // 3. Contraste de elementos de texto visibles
  const textChecks = [];
  const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
  const seenEls = new Set();
  let node;
  while ((node = walker.nextNode())) {
    if (!node.nodeValue || !node.nodeValue.trim()) continue;
    const el = node.parentElement;
    if (!el || seenEls.has(el) || !isVisible(el)) continue;
    seenEls.add(el);
    const st = getComputedStyle(el);
    const fgRaw = parseRgba(st.color);
    if (!fgRaw) continue;
    // Aplicar opacidad heredada del elemento o ancestros
    let opacity = 1;
    let cur = el;
    while (cur && cur.nodeType === 1) {
      opacity *= parseFloat(getComputedStyle(cur).opacity || '1');
      cur = cur.parentElement;
    }
    const bg = effectiveBg(el);
    const fg = blend([fgRaw[0], fgRaw[1], fgRaw[2], fgRaw[3] * opacity], bg);
    const ratio = Math.round(contrastRatio(fg, bg) * 100) / 100;
    const fontSize = parseFloat(st.fontSize);
    const fontWeight = parseInt(st.fontWeight, 10) || 400;
    const isLarge = fontSize >= 24 || (fontSize >= 18.66 && fontWeight >= 700);
    const threshold = isLarge ? 3.0 : 4.5;
    const disabled = Boolean(el.closest('button:disabled, input:disabled, textarea:disabled, select:disabled, fieldset:disabled'));
    textChecks.push({
      selector: cssPath(el),
      text: el.innerText.replace(/\\s+/g, ' ').trim().slice(0, 50),
      fg: rgbHex(fg),
      bg: rgbHex(bg),
      opacity: Math.round(opacity * 100) / 100,
      fontSize: Math.round(fontSize * 10) / 10,
      fontWeight,
      isLarge,
      threshold,
      ratio,
      passes: ratio >= threshold,
      disabled,
    });
  }

  const enabledText = textChecks.filter(t => !t.disabled);
  const minContrast = enabledText.length
    ? enabledText.reduce((m, x) => (x.ratio < m.ratio ? x : m), enabledText[0])
    : null;
  const contrastFails = enabledText.filter(t => !t.passes);
  const disabledContrastFails = textChecks.filter(t => t.disabled && !t.passes);

  // 4. Semántica de diálogos, encabezados y avisos
  const h1Count = scope.querySelectorAll('h1').length;
  const headings = [...scope.querySelectorAll('h1,h2,h3,h4')].map(h => ({
    tag: h.tagName.toLowerCase(),
    text: h.innerText.replace(/\\s+/g, ' ').trim().slice(0, 50),
  }));
  const avisos = [...document.querySelectorAll('.aviso')].map(a => ({
    text: a.innerText.replace(/\\s+/g, ' ').trim(),
    role: a.getAttribute('role'),
    ariaLive: a.getAttribute('aria-live'),
  }));
  const hojaInfo = hoja
    ? {
        role: hoja.getAttribute('role'),
        ariaModal: hoja.getAttribute('aria-modal'),
        ariaLabel: hoja.getAttribute('aria-label'),
      }
    : null;

  return {
    scope: hoja ? 'hoja' : 'body',
    viewport: { width: window.innerWidth, height: window.innerHeight },
    docOverflow,
    hojaOverflow,
    controlsTotal: controls.length,
    controlsMeeting48: controls.filter(c => c.meets48).length,
    controlsMeeting44: controls.filter(c => c.meets44).length,
    controlsBelow48: controls.filter(c => !c.meets48),
    smallestControl: controls.length
      ? controls.reduce((m, c) => (Math.min(c.w, c.h) < Math.min(m.w, m.h) ? c : m), controls[0])
      : null,
    controlsWithoutAccName: controls.filter(c => !c.accName),
    clippedControls: controls.filter(c => c.clippedRight),
    minContrast,
    contrastFails,
    disabledContrastFailsCount: disabledContrastFails.length,
    h1Count,
    headings,
    avisos,
    hojaInfo,
    visibleTextSample: (scope.innerText || '').slice(0, 600),
  };
})()`;

async function auditTabOrder(browser, steps = 16) {
  // Quitar foco actual
  await browser.eval('if (document.activeElement && document.activeElement.blur) document.activeElement.blur();');
  await sleep(50);

  const visited = [];
  let leakedOutsideHoja = false;
  const hasHoja = await browser.eval('Boolean(document.querySelector(".hoja"))');

  for (let i = 0; i < steps; i++) {
    await browser.pressKey('Tab', 'Tab', 9);
    const info = await browser.eval(`(() => {
      const el = document.activeElement;
      if (!el || el === document.body || el === document.documentElement) return null;
      const st = getComputedStyle(el);
      const hoja = document.querySelector('.hoja');
      const insideHoja = hoja ? hoja.contains(el) : true;
      const outlineWidth = parseFloat(st.outlineWidth) || 0;
      const hasOutline = st.outlineStyle !== 'none' && outlineWidth > 0;
      const hasBoxShadow = st.boxShadow && st.boxShadow !== 'none';
      const matchesFocusVisible = el.matches(':focus-visible');
      let sel = el.tagName.toLowerCase();
      if (el.classList.length) sel += '.' + [...el.classList].slice(0, 3).join('.');
      return {
        selector: sel,
        text: (el.innerText || el.getAttribute('aria-label') || el.getAttribute('placeholder') || '').replace(/\\s+/g, ' ').trim().slice(0, 45),
        insideHoja,
        outlineStyle: st.outlineStyle,
        outlineWidth: st.outlineWidth,
        outlineColor: st.outlineColor,
        hasOutline,
        hasBoxShadow,
        matchesFocusVisible,
      };
    })()`);
    if (!info) continue;
    if (hasHoja && !info.insideHoja) leakedOutsideHoja = true;
    visited.push(info);
  }

  let escapeClosedHoja = null;
  if (hasHoja) {
    // No cerramos la hoja aquí para no romper el flujo; lo probaremos explícitamente al final de una hoja.
  }

  return {
    steps: visited.length,
    leakedOutsideHoja,
    withoutVisibleOutline: visited.filter((v) => !v.hasOutline && !v.hasBoxShadow),
    sample: visited.slice(0, 12),
  };
}

async function auditScreen(browser, id, label, { take200Shot = true } = {}) {
  console.log(`Auditando ${id} (${label})...`);
  // 1. Móvil 390x844
  await browser.setViewport(390, 844, true, 2);
  await browser.eval('document.documentElement.style.fontSize = "";');
  await sleep(200);
  const mobile390 = await browser.eval(DOM_AUDIT_FN);
  await browser.screenshot(`${id}-390.png`, false);

  // Orden de Tab en 390
  const tabOrder = await auditTabOrder(browser, 18);

  // 2. Ampliación de texto al 200 % en 390x844 (WCAG 1.4.4 y ESPECIFICACION.md)
  await browser.eval('document.documentElement.style.fontSize = "200%";');
  await sleep(250);
  const textZoom200 = await browser.eval(DOM_AUDIT_FN);
  if (take200Shot) {
    await browser.screenshot(`${id}-200texto.png`, false);
  }
  await browser.eval('document.documentElement.style.fontSize = "";');
  await sleep(150);

  // 3. Ampliación de página al 200 % (viewport CSS 195x422 equivalente a zoom 200% sobre 390x844)
  await browser.setViewport(195, 422, true, 4);
  await sleep(200);
  const pageZoom200 = await browser.eval(DOM_AUDIT_FN);

  // 4. Escritorio 1280x900
  await browser.setViewport(1280, 900, false, 1);
  await sleep(200);
  const desktop1280 = await browser.eval(DOM_AUDIT_FN);
  await browser.screenshot(`${id}-1280.png`, false);

  // Volver a móvil 390 para la siguiente acción
  await browser.setViewport(390, 844, true, 2);

  return {
    id,
    label,
    mobile390,
    tabOrder,
    textZoom200: {
      docOverflow: textZoom200.docOverflow,
      hojaOverflow: textZoom200.hojaOverflow,
      clippedControls: textZoom200.clippedControls,
    },
    pageZoom200: {
      docOverflow: pageZoom200.docOverflow,
      hojaOverflow: pageZoom200.hojaOverflow,
      clippedControls: pageZoom200.clippedControls,
    },
    desktop1280: {
      docOverflow: desktop1280.docOverflow,
      hojaOverflow: desktop1280.hojaOverflow,
      controlsTotal: desktop1280.controlsTotal,
      controlsMeeting48: desktop1280.controlsMeeting48,
      minContrast: desktop1280.minContrast,
    },
  };
}

async function clickByText(browser, text) {
  const ok = await browser.eval(`(() => {
    const target = ${JSON.stringify(text)}.toLowerCase();
    const els = [...document.querySelectorAll('button, a, label')];
    const el = els.find(e => (e.innerText || e.getAttribute('aria-label') || '').toLowerCase().includes(target));
    if (!el) return false;
    el.click();
    return true;
  })()`);
  if (!ok) throw new Error(`No se encontró elemento clicable con texto: ${text}`);
  await sleep(400);
}

async function fillInputByPlaceholder(browser, placeholderSubstr, value) {
  const ok = await browser.eval(`(() => {
    const needle = ${JSON.stringify(placeholderSubstr)}.toLowerCase();
    const el = [...document.querySelectorAll('input, textarea')].find(
      e => (e.placeholder || '').toLowerCase().includes(needle)
    );
    if (!el) return false;
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
    setter.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  if (!ok) throw new Error(`No se encontró campo con placeholder "${placeholderSubstr}"`);
  await sleep(150);
}

async function main() {
  await fs.mkdir(SHOTS_DIR, { recursive: true });
  const browser = new CdpBrowser(CDP_PORT, PROFILE_DIR);
  const report = {
    timestamp: new Date().toISOString(),
    url: APP_URL,
    screens: [],
    darkModeCheck: null,
    escapeKeyCheck: null,
    gpsDeniedMessage: null,
    consoleErrors: [],
    pageErrors: [],
  };

  try {
    await browser.start();
    await browser.setColorScheme('light');
    await browser.setViewport(390, 844, true, 2);

    // a) Alta
    await browser.goto(APP_URL);
    await browser.waitText('Abrir cuaderno');
    report.screens.push(await auditScreen(browser, '01-alta', 'Alta (Abrir cuaderno)'));

    // Crear cuaderno sintético
    await fillInputByPlaceholder(browser, 'Cuaderno del Pas', 'Cuaderno Pas Auditoría');
    await fillInputByPlaceholder(browser, 'Tu nombre', 'Naturalista Prueba');
    await clickByText(browser, 'Abrir cuaderno');
    await browser.waitText('Empezar salida');

    // b) Inicio
    report.screens.push(await auditScreen(browser, '02-inicio', 'Inicio'));

    // Comprobar modo oscuro en Inicio
    await browser.setColorScheme('dark');
    await browser.setViewport(390, 844, true, 2);
    const darkInicio = await browser.eval(DOM_AUDIT_FN);
    await browser.screenshot('02-inicio-oscuro-390.png', false);
    report.darkModeCheck = {
      screen: '02-inicio',
      minContrast: darkInicio.minContrast,
      contrastFails: darkInicio.contrastFails,
    };
    await browser.setColorScheme('light');

    // e) Cuenta y sincronización (PantallaNube)
    await clickByText(browser, 'Cuenta y sincronización');
    await browser.waitText('Cuenta y sincronización');
    await sleep(300);
    report.screens.push(await auditScreen(browser, '06-nube', 'Cuenta y sincronización (PantallaNube)'));
    // Probar Escape en PantallaNube (que usa Hoja)
    await browser.pressKey('Escape', 'Escape', 27);
    await sleep(200);
    const closedByEscape = await browser.eval('!document.querySelector(".hoja")');
    report.escapeKeyCheck = { screen: '06-nube', closedByEscape };
    if (!closedByEscape) {
      await browser.eval('document.querySelector(".hoja button[aria-label=Cerrar]")?.click()');
      await sleep(300);
    }

    // f1) Series (PantallaSeries)
    await clickByText(browser, '¿Qué he visto aquí');
    await browser.waitText('Series');
    await sleep(300);
    report.screens.push(await auditScreen(browser, '07-series', 'Series (PantallaSeries)'));
    await browser.eval('document.querySelector(".hoja button[aria-label=Cerrar]")?.click()');
    await sleep(300);

    // f2) Modelos y fichas (PantallaModelos)
    await clickByText(browser, 'Modelos y fichas');
    await browser.waitText('Modelos');
    await sleep(300);
    report.screens.push(await auditScreen(browser, '08-modelos', 'Modelos y fichas (PantallaModelos)'));
    await browser.eval('document.querySelector(".hoja button[aria-label=Cerrar]")?.click()');
    await sleep(300);

    // c) Salida abierta: primero sin GPS (para ver estado buscando/denegado)
    await fillInputByPlaceholder(browser, 'Vega de Pas', 'Vega de Pas, río Pandillo');
    await clickByText(browser, 'Empezar salida');
    await browser.waitText('Vega de Pas, río Pandillo');
    await sleep(400);

    // Abrir Observación SIN arreglo GPS para capturar el aviso de sin posición
    await clickByText(browser, 'Observación');
    await browser.waitText('Guardar observación');
    await sleep(300);
    const gpsNoFixAudit = await browser.eval(`(() => {
      const gpsEl = document.querySelector('.gps');
      const ayuda = document.querySelector('.hoja-pie .ayuda');
      const btn = document.querySelector('.hoja-pie .primario');
      return {
        gpsText: gpsEl ? gpsEl.innerText.replace(/\\s+/g, ' ').trim() : null,
        ayudaText: ayuda ? ayuda.innerText.replace(/\\s+/g, ' ').trim() : null,
        saveDisabled: btn ? btn.disabled : null,
      };
    })()`);
    report.gpsDeniedMessage = gpsNoFixAudit;
    await browser.screenshot('05-observacion-sin-gps-390.png', false);

    // Ahora conceder permiso de geolocalización e inyectar posición GPS simulada vía CDP.
    // Nota: useGps() no reintenta tras PERMISSION_DENIED mientras la salida siga abierta,
    // así que comprobamos si se recupera solo y luego recargamos para auditar con arreglo GPS.
    await browser.send('Browser.grantPermissions', {
      origin: 'http://127.0.0.1:5181',
      permissions: ['geolocation'],
    });
    await browser.send('Emulation.setGeolocationOverride', {
      latitude: 43.15812,
      longitude: -3.78145,
      accuracy: 8,
    });
    await sleep(600);
    const recoveredWithoutReload = await browser.eval(`(() => {
      const gpsEl = document.querySelector('.gps');
      return gpsEl ? gpsEl.innerText.replace(/\\s+/g, ' ').trim() : null;
    })()`);
    report.gpsDeniedMessage.afterGrantWithoutReload = recoveredWithoutReload;

    // Recargar para que useGps() arranque ya con permiso concedido
    await browser.goto(APP_URL);
    await browser.waitText('Vega de Pas, río Pandillo');
    await sleep(600);
    await clickByText(browser, 'Observación');
    await browser.waitText('Guardar observación');
    await sleep(400);

    // Auditar d2) Nueva observación (con GPS)
    report.screens.push(await auditScreen(browser, '05-observacion', 'Nueva observación (HojaObservacion)'));

    // Guardar una observación sintética para enriquecer la salida
    await fillInputByPlaceholder(browser, 'Bajo el puente', 'Petirrojo cantando en avellano junto al río');
    await clickByText(browser, 'Guardar observación');
    await browser.waitText('Petirrojo cantando');
    await sleep(300);

    // Auditar d1) Nueva nota
    await clickByText(browser, 'Nota');
    await browser.waitText('Guardar nota');
    await sleep(250);
    report.screens.push(await auditScreen(browser, '04-nota', 'Nueva nota (HojaNota)'));

    // Guardar nota sintética
    await fillInputByPlaceholder(browser, 'Sin arreglo bajo el hayedo', 'Cielo cubierto, ligera brisa del norte.');
    await clickByText(browser, 'Guardar nota');
    await browser.waitText('Cielo cubierto');
    await sleep(300);

    // Auditar c) Salida abierta (con 1 observación + 1 nota + GPS activo)
    report.screens.push(await auditScreen(browser, '03-salida', 'Salida abierta (PantallaSalida)'));

    report.consoleErrors = browser.consoleErrors;
    report.pageErrors = browser.pageErrors;

    await fs.writeFile(
      path.join(SHOTS_DIR, 'medidas-e.json'),
      JSON.stringify(report, null, 2),
      'utf8',
    );
    console.log('OK: medidas guardadas en relevo-gemini/capturas-e/medidas-e.json');
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error('ERROR:', err);
  process.exit(1);
});
