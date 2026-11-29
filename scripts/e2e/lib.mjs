// Headless Edge/Chrome driver over the DevTools Protocol. Plain Node 22+, no npm deps.
//   const b = await launch(); await b.open('test.html'); ... await b.close();
// Starts the static server (scripts/serve.mjs) when 127.0.0.1:5173 is down and stops it in close().
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
export const OUT_DIR = path.join(import.meta.dirname, 'out');
export const BASE = 'http://127.0.0.1:5173/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Browser-extension / tracking noise that is not an app error.
const NOISE = /chrome-extension:|moz-extension:|Tracking Prevention|sider\.ai|favicon\.ico/i;

function findBrowser() {
  const env = process.env.BROWSER_PATH;
  if (env) {
    if (fs.existsSync(env)) return env;
    throw new Error(`BROWSER_PATH not found: ${env}`);
  }
  const pf = process.env['ProgramFiles'];
  const pf86 = process.env['ProgramFiles(x86)'];
  const local = process.env.LOCALAPPDATA;
  const candidates = process.platform === 'win32' ? [
    pf86 && `${pf86}\\Microsoft\\Edge\\Application\\msedge.exe`,
    pf && `${pf}\\Microsoft\\Edge\\Application\\msedge.exe`,
    pf && `${pf}\\Google\\Chrome\\Application\\chrome.exe`,
    pf86 && `${pf86}\\Google\\Chrome\\Application\\chrome.exe`,
    local && `${local}\\Google\\Chrome\\Application\\chrome.exe`,
  ] : process.platform === 'darwin' ? [
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
  ] : [
    '/usr/bin/microsoft-edge', '/usr/bin/microsoft-edge-stable',
    '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium',
  ];
  const hit = candidates.filter(Boolean).find((p) => fs.existsSync(p));
  if (!hit) throw new Error('No Edge/Chrome found. Set BROWSER_PATH to the browser executable.');
  return hit;
}

async function serverUp() {
  try { return (await fetch(BASE, { signal: AbortSignal.timeout(1500) })).ok; } catch { return false; }
}

async function ensureServer() {
  if (await serverUp()) return null;
  const child = spawn(process.execPath, ['scripts/serve.mjs', '.', '5173'], { cwd: ROOT, stdio: 'ignore' });
  for (let i = 0; i < 40; i++) { if (await serverUp()) return child; await sleep(150); }
  child.kill();
  throw new Error('static server did not start on 127.0.0.1:5173');
}

function killTree(child) {
  if (child.exitCode !== null) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  else child.kill('SIGKILL');
}

export async function launch({ width = 1200, height = 900 } = {}) {
  const server = await ensureServer();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'mel-e2e-'));
  const proc = spawn(findBrowser(), [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
    '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--disable-extensions',
    '--disable-background-networking', `--window-size=${width},${height}`, 'about:blank',
  ], { stdio: 'ignore' });
  let ws;
  const cleanup = async () => {
    try { ws?.close(); } catch {}
    killTree(proc);
    for (let i = 0; i < 20 && proc.exitCode === null; i++) await sleep(100);
    for (let i = 0; i < 10; i++) {
      try { fs.rmSync(profile, { recursive: true, force: true }); break; } catch { await sleep(300); }
    }
    if (server) server.kill();
  };
  try {
    // --remote-debugging-port=0 makes the browser pick a free port and write it to DevToolsActivePort.
    let port;
    for (let i = 0; i < 80 && !port; i++) {
      try { port = Number(fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]); } catch { await sleep(150); }
    }
    if (!port) throw new Error('browser did not expose a debugging port');
    let target;
    for (let i = 0; i < 40 && !target; i++) {
      try { target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page'); } catch {}
      if (!target) await sleep(150);
    }
    if (!target) throw new Error('no page target');
    ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); });
  } catch (e) { await cleanup(); throw e; }

  let nextId = 0;
  const pending = new Map();
  const logs = [];
  let loadWaiters = [];
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id); pending.delete(m.id);
      if (m.error) p.rej(new Error(m.error.message)); else p.res(m.result);
    } else if (m.method === 'Page.loadEventFired') {
      loadWaiters.forEach((f) => f()); loadWaiters = [];
    } else if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params.exceptionDetails;
      logs.push('EXC: ' + (d.exception?.description || d.text));
    } else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
      logs.push('ERROR: ' + m.params.args.map((a) => a.value ?? a.description).join(' '));
    } else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') {
      logs.push(`LOG: ${m.params.entry.text} ${m.params.entry.url || ''}`);
    }
  });
  const send = (method, params = {}) => new Promise((res, rej) => {
    const id = ++nextId; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params }));
  });
  await Promise.all([send('Runtime.enable'), send('Log.enable'), send('Page.enable')]);
  // Trình duyệt có thể theo cài đặt "giảm chuyển động" của máy (hoạt ảnh, Hạt, chuyển câu bị tắt).
  // E2E_MOTION=1 ép bật chuyển động để chạy cả nhánh hoạt ảnh.
  if (process.env.E2E_MOTION === '1') {
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  }

  const b = {
    send, sleep,
    /** Console errors and exceptions since the last open(), without browser-extension noise. */
    errors: () => logs.filter((l) => !NOISE.test(l)),
    /** Run an async function body in the page; `return` a JSON-able value. */
    async ev(body) {
      const r = await send('Runtime.evaluate', { expression: `(async()=>{${body}\n})()`, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error('eval: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
      return r.result.value;
    },
    /** Navigate (relative to http://127.0.0.1:5173/) and wait for the load event. Clears the error log. */
    async open(url) {
      logs.length = 0;
      const loaded = new Promise((r) => loadWaiters.push(r));
      await send('Page.navigate', { url: /^https?:/.test(url) ? url : BASE + url });
      await Promise.race([loaded, sleep(10000)]);
    },
    async reload() {
      const loaded = new Promise((r) => loadWaiters.push(r));
      await send('Page.reload');
      await Promise.race([loaded, sleep(10000)]);
    },
    /** Poll until the page-side expression is truthy. Throws on timeout (message names what was awaited). */
    async waitUntil(expr, what = expr, ms = 8000) {
      const t = Date.now();
      while (Date.now() - t < ms) {
        if (await b.ev(`return !!(${expr})`)) return;
        await sleep(100);
      }
      throw new Error(`timeout waiting for ${what}`);
    },
    waitFor: (sel, ms) => b.waitUntil(`document.querySelector(${JSON.stringify(sel)})`, sel, ms),
    /** Wait for selector, then el.click() (a disabled button ignores it, like a real click). */
    async click(sel, ms) { await b.waitFor(sel, ms); await b.ev(`document.querySelector(${JSON.stringify(sel)}).click()`); },
    text: (sel) => b.ev(`return document.querySelector(${JSON.stringify(sel)})?.textContent.replace(/\\s+/g,' ').trim() ?? null`),
    count: (sel) => b.ev(`return document.querySelectorAll(${JSON.stringify(sel)}).length`),
    /** Wipe localStorage (and set `seed` = {key: string|object}) on the site's origin, via a 404 page so no app code runs. */
    async resetStorage(seed = {}) {
      await b.open('__blank');
      await b.ev(`localStorage.clear(); const s=${JSON.stringify(seed)}; for (const k in s) localStorage.setItem(k, typeof s[k]==='string' ? s[k] : JSON.stringify(s[k]));`);
    },
    /** Read a localStorage key; JSON-parsed when possible, else the raw string, null if absent. */
    async storage(key) {
      const raw = await b.ev(`return localStorage.getItem(${JSON.stringify(key)})`);
      try { return JSON.parse(raw); } catch { return raw; }
    },
    /** Screenshot to scripts/e2e/out/<name>.png; returns the path. */
    async shot(name) {
      const r = await send('Page.captureScreenshot', { format: 'png' });
      fs.mkdirSync(OUT_DIR, { recursive: true });
      const file = path.join(OUT_DIR, `${name}.png`);
      fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
      return file;
    },
    /** true: 390x844 phone viewport; false: 1200x900 desktop. */
    async mobile(on) {
      await send('Emulation.setDeviceMetricsOverride', on
        ? { width: 390, height: 844, deviceScaleFactor: 1, mobile: true }
        : { width, height, deviceScaleFactor: 1, mobile: false });
      await b.ev('await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))'); // let layout settle
    },
    /** [scrollWidth, innerWidth]; scrollWidth > innerWidth means horizontal scroll. */
    hscroll: () => b.ev('return [document.documentElement.scrollWidth, innerWidth]'),
    async close() { await cleanup(); },
  };
  await b.mobile(false);
  return b;
}
