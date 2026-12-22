// A headless browser to drive, for the tests in this folder. Needs Edge (or set BROWSER).
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const exe = process.env.BROWSER ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync('recordings', { recursive: true });

export async function browser(base, name, port, [w, h]) {
  const profile = mkdtempSync(join(tmpdir(), 'wingmates-'));
  // No extensions, sync or sign-in: a fresh Edge profile otherwise signs in by itself and pulls the owner's extensions.
  const proc = spawn(exe, ['--headless=new', '--disable-extensions', '--disable-sync', '--allow-browser-signin=false', '--no-first-run',
    '--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, `--window-size=${w},${h}`, 'about:blank'], { stdio: 'ignore' });
  let page;
  for (let i = 0; i < 60 && !page; i++) {
    try { page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page'); } catch { /* starting */ }
    if (!page) await sleep(200);
  }
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => { ws.onopen = r; });
  let id = 0;
  const waiting = new Map(), errors = [];
  const send = (method, params = {}) => new Promise((r) => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id) return waiting.get(m.id)(m.result ?? m.error);
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) errors.push(m.params.args.map((a) => a.value ?? a.description).join(' '));
  };
  await send('Page.enable'); await send('Runtime.enable'); await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  if (w < 500) await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true });
  const ev = async (body) => {
    const r = await send('Runtime.evaluate', { expression: `(async()=>{${body}})()`, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.exceptionDetails) throw new Error(`${name}: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`);
    return r.result?.value; // undefined while a page is loading
  };
  const until = async (cond, what, ms = 15000) => {
    for (const t = Date.now(); Date.now() - t < ms; await sleep(100)) if (await ev(`return !!(${cond})`)) return;
    await b.shot(`fail-${name}`);
    throw new Error(`${name}: gave up waiting for ${what}. Note: ${await ev(`return document.querySelector('#note').textContent`)}. ${errors.join(' | ')}`);
  };
  const b = {
    name, errors, ev, until, send,
    open: async (path) => { await send('Page.navigate', { url: base + path }); await until(`document.body?.dataset.screen === 'menu'`, 'the menu'); },
    shot: async (file) => writeFileSync(`recordings/${file}.png`, Buffer.from((await send('Page.captureScreenshot')).data, 'base64')),
    close: async () => { await send('Browser.close').catch(() => {}); await sleep(800); try { rmSync(profile, { recursive: true, force: true }); } catch { /* still closing */ } },
  };
  return b;
}
