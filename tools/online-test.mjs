// Two separate headless browsers play a whole online game, with a dropped connection and a page reload on the way.
//   node tools/online-test.mjs http://127.0.0.1:8787 12     (address, speed; the server needs the same PACE)
// Writes screenshots to recordings/ and prints a latency and desync log. Needs Edge (or set BROWSER).
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [base = 'http://127.0.0.1:8787', speed = '12', limit = '100'] = process.argv.slice(2);
const exe = process.env.BROWSER ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync('recordings', { recursive: true });

async function browser(name, port, [w, h]) {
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
    const r = await send('Runtime.evaluate', { expression: `(async()=>{${body}})()`, awaitPromise: true, returnByValue: true });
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

const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
const p95 = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length * 0.95)];
const at = 9300 + Math.floor(Math.random() * 300);
const [ana, ben] = await Promise.all([browser('Ana', at, [1280, 720]), browser('Ben', at + 300, [390, 844])]);
const flags = `test&auto&speed=${speed}`;
let failed = false;
try {
  await ana.open(`/?${flags}`);
  await ana.ev(`document.querySelector('#pick-mode input[value=online]').click(); const n=document.querySelector('#name'); n.value='Ana'; n.dispatchEvent(new Event('input')); document.querySelector('#start').click()`);
  await ana.until(`document.querySelector('#room-code').textContent.length === 6`, 'a room');
  const code = await ana.ev(`return document.querySelector('#room-code').textContent`);
  await ben.open(`/?${flags}&room=${code}`);
  await ben.ev(`const n=document.querySelector('#name'); n.value='Ben'; n.dispatchEvent(new Event('input'))`);
  await ben.shot('online-join');
  await ben.ev(`document.querySelector('#start').click()`);
  await ana.until(`document.querySelectorAll('#people li').length === 2`, 'Ben to appear');
  await ana.ev(`document.querySelector('#pick-bots input[value="1"]').click()`);
  await ana.until(`document.querySelectorAll('#people li').length === 3`, 'the bot');
  await ben.ev(`document.querySelector('#pick-hat input[value=santa]').click()`);
  await sleep(700);
  await Promise.all([ana.shot('online-lobby-host'), ben.shot('online-lobby-guest')]);
  await ana.ev(`document.querySelector('#start').click()`);
  await Promise.all([ana, ben].map((b) => b.until(`document.body.dataset.screen === 'game'`, 'the game')));

  // Both sides must agree at every sequence number they have both seen.
  for (const b of [ana, ben]) await b.ev(`window.__log = {}; setInterval(() => { const n = wingmates.net; if (n?.state) __log[n.seq] = JSON.stringify(n.state) }, 5)`);
  const t0 = Date.now();
  const seq = (b) => b.ev(`return wingmates.net?.seq ?? 0`);
  const reach = (b, n, what) => b.until(`(wingmates.net?.seq ?? 0) >= ${n} || document.querySelector('#results').open`, what, Math.max(40, 1500 / speed) * 1000);
  await reach(ben, 40, 'step 40');
  await Promise.all([ana.shot('online-game-host'), ben.shot('online-game-guest')]);
  const benLog = await ben.ev(`return __log`);
  const benStats = await ben.ev(`wingmates.net.redial(); return wingmates.net.stats`); // the line drops
  await sleep(2500);
  console.log('after the drop:', await ben.ev(`const n = wingmates.net; return JSON.stringify({ socket: n?.ws?.readyState, seq: n?.seq, stats: n?.stats.reconnects, link: document.querySelector('#link').hidden })`), 'Ana sees step', await seq(ana));
  const back = await seq(ben);
  await reach(ben, back + 30, '30 more steps after the drop');
  Object.assign(benLog, await ben.ev(`return __log`));
  await ben.send('Page.reload'); // and later the page is refreshed
  await sleep(500);
  await ben.until(`document.body?.dataset.screen === 'game'`, 'the game after a refresh');
  await ben.ev(`window.__log = {}; setInterval(() => { const n = wingmates.net; if (n?.state) __log[n.seq] = JSON.stringify(n.state) }, 5)`);
  console.log(`dropped at step ${back}, refreshed later, back at step ${await seq(ben)}, seat ${await ben.ev(`return wingmates.net.you`)}`);
  await Promise.all([ana, ben].map((b) => b.until(`document.querySelector('#results').open`, 'the results', limit * 1000)));
  const secs = (Date.now() - t0) / 1000;
  Object.assign(benLog, await ben.ev(`return __log`));
  const anaLog = await ana.ev(`return __log`);
  const both = Object.keys(anaLog).filter((k) => k in benLog), differ = both.filter((k) => anaLog[k] !== benLog[k]);
  const place = (b) => b.ev(`return document.querySelector('#results ol').innerText.replace(/\\(you\\)|\\((Ana|Ben)\\)/g, '').replace(/\\s+/g, ' ').trim()`);
  const [pa, pb] = await Promise.all([place(ana), place(ben)]);
  await ana.shot('online-results');
  for (const b of [ana, ben]) {
    const s = await b.ev(`return { ...wingmates.net.stats, drift: wingmates.game.drift(), seq: wingmates.net.seq }`);
    const rtt = b === ben ? [...benStats.rtt, ...s.rtt] : s.rtt;
    console.log(`${b.name}: ping median ${median(rtt)} ms, worst ${Math.max(...rtt)} ms (${rtt.length}); click to answer median ${median(s.act)} ms, p95 ${p95(s.act)} ms (${s.act.length}); desyncs ${s.desyncs}; stalls ${s.stalls}; toys off by ${s.drift.toFixed(3)}; last step ${s.seq}`);
    if (s.desyncs || s.stalls || s.drift > 0.02) failed = true;
  }
  console.log(`${both.length} steps seen by both browsers, ${differ.length} differ; same placings: ${pa === pb}; ${secs.toFixed(0)} s`);
  if (differ.length || pa !== pb) failed = true;
  await ana.ev(`document.querySelector('#again').click()`);
  await ana.until(`document.body.dataset.screen === 'menu' && !document.querySelector('#start').disabled`, 'the room to be ready again');
  await ben.ev(`document.querySelector('#back').click()`);
  await ana.until(`document.querySelectorAll('#people li').length === 2`, 'Ben to be gone after leaving');
} catch (e) { failed = true; console.error(e.message); }
const errors = [...ana.errors, ...ben.errors];
console.log(`page errors and warnings: ${errors.length}`, errors.slice(0, 5));
await Promise.all([ana.close(), ben.close()]);
console.log(failed ? 'FAILED' : 'PASSED');
process.exit(failed ? 1 : 0);
