// The splash, main menu, settings, news, pause, saves and tutorial, played in a real browser.   node tools/shell-test.mjs http://127.0.0.1:4173
// Writes the proof screenshots to recordings/shell-*.png. Online parts are in online-test.mjs and playtest-test.mjs.
import { browser, sleep } from './browser.mjs';
const base = process.argv[2] ?? 'http://127.0.0.1:4173', port = 9600 + Math.floor(Math.random() * 60);
let bad = 0;
const ok = (what, pass, more = '') => { console.log(`${pass ? 'ok  ' : 'FAIL'} ${what} ${more}`); if (!pass) bad++; };
const $ = 'const $ = (s) => document.querySelector(s), press = (t, all = document) => { const b = [...all.querySelectorAll("button")].reverse().find((x) => x.offsetParent && x.textContent.trim().startsWith(t)); if (!b) throw new Error("no button " + t); b.click(); };';
const screen = (b, s) => b.until(`document.body?.dataset.screen === '${s}'`, `screen ${s}`);
const gone = (b, what) => b.until(`!document.querySelector('${what}')`, `${what} to go`);
const press = (b, text) => b.ev(`${$} press(${JSON.stringify(text)})`);
const key = async (b, code, k = code) => { for (const type of ['keyDown', 'keyUp']) await b.send('Input.dispatchKeyEvent', { type, code, key: k, windowsVirtualKeyCode: { Escape: 27, Space: 32, KeyR: 82 }[code] ?? 0 }); await sleep(150); };
const go = async (b, path = '/?shell&test&lang=en') => { await b.send('Page.navigate', { url: base + path }); await b.until(`window.wingmates`, 'the game'); };
const splashOver = async (b) => { await b.until(`!document.querySelector('[aria-label=TheBooleanJulian]')`, 'the splash to end', 20_000); await screen(b, 'title'); };

/** Nothing on the table may overlap or leave the screen, or sit under a notch (insets are given in pixels). */
const layout = (b, inset = 0) => b.ev(`
  const out = [], all = [...document.querySelectorAll('.chip, #tools, #controls')].map((e) => [e.id || 'chip ' + e.dataset.seat, e.getBoundingClientRect()]);
  for (const [i, [n, r]] of all.entries()) {
    if (r.left < ${inset} || r.right > innerWidth - ${inset} || r.top < 0 || r.bottom > innerHeight) out.push(n + ' off screen');
    for (const [m, q] of all.slice(i + 1)) if (r.left < q.right && q.left < r.right && r.top < q.bottom && q.top < r.bottom && !(innerWidth < innerHeight && [n, m].includes('tools') && [n, m].includes('controls'))) out.push(n + ' over ' + m);
  } return out;`);

async function desktop() {
  const b = await browser(base, 'desk', port, [1280, 720]);
  await b.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 2, mobile: false });
  try {
    // ---- splash and main menu ----
    await go(b);
    await b.until(`document.querySelector('.tbj-splash-version')`, 'the splash'); await sleep(2800); await b.shot('shell-1-splash');
    ok('the splash shows the version and hash', /^v\d+\.\d+\.\d+ \([0-9a-f]{7,}\)$/.test(await b.ev(`return document.querySelector('.tbj-splash-version').textContent`)));
    await splashOver(b); await sleep(600); await b.shot('shell-2-menu');
    ok('the menu has no Continue on a first visit, and shows the version', await b.ev(`${$} return !$('[data-go=continue]') && !!$('[data-go=play]') && /\\([0-9a-f]{7,}\\)/.test($('.tbj-title .tbj-version').textContent)`));
    // ---- every entry opens and comes back ----
    for (const [name, n] of [['Settings', 3], ['News', 4], ['Credits', 0], ['Saved games', 0]]) {
      await press(b, name); await sleep(250); if (n) await b.shot(`shell-${n}-${name.toLowerCase()}`);
      ok(`${name} opens and closes`, await b.ev(`${$} const d = $('dialog[open]'), body = d.querySelector('.tbj-body'); const fits = body.scrollWidth <= body.clientWidth + 1; press('Back'); return fits;`)); await gone(b, '#tbj-shell dialog');
    }
    // ---- settings reach the game ----
    const set = await b.ev(`const { shell, sounds, stage } = wingmates, before = sounds.on; shell.set({ muted: false, music: 0, sfx: 50, quality: 'low', motion: true });
      const r = [before, sounds.volume, sounds.levels.effects, stage.sun.castShadow, stage.renderer.getPixelRatio(), document.documentElement.dataset.tbjMotion]; shell.set({ quality: 'high', motion: null, muted: true }); return [...r, stage.sun.castShadow, sounds.on];`);
    ok('volume, graphics and motion settings reach the game', JSON.stringify(set) === JSON.stringify([false, 'effects', 0.5, false, 0.85, 'reduce', true, false]), JSON.stringify(set));
    await press(b, 'Settings'); await b.ev(`${$} const s = $('.tbj-settings select'); s.value = 'zh-Hant'; s.dispatchEvent(new Event('change'))`); await sleep(200);
    ok('the language changes everywhere', await b.ev(`${$} return $('.tbj-settings h2').textContent === '設定' && $('#start').textContent === '開始遊戲' && wingmates.save.lang === 'zh-Hant'`));
    await b.ev(`${$} const s = $('.tbj-settings select'); s.value = 'en'; s.dispatchEvent(new Event('change'))`); await press(b, 'Back'); await gone(b, '#tbj-shell dialog');
    // ---- first game: story, choices, tutorial ----
    await press(b, 'Play'); await b.until(`document.querySelector('.tbj-intro img')?.complete`, 'the story'); await sleep(600); await b.shot('shell-story');
    ok('the story has its pictures', await b.ev(`return document.querySelector('.tbj-intro img').naturalWidth > 1000`));
    const contrast = await b.ev(`const light = (c) => c.match(/[\\d.]+/g).slice(0, 3).map((v) => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
      const [x, y] = [getComputedStyle(document.querySelector('.tbj-caption p')).color, getComputedStyle(document.querySelector('.tbj-caption')).backgroundColor].map(light).sort((a, b) => b - a); return (x + 0.05) / (y + 0.05)`);
    ok('and words that can be read', contrast >= 4.5, contrast.toFixed(1)); await press(b, 'Skip'); await screen(b, 'menu');
    await key(b, 'Escape'); await screen(b, 'title'); await press(b, 'Play'); await screen(b, 'menu'); ok('Escape goes back from choosing a game', true);
    await b.ev(`wingmates.query.set('seed', '39'); document.querySelector('#start').click()`); await b.until(`document.querySelector('.tbj-coach')`, 'the tutorial'); await press(b, 'Next'); await sleep(200); await b.shot('shell-tutorial');
    const age = await b.ev(`const g = JSON.stringify(wingmates.game.state), t = wingmates.game.movingSince; await new Promise((r) => setTimeout(r, 1500)); return g === JSON.stringify(wingmates.game.state) && t === wingmates.game.movingSince`);
    ok('the game waits for the tutorial', age); await press(b, 'Skip'); await gone(b, 'dialog[open]');
    // ---- pause ----
    const roll = async () => { await b.until(`document.querySelector('#actions button')`, 'your turn', 60_000); await key(b, 'Space', ' '); };
    await roll(); await b.until(`wingmates.game.movingSince !== null`, 'a move'); await b.ev(`document.querySelector('#quit').click()`);
    const still = await b.ev(`const at = () => JSON.stringify([wingmates.game.state, wingmates.stage.die.group.position]), a = at(); await new Promise((r) => setTimeout(r, 1800)); return a === at()`);
    await b.shot('shell-5-pause'); ok('pausing in the middle of a move freezes it', still && await b.ev(`return /Saved on this device at/.test(document.querySelector('.tbj-pause').textContent)`));
    // ---- changing a key from the pause menu ----
    await press(b, 'Settings'); await b.ev(`document.querySelector('[data-bind=roll]').click()`); await key(b, 'KeyR', 'r'); await key(b, 'Escape'); await gone(b, '.tbj-settings'); await key(b, 'Escape'); await gone(b, 'dialog[open]');
    await b.until(`document.querySelector('#actions .primary')`, 'the next turn', 90_000); await b.ev(`document.activeElement.blur()`);
    await key(b, 'Space', ' '); const deaf = await b.ev(`return !!document.querySelector('#actions .primary')`); await key(b, 'KeyR', 'r'); await b.until(`!document.querySelector('#actions .primary')`, 'the roll');
    ok('a changed key works, and the old one no longer does', deaf); await b.ev(`wingmates.shell.set({ keys: {} })`);
    // ---- quit, reload, continue: same game, same dice ----
    await b.until(`document.querySelector('#actions button')`, 'your turn', 90_000); await sleep(200);
    const kept = await b.ev(`return JSON.stringify(wingmates.game.state)`); await key(b, 'Escape'); await press(b, 'Quit to menu'); await screen(b, 'title');
    await go(b); await b.until(`document.querySelector('[data-go=continue]')`, 'Continue'); await splashOver(b);
    await press(b, 'Continue'); await screen(b, 'game'); ok('Continue brings back the same game after a reload', kept === await b.ev(`return JSON.stringify(wingmates.game.state)`));
    const next = async () => { const n = await b.ev(`return wingmates.shell.saves.latest().data.dice`); return n; };
    const dice = await next(); await key(b, 'Escape'); await press(b, 'Quit to menu'); await screen(b, 'title'); await press(b, 'Continue'); await screen(b, 'game'); ok('and loading again never changes a roll', dice === await next());
    // ---- restart ----
    await key(b, 'Escape'); await press(b, 'Restart'); await press(b, 'Start over'); await b.until(`!document.querySelector('dialog[open]') && wingmates.game.state.planes.flat().every((p) => p === -1)`, 'a fresh game');
    ok('Restart uses the same slot', await b.ev(`return wingmates.shell.saves.list().filter(Boolean).length`) === 1);
    // ---- the end of a game frees its slot and leads back to the main menu ----
    await b.ev(`const g = wingmates.game, s = structuredClone(g.state), me = wingmates.save.seat; s.planes[me] = [56, 56, 56, 55]; Object.assign(s, { turn: me, phase: 'move', die: 1, sixes: 0 }); const d = wingmates.shell.saves.latest(); localStorage.setItem('tbj.wingmates.slot.1', JSON.stringify({ ...d, data: { ...d.data, state: s } }))`);
    await go(b); await splashOver(b); await press(b, 'Continue'); await b.until(`document.querySelector('#results').open`, 'the result', 30_000);
    ok('a finished game is no longer saved', await b.ev(`return /You win/.test(document.querySelector('#results').textContent) && wingmates.shell.saves.latest() === null`)); await b.ev(`document.querySelector('#back').click()`); await screen(b, 'title');
    // ---- damaged and old saves ----
    await b.ev(`localStorage.clear(); localStorage.setItem('tbj.wingmates.slot.1', '{"at":5,"summary":{"title":"x"},"data":{"state":{"seats":[0,9]}}}'); localStorage.setItem('wingmates.v1', JSON.stringify({ seat: 2, opponents: 1, level: 'hard', name: 'Old', sound: 'effects', lang: 'en', v: 2 }))`);
    await go(b); await splashOver(b);
    ok('a damaged save is ignored, and choices from v1.3 carry over', await b.ev(`const { shell, save, sounds } = wingmates; return shell.saves.latest() === null && save.seat === 2 && save.level === 'hard' && sounds.volume === 'effects'`));
    await go(b, '/?shell&test&lang=en&room=K7MPX4'); await b.until(`!document.querySelector('[aria-label=TheBooleanJulian]')`, 'the splash to end', 20_000);
    ok('an invite link goes straight to the room', await b.ev(`return document.body.dataset.screen === 'menu' && /K7MPX4/.test(document.querySelector('#start').textContent)`));
    const errors = b.errors.filter((e) => !/api|Failed to load|404/.test(e)); ok('no errors on the page', !errors.length, errors.join(' | '));
  } finally { await b.close(); }
}

async function phone(name, w, h, at, pictures) {
  const b = await browser(base, name, at, [w, h]);
  await b.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true }); await b.send('Emulation.setTouchEmulationEnabled', { enabled: true });
  try {
    await go(b); await splashOver(b); await sleep(300); await b.shot(`shell-${name}-menu`);
    const title = await b.ev(`const t = document.querySelector('.tbj-title'), r = t.getBoundingClientRect(); return [r.top >= 0 && r.bottom <= innerHeight && r.right <= innerWidth && t.scrollWidth <= t.clientWidth, t.scrollHeight - t.clientHeight]`); ok(`${name}: the menu fits`, title[0], `scrolls ${title[1]} px`);
    await b.ev(`for (const f of ['intro', 'taught']) localStorage.setItem('tbj.wingmates.' + f, 'true'); wingmates.query.set('seed', '39')`); await press(b, 'Play'); await screen(b, 'menu'); await b.ev(`document.querySelector('#start').click()`); await screen(b, 'game');
    for (const text of [100, 115, 130]) { await b.ev(`wingmates.shell.set({ text: ${text} })`); await sleep(200); const out = await layout(b); ok(`${name}: nothing overlaps at text size ${text}`, !out.length, out.join(', ')); if (text > 100) await b.shot(`shell-${name}-text${text}`); }
    await b.ev(`wingmates.shell.set({ text: 100 }); document.documentElement.style.setProperty('--left-edge', '59px'); document.documentElement.style.setProperty('--right-edge', '59px')`);
    if (w > h) { const out = await layout(b, 59); ok(`${name}: clear of a notch on either side`, !out.length, out.join(', ')); } await b.ev(`document.documentElement.removeAttribute('style'); wingmates.shell.set({})`);
    await b.until(`document.querySelector('#actions button')`, 'your turn', 60_000); await sleep(1200); if (pictures) await b.shot(`shell-${name}-game`);
    await b.ev(`document.querySelector('#quit').click()`); await sleep(200); ok(`${name}: the pause menu opens from the button and fits`, await b.ev(`const r = document.querySelector('.tbj-pause').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth`)); await b.shot(`shell-${name}-pause`);
  } finally { await b.close(); }
}
const runs = await Promise.allSettled([desktop(), phone('844x390', 844, 390, port + 70, true), phone('932x430', 932, 430, port + 140, true), phone('390x844', 390, 844, port + 210, true)]);
for (const r of runs) if (r.status === 'rejected') { bad++; console.log('FAIL', r.reason.message); }
process.exit(bad ? 1 : 0);
