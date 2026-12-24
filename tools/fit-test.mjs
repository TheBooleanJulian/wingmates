// Does every message, button set and the board fit at common screen sizes, in one language?   node tools/fit-test.mjs http://127.0.0.1:4173 [zh-Hans]
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const base = process.argv[2] ?? 'http://127.0.0.1:4173', lang = process.argv[3] ?? 'en', port = 9100 + ['en', 'zh-Hans', 'zh-Hant'].indexOf(lang) * 100 + Math.floor(Math.random() * 100);
const exe = process.env.BROWSER ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), profile = mkdtempSync(join(tmpdir(), 'wingmates-'));
mkdirSync('recordings', { recursive: true });
spawn(exe, ['--headless=new', '--disable-extensions', '--disable-sync', '--allow-browser-signin=false', '--no-first-run', '--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
let page;
for (let i = 0; i < 60 && !page; i++) { try { page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page'); } catch { /* starting */ } if (!page) await sleep(200); }
const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; });
let id = 0; const waiting = new Map();
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) waiting.get(m.id)(m.result ?? m.error); };
const send = (method, params = {}) => new Promise((r) => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
const ev = async (x) => { const r = await send('Runtime.evaluate', { expression: `(async()=>{${x}})()`, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description); return r.result?.value; };
await send('Page.enable'); await send('Emulation.setFocusEmulationEnabled', { enabled: true });
let bad = 0;
for (const [w, h] of [[320, 568], [360, 640], [390, 698], [412, 915], [844, 390], [932, 430], [1280, 720]]) {
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 900 });
  await send('Page.navigate', { url: `${base}/?test&seed=39&lang=${lang}` });
  for (let i = 0; i < 80 && (await ev(`return document.body?.dataset.screen`)) !== 'menu'; i++) await sleep(150);
  const problems = await ev(`
    const out = [], $ = (s) => document.querySelector(s), box = (e) => e.getBoundingClientRect();
    const hit = (a, b) => a.width && b.width && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
    const spill = (e) => { const r = document.createRange(); r.selectNodeContents(e); const t = r.getBoundingClientRect(), b = box(e); return t.width && (t.right > b.right + 1 || t.left < b.left - 1 || t.bottom > b.bottom + 1 || t.top < b.top - 1); };
    for (const l of document.querySelectorAll('#menu label, #menu button, #menu footer')) if (box(l).width && spill(l)) out.push('menu: ' + l.textContent);
    if ($('#menu').scrollWidth > $('#menu').clientWidth) out.push('menu scrolls sideways');
    const w = wingmates.w(), it = (i) => ({ you: false, name: w.toys[i] }), you = { you: true, name: '' };
    const menuFits = (what) => {
      for (const l of document.querySelectorAll('#menu label, #menu button, #menu footer, #menu p')) if (box(l).width && spill(l)) out.push(what + ': ' + l.textContent);
      if ($('#menu').scrollWidth > $('#menu').clientWidth) out.push(what + ' scrolls sideways');
    };
    $('#pick-mode input[value=online]').click(); menuFits('online'); wingmates.menu.rooms = [1, 2, 3].map((i) => ({ code: 'ABCDE' + (i + 1), host: 'Bouncy Hedgehog', players: 3, bots: 1, level: 'normal' })); wingmates.menu.askAgain = Infinity; wingmates.menu.drawRooms(); menuFits('room list'); for (const b of document.querySelectorAll('#rooms button')) if (!box(b).width) out.push('no Join button'); $('#pick-mode input[value=solo]').click();
    wingmates.menu.setWallet({ buttons: 12345, owned: [], firstWinReady: true, progress: { totals: { bonks: 57 }, day: 20500, today: { bonks: 2, launches: 9 } } });
    $('#goals').open = true; menuFits('goals'); for (const e of document.querySelectorAll('.goals small, .goals span')) if (box(e).width && spill(e)) out.push('goals: ' + e.textContent); $('#goals').open = false;
    $('#dress').click();
    for (const tab of ['week', 'hat', 'scarf', 'wings', 'plane', 'die', 'table']) { $('#pick-kind input[value=' + tab + ']').click(); $('#pick-item label:last-child input').click(); menuFits('wardrobe ' + tab); }
    $('#shop-note').hidden = false; $('#shop-note').textContent = w.codeUnknown; menuFits('code note');
    $('#dress').click();
    document.querySelectorAll('details').forEach((d) => { d.open = true; }); menuFits('credits'); document.querySelectorAll('details').forEach((d) => { d.open = false; });
    $('#save').open = true; $('#save-code').hidden = false; $('#save-code').textContent = wingmates.purse.code; for (const t of [w.badSave, w.saveUnreachable, w.restored('99,999')]) { $('#save-note').hidden = false; $('#save-note').textContent = t; menuFits('save'); } $('#save').open = false;
    void wingmates.start();
    await new Promise((r) => setTimeout(r, 2500));
    const W = 'WWWWWWWWWWWWWWWW', status = $('#status'), panel = $('#controls'), actions = $('#actions'), quit = $('#tools');
    const texts = [w.noMove(it(2)), w.forfeited(it(3)), w.captured(it(3), it(0)), w.captured(you, it(3)), w.flew(it(3)), w.allHome(it(0)), w.waitMove('Christopher Lee'), w.waitMove(W)];
    const both = w.shortcut + ' + ' + w.bonk;
    const sets = [[[w.yourTurn, w.rollAgain], [w.roll]], [[w.pickPlane(5)], [both, both, w.bounce, both]], [[w.pickPlane(6)], [w.launch, w.jump + ' + ' + w.bonk]]];
    const check = (what) => {
      const s = document.createRange(); s.selectNodeContents(status); const t = s.getBoundingClientRect(), p = box(panel);
      if (t.right > p.right - 10 || t.bottom > p.bottom - 10 || t.top < p.top + 8) out.push('text leaves the panel: ' + what);
      if (hit(t, box(quit))) out.push('text under Menu: ' + what);
      if (status.scrollWidth > status.clientWidth + 1) out.push('text cut off: ' + what);
      for (const b of actions.children) { const r = box(b); if (spill(b)) out.push('button text spills: ' + b.textContent); if (r.bottom > p.bottom - 8) out.push('button leaves the panel: ' + what); if (hit(r, t)) out.push('button over text: ' + what); if (hit(r, box(quit))) out.push('button under Menu: ' + what); }
      for (const c of document.querySelectorAll('.chip')) if (hit(box(c), p)) out.push('panel over a player card: ' + what);
      if (p.top < 0 || p.bottom > innerHeight) out.push('panel off screen: ' + what);
    };
    wingmates.hud.emotes(() => {}); $('#say').click();
    const eb = box($('#emotes')); if (eb.left < 0 || eb.right > innerWidth || eb.top < 0 || eb.bottom > innerHeight) out.push('emotes off screen');
    const say = box($('#say')); for (const e of $('#say').parentElement.querySelectorAll('b, .planes')) { const r = document.createRange(); r.selectNodeContents(e); if (hit(r.getBoundingClientRect(), say)) out.push('emote button over the card: ' + e.className + e.textContent); }
    $('#say').click(); wingmates.hud.idle(() => {}); const ib = box($('#idle')); if (ib.left < 0 || ib.right > innerWidth) out.push('idle notice off screen'); wingmates.hud.idle(null);
    const keep = [status.textContent, [...actions.childNodes]];
    const fill = (text, labels) => { status.textContent = text; actions.replaceChildren(...labels.map((l, i) => Object.assign(document.createElement('button'), { className: l === w.roll ? 'primary' : '', innerHTML: l + (l === w.roll ? '' : '<kbd>' + (i + 1) + '</kbd>') }))); check(text); };
    for (const t of texts) fill(t, []);
    for (const [ts, labels] of sets) for (const t of ts) fill(t, labels);
    status.textContent = keep[0]; actions.replaceChildren(...keep[1]);
    const st = wingmates.stage, V = st.camera.position.constructor;
    st.view = 'over'; await new Promise((r) => setTimeout(r, 2000));
    if (innerWidth < innerHeight) {
      const gap = wingmates.hud.gap();
      for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const p = new V(x * 7.5, 0, z * 7.5).project(st.camera), px = (p.x + 1) / 2 * innerWidth, py = (1 - p.y) / 2 * innerHeight; if (px < 0 || px > innerWidth || py < gap.top - 1 || py > gap.bottom + 1) out.push('board corner hidden at ' + Math.round(px) + ',' + Math.round(py) + ' gap ' + Math.round(gap.top) + '-' + Math.round(gap.bottom)); }
    }
    status.textContent = texts[0]; actions.replaceChildren();
    return [...new Set(out)];`);
  writeFileSync(`recordings/fit-${lang}-${w}.png`, Buffer.from((await send('Page.captureScreenshot')).data, 'base64'));
  console.log(`${lang} ${w}x${h}: ${problems.length ? problems.join('\n   ') : 'fits'}`);
  bad += problems.length;
}
await send('Browser.close').catch(() => {}); await sleep(800);
try { rmSync(profile, { recursive: true, force: true }); } catch { /* still closing */ }
process.exit(bad ? 1 : 0);
