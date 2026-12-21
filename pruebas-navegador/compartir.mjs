// Adaptado del banco de Gemini (relevo-gemini/B y E): pila local `cuaderno-campo` (55321/55324),
// servidor de desarrollo en 127.0.0.1:5181 (`npm run desarrollo -- --host 127.0.0.1 --port 5181`)
// y Edge headless con perfil temporal. LAB = carpeta de trabajo (CDC_LAB o el temporal del sistema).
import { tmpdir as __tmp } from 'node:os';
const LAB = process.env.CDC_LAB ?? (__tmp().replace(/\\/g, '/') + '/cdc-b-lectora');
// Lab browser driver for Task B (sharing a full notebook between two fictitious accounts).
// Uses two isolated Edge headless profiles over CDP, Vite dev server on 127.0.0.1:5181,
// and local Supabase on 127.0.0.1:55321 + Mailpit on 127.0.0.1:55324.

import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const LAB_DIR = LAB;
const SHOTS_DIR = path.join(LAB_DIR, 'capturas');
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const APP_URL = process.env.CDC_URL ?? 'http://127.0.0.1:5181/cuaderno-campo/';
// La pila es la que esté arrancada en esta copia de trabajo: sus puertos salen de ella, no de aquí.
const PILA = JSON.parse((await import('node:child_process')).execSync('npx supabase status -o json', { cwd: ROOT, stdio: ['ignore','pipe','ignore'] }).toString().replace(/^[^{]*/, ''));
const SUPA_URL = PILA.API_URL;
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(SUPA_URL)) throw new Error(`solo contra la pila local, no contra ${SUPA_URL}`);
const SUPA_SECRET = PILA.SECRET_KEY ?? PILA.SERVICE_ROLE_KEY;
const MAILPIT = PILA.MAILPIT_URL ?? PILA.INBUCKET_URL;

async function provisionLocalUser(email) {
  const res = await fetch(`${SUPA_URL}/auth/v1/admin/users`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: SUPA_SECRET,
      Authorization: `Bearer ${SUPA_SECRET}`,
    },
    body: JSON.stringify({ email, email_confirm: true }),
  });
  if (!res.ok) throw new Error(`Failed to provision ${email}: ${res.status} ${await res.text()}`);
  return res.json();
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class CdpBrowser {
  constructor(name, port, profileDir) {
    this.name = name;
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
        '--window-size=1024,900',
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
    if (!wsUrl) throw new Error(`Edge (${this.name}) did not expose CDP on ${this.port}`);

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
    await this.send('Emulation.setDeviceMetricsOverride', {
      width: 1024,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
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
      throw new Error(`Eval error (${this.name}): ${r.exceptionDetails.exception?.description || r.exceptionDetails.text}`);
    }
    return r.result?.value;
  }

  async goto(url) {
    await this.send('Page.navigate', { url });
    await sleep(1500);
  }

  async text() {
    return (await this.eval('document.body ? document.body.innerText : ""')) || '';
  }

  async waitText(substr, timeoutMs = 15000) {
    const t0 = Date.now();
    const needle = substr.toLowerCase();
    while (Date.now() - t0 < timeoutMs) {
      const txt = await this.text();
      if (txt.toLowerCase().includes(needle)) return txt;
      await sleep(300);
    }
    const last = await this.text();
    throw new Error(`[${this.name}] Timeout waiting for "${substr}". Current text:\n${last.slice(0, 800)}`);
  }

  async clickButton(labelMatch, exact = false) {
    const needle = labelMatch.toLowerCase();
    const ok = await this.eval(`(() => {
      const btns = Array.from(document.querySelectorAll('button'));
      const target = btns.find((b) => {
        if (b.disabled) return false;
        const t = (b.innerText || b.textContent || '').trim().toLowerCase();
        const a = (b.getAttribute('aria-label') || '').trim().toLowerCase();
        return ${exact
          ? `t === ${JSON.stringify(needle)} || a === ${JSON.stringify(needle)}`
          : `t.includes(${JSON.stringify(needle)}) || a.includes(${JSON.stringify(needle)})`};
      });
      if (!target) return null;
      target.scrollIntoView({ block: 'center' });
      target.click();
      return (target.innerText || target.getAttribute('aria-label') || target.textContent || '').trim();
    })()`);
    if (!ok) {
      const all = await this.eval(`Array.from(document.querySelectorAll('button')).map(b => ({t:(b.innerText||'').trim(), a:b.getAttribute('aria-label')||'', d:b.disabled}))`);
      throw new Error(`[${this.name}] Button "${labelMatch}" not found/enabled. Available: ${JSON.stringify(all)}`);
    }
    await sleep(450);
    return ok;
  }

  async checkByLabel(labelSubstr) {
    const needle = labelSubstr.toLowerCase();
    const ok = await this.eval(`(() => {
      const labels = Array.from(document.querySelectorAll('label'));
      const lab = labels.find((l) => (l.innerText || '').toLowerCase().includes(${JSON.stringify(needle)}));
      const el = lab ? lab.querySelector('input[type="checkbox"]') : null;
      if (!el) return false;
      if (!el.checked) el.click();
      return true;
    })()`);
    if (!ok) throw new Error(`[${this.name}] Checkbox for "${labelSubstr}" not found`);
    await sleep(250);
  }

  async fillInputByLabel(labelSubstr, value) {
    const needle = labelSubstr.toLowerCase();
    const ok = await this.eval(`(() => {
      const labels = Array.from(document.querySelectorAll('label'));
      const lab = labels.find((l) => (l.innerText || '').toLowerCase().includes(${JSON.stringify(needle)}));
      const el = lab ? lab.querySelector('input, textarea, select') : null;
      if (!el) return false;
      const proto = el.tagName === 'TEXTAREA'
        ? HTMLTextAreaElement.prototype
        : el.tagName === 'SELECT'
          ? HTMLSelectElement.prototype
          : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
      setter.call(el, ${JSON.stringify(value)});
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`);
    if (!ok) throw new Error(`[${this.name}] Input for label "${labelSubstr}" not found`);
    await sleep(250);
  }

  async fillInputByPlaceholder(phSubstr, value) {
    const ok = await this.eval(`(() => {
      const el = Array.from(document.querySelectorAll('input, textarea')).find((i) => (i.placeholder || '').includes(${JSON.stringify(phSubstr)}));
      if (!el) return false;
      const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
      setter.call(el, ${JSON.stringify(value)});
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`);
    if (!ok) throw new Error(`[${this.name}] Input with placeholder "${phSubstr}" not found`);
    await sleep(250);
  }

  async screenshot(filename) {
    const { data } = await this.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
    await fs.writeFile(path.join(SHOTS_DIR, filename), Buffer.from(data, 'base64'));
  }

  async close() {
    try { this.ws?.close(); } catch {}
    try { this.proc?.kill('SIGKILL'); } catch {}
  }
}

async function clearMailpit() {
  await fetch(`${MAILPIT}/api/v1/messages`, { method: 'DELETE' }).catch(() => {});
}

async function fetchOtpFor(email, timeoutMs = 15000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const res = await fetch(`${MAILPIT}/api/v1/messages`);
    const data = await res.json();
    const msg = (data.messages || []).find((m) =>
      (m.To || []).some((to) => (to.Address || '').toLowerCase() === email.toLowerCase()),
    );
    if (msg) {
      const fullRes = await fetch(`${MAILPIT}/api/v1/message/${msg.ID}`);
      const full = await fullRes.json();
      const body = `${full.Text || ''}\n${full.HTML || ''}`;
      const match = body.match(/\b(\d{6,8})\b/);
      if (match) return match[1];
    }
    await sleep(400);
  }
  throw new Error(`Timeout waiting for OTP email to ${email}`);
}

async function signInViaUi(browser, email) {
  await clearMailpit();
  await browser.fillInputByLabel('Tu correo', email);
  await browser.clickButton('Pedir código de acceso');
  await browser.waitText('código de ocho');
  const code = await fetchOtpFor(email);
  await browser.fillInputByLabel('Código', code);
  await browser.clickButton('Entrar', true);
  await browser.waitText(email);
  return code;
}

const log = [];
const record = async (step, who, note, browser, shotName) => {
  const txt = await browser.text();
  if (shotName) await browser.screenshot(shotName);
  log.push({ step, who, note, shot: shotName, snippet: txt.slice(0, 1200) });
  console.log(`[STEP ${step}] (${who}) ${note}`);
};

async function main() {
  await fs.mkdir(SHOTS_DIR, { recursive: true });
  const suffix = Date.now().toString(36);
  const anaEmail = `ana.${suffix}@prueba.invalid`;
  const bertaEmail = `berta.${suffix}@prueba.invalid`;
  await provisionLocalUser(anaEmail);
  await provisionLocalUser(bertaEmail);

  const ana = new CdpBrowser('ana', 9640, path.join(LAB_DIR, 'perfil-ana'));
  const berta = new CdpBrowser('berta', 9641, path.join(LAB_DIR, 'perfil-berta'));

  try {
    await ana.start();
    await berta.start();

    // --- Setup Ana: open app, declare notebook, add observation, activate sync, invite Berta ---
    await ana.goto(APP_URL);
    await ana.waitText('Abrir cuaderno');
    await ana.fillInputByLabel('Nombre del cuaderno', 'Cuaderno Pas Compartido');
    await ana.fillInputByLabel('Observador', 'Ana Prueba');
    await ana.clickButton('Abrir cuaderno');
    await ana.waitText('Cuenta y sincronización');

    // Start outing and add a note
    await ana.clickButton('Empezar salida');
    await ana.waitText('Nota');
    await ana.clickButton('Nota');
    await ana.waitText('Guardar nota');
    await ana.eval(`(() => {
      const ta = document.querySelector('textarea');
      if (!ta) throw new Error('textarea not found');
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
      setter.call(ta, 'Nota inicial de Ana en el Pas.');
      ta.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await sleep(200);
    await ana.clickButton('Guardar nota');
    await ana.waitText('Nota inicial de Ana en el Pas.');

    // Go to Cuenta y sincronización
    await ana.clickButton('Volver');
    await ana.waitText('Cuenta y sincronización');
    await ana.clickButton('Cuenta y sincronización');
    await ana.waitText('Pedir código de acceso');

    // Sign in Ana via real OTP
    await signInViaUi(ana, anaEmail);
    await ana.waitText('Activar la sincronización');
    await ana.checkByLabel('He visto qué va a salir');
    await ana.clickButton('Activar la sincronización');
    await ana.waitText('Compartir', 20000);

    // Step 1: Ana invites Berta as editor
    await ana.fillInputByLabel('Invitar a', bertaEmail);
    await ana.fillInputByLabel('Podrá', 'editor');
    await ana.clickButton('Invitar', true);
    await ana.waitText('Invitación creada');
    await record(1, 'ana', `Invita a ${bertaEmail} como editor`, ana, 'paso-01-ana-invita.png');

    // Step 2: Berta opens app, creates her own notebook, signs in, sees & accepts invitation
    await berta.goto(APP_URL);
    await berta.waitText('Abrir cuaderno');
    await berta.fillInputByLabel('Nombre del cuaderno', 'Cuaderno propio de Berta');
    await berta.fillInputByLabel('Observador', 'Berta Prueba');
    await berta.clickButton('Abrir cuaderno');
    await berta.waitText('Cuenta y sincronización');
    await berta.clickButton('Cuenta y sincronización');
    await berta.waitText('Pedir código de acceso');

    await signInViaUi(berta, bertaEmail);
    await berta.waitText('Te invitan a un cuaderno');
    await record(2, 'berta', 'Ve la invitación pendiente en Cuenta y sincronización', berta, 'paso-02a-berta-invitacion.png');

    await berta.clickButton('Aceptar', true);
    await berta.waitText('Invitación aceptada');
    await sleep(1000);
    let bertaTxtAfterAccept = await berta.text();
    const appearedImmediately = bertaTxtAfterAccept.includes('Cuaderno Pas Compartido');
    if (!appearedImmediately) {
      await berta.goto(APP_URL);
      await berta.waitText('Cuenta y sincronización');
      await berta.clickButton('Cuenta y sincronización');
      await berta.waitText('Cuaderno Pas Compartido');
    }
    await record(2, 'berta', `Acepta invitación (aparece sin recargar: ${appearedImmediately})`, berta, 'paso-02b-berta-aceptada.png');

    // Step 3: Berta opens the shared notebook on this device and consults Ana's note
    await berta.clickButton('Abrir en este aparato');
    await berta.waitText('Nota inicial de Ana en el Pas.', 25000);
    const bertaSeesAna = (await berta.text()).includes('Nota inicial de Ana en el Pas.');
    await record(3, 'berta', `Abre cuaderno compartido y consulta los apuntes de Ana directamente en la salida abierta (ve nota de Ana=${bertaSeesAna})`, berta, 'paso-03-berta-consulta.png');

    // Step 4: Berta modifies as editor (adds a note)
    await berta.waitText('Nota');
    await berta.clickButton('Nota de paisaje', true);
    await berta.waitText('Guardar nota');
    await berta.eval(`(() => {
      const ta = document.querySelector('textarea');
      if (!ta) throw new Error('textarea not found');
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
      setter.call(ta, 'Apunte de Berta como editora.');
      ta.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await sleep(200);
    await berta.clickButton('Guardar nota');
    await berta.waitText('Apunte de Berta como editora.');
    await berta.clickButton('Volver');
    await berta.waitText('Cuenta y sincronización');
    await berta.clickButton('Cuenta y sincronización');
    await berta.waitText('Sincronizar ahora');
    await berta.clickButton('Sincronizar ahora');
    await sleep(2500);
    await record(4, 'berta', 'Añade nota como editora y sincroniza', berta, 'paso-04a-berta-edita.png');

    // Ana syncs and sees Berta's note
    await ana.clickButton('Sincronizar ahora');
    await sleep(2500);
    await ana.clickButton('Cerrar');
    await ana.waitText('Cuaderno Pas Compartido');
    await ana.eval(`(() => {
      const btn = Array.from(document.querySelectorAll('button')).find((b) => {
        const t = (b.innerText || '').trim().toLowerCase();
        return (t.includes('en curso') || t.includes('salida abierta') || t.includes('seguir') || t.includes('nota')) && !t.includes('cuenta y sincronización') && !t.includes('empezar salida');
      });
      if (btn) btn.click();
    })()`);
    await sleep(1200);
    const anaSeesBerta = (await ana.text()).includes('Apunte de Berta como editora.');
    await record(4, 'ana', `Recibe apunte de Berta (visible: ${anaSeesBerta})`, ana, 'paso-04b-ana-recibe.png');

    // Step 5: Ana lowers Berta's role from editor to lector
    await ana.goto(APP_URL);
    await sleep(1000);
    if (!(await ana.text()).toLowerCase().includes('cuenta y sincronización')) {
      await ana.clickButton('Volver');
    }
    await ana.waitText('Cuenta y sincronización');
    await ana.clickButton('Cuenta y sincronización');
    await ana.waitText('Pasar a lectura');
    await ana.clickButton('Pasar a lectura');
    await sleep(2000);
    const anaRoleAfter = await ana.text();
    await record(5, 'ana', `Baja el papel de Berta a solo lectura (muestra 'Solo lectura' sin recargar: ${anaRoleAfter.toLowerCase().includes('solo lectura')})`, ana, 'paso-05-ana-baja-rol.png');

    // Step 6: Berta syncs and tries to modify as lector
    await berta.clickButton('Sincronizar ahora');
    await sleep(2500);
    const bertaNubeLector = await berta.text();
    await berta.clickButton('Cerrar');
    await sleep(1000);
    if (!(await berta.text()).includes('Nota inicial de Ana en el Pas.')) {
      await berta.eval(`(() => {
        const btn = Array.from(document.querySelectorAll('button')).find((b) => {
          const t = (b.innerText || '').trim().toLowerCase();
          return (t.includes('en curso') || t.includes('salida abierta') || t.includes('seguir') || t.includes('nota')) && !t.includes('cuenta y sincronización') && !t.includes('empezar salida');
        });
        if (btn) btn.click();
      })()`);
      await sleep(1000);
    }
    const avisoSalidaLectora = (await berta.text()).includes('se queda en este aparato y no\n      sube') || /se queda en este aparato y no\s+sube a la nube/.test(await berta.text());
    let bertaCouldAddNote = false;
    try {
      await berta.clickButton('Nota de paisaje', true);
      await berta.waitText('Guardar nota', 4000);
      await berta.eval(`(() => {
        const ta = document.querySelector('textarea');
        if (!ta) throw new Error('textarea not found');
        const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
        setter.call(ta, 'Intento de edición de Berta ya como lectora.');
        ta.dispatchEvent(new Event('input', { bubbles: true }));
      })()`);
      await sleep(200);
      await berta.clickButton('Guardar nota');
      await sleep(1000);
      bertaCouldAddNote = (await berta.text()).includes('Intento de edición de Berta ya como lectora.');
    } catch (e) {
      console.log('Berta note attempt error:', e.message);
    }
    await berta.clickButton('Volver');
    await berta.waitText('Cuenta y sincronización');
    await berta.clickButton('Cuenta y sincronización');
    await berta.clickButton('Sincronizar ahora');
    await sleep(2500);
    const avisoNubeLectora = /no sube a la nube/.test(await berta.text());
    console.log('COMPROBACION_G_B_01', JSON.stringify({ avisoSalidaLectora, avisoNubeLectora }));
    if (!avisoSalidaLectora || !avisoNubeLectora) process.exitCode = 3;
    await record(6, 'berta', `Intenta modificar siendo lectora (papel previo en UI contiene 'Solo lectura': ${bertaNubeLector.toLowerCase().includes('solo lectura')}, guardó local: ${bertaCouldAddNote}) y sincroniza`, berta, 'paso-06-berta-lectora-intenta.png');

    // Step 7: Ana withdraws Berta's access
    await ana.goto(APP_URL);
    await sleep(1000);
    if (!(await ana.text()).toLowerCase().includes('cuenta y sincronización')) {
      await ana.clickButton('Volver');
    }
    await ana.waitText('Cuenta y sincronización');
    await ana.clickButton('Cuenta y sincronización');
    await ana.waitText('Retirar acceso');
    await ana.clickButton('Retirar acceso');
    await ana.waitText('ya no tiene acceso');
    await record(7, 'ana', 'Retira el acceso a Berta', ana, 'paso-07-ana-retira.png');

    // Step 8: Berta tries to sync after losing access, checks message, local copy, and pending notes
    await berta.clickButton('Sincronizar ahora');
    await sleep(2500);
    await record(8, 'berta', 'Estado en Cuenta y sincronización tras perder acceso', berta, 'paso-08a-berta-sin-acceso-nube.png');

    await berta.clickButton('Cerrar');
    await sleep(1000);
    if (!(await berta.text()).includes('Nota inicial de Ana en el Pas.')) {
      await berta.eval(`(() => {
        const btn = Array.from(document.querySelectorAll('button')).find((b) => {
          const t = (b.innerText || '').trim().toLowerCase();
          return (t.includes('en curso') || t.includes('salida abierta') || t.includes('seguir') || t.includes('nota')) && !t.includes('cuenta y sincronización') && !t.includes('empezar salida');
        });
        if (btn) btn.click();
      })()`);
      await sleep(1000);
    }
    const bertaFinalText = await berta.text();
    const keepsAnaNote = bertaFinalText.includes('Nota inicial de Ana en el Pas.');
    const keepsEditorNote = bertaFinalText.includes('Apunte de Berta como editora.');
    const keepsPendingNote = bertaFinalText.includes('Intento de edición de Berta ya como lectora.');
    await record(8, 'berta', `Copia local tras retirada (Ana=${keepsAnaNote}, editora=${keepsEditorNote}, pendiente=${keepsPendingNote})`, berta, 'paso-08b-berta-copia-local.png');

    await fs.writeFile(
      path.join(SHOTS_DIR, 'resumen-b.json'),
      JSON.stringify({
        anaEmail,
        bertaEmail,
        anaConsoleErrors: ana.consoleErrors,
        anaPageErrors: ana.pageErrors,
        bertaConsoleErrors: berta.consoleErrors,
        bertaPageErrors: berta.pageErrors,
        steps: log,
      }, null, 2),
    );
    console.log('DONE_OK');
  } finally {
    await ana.close();
    await berta.close();
  }
}

main().catch((e) => {
  console.error('FATAL:', e);
  process.exit(1);
});
