// Eager taps, the idle takeover, emotes, save codes, the December gift and the music.   node tools/playtest-test.mjs http://127.0.0.1:8787
import { browser, sleep } from './browser.mjs';
const base = process.argv[2] ?? 'http://127.0.0.1:8787', port = 9500 + Math.floor(Math.random() * 60);
let bad = 0;
const ok = (what, pass, more = '') => { console.log(`${pass ? 'ok  ' : 'FAIL'} ${what} ${more}`); if (!pass) bad++; };
const [ana, ben] = await Promise.all([browser(base, 'ana', port, [1200, 760]), browser(base, 'ben', port + 70, [1200, 760])]);
try {
  await Promise.all([ana, ben].map((b) => b.open('/?test&lang=en')));
  await Promise.all([ana, ben].map((b) => b.until(`document.body?.dataset.screen === 'menu' && window.wingmates?.purse.view`, 'the menu')));

  // ---- the save code moves Ben onto Ana's Buttons, and the December gift ----
  const gift = await ana.ev(`document.querySelector('#dress').click(); document.querySelector('#pick-kind input[value=hat]').click(); document.querySelector('#pick-item input[value="hat:santa"]').click();
    const text = document.querySelector('#buy').textContent, tag = document.querySelector('#pick-item label:has([value="hat:santa"]) small').textContent; await new Promise(r => setTimeout(r, 300)); return { text, tag, month: new Date(Date.now() + 288e5).getUTCMonth() + 1 }`);
  await ana.shot('gift');
  if (gift.month === 12) {
    await ana.ev(`document.querySelector('#buy').click()`);
    await ana.until(`wingmates.purse.view.owned.includes('hat:santa')`, 'the hat');
    ok('the Santa hat can be taken home for nothing', await ana.ev(`return wingmates.purse.view.buttons === 0 && wingmates.save.outfits[0].hat === 'santa'`), JSON.stringify(gift));
  } else ok('the Santa hat costs its price outside December', gift.text.includes('300'), JSON.stringify(gift));
  await ana.ev(`document.querySelector('#dress').click()`);
  const code = await ana.ev(`return wingmates.purse.code`);
  const load = (text) => ben.ev(`document.querySelector('#save').open = true; document.querySelector('#old-code').value = ${JSON.stringify(text)}; document.querySelector('#restore button').click(); await new Promise(r => setTimeout(r, 1500)); return { note: document.querySelector('#save-note').textContent, same: wingmates.purse.code === ${JSON.stringify(code)}, stored: localStorage.getItem('wingmates.wallet') === wingmates.purse.key, owned: wingmates.purse.view.owned }`);
  const wrong = await load(code.slice(0, -1) + (code.endsWith('A') ? 'B' : 'A')), right = await load(code.toLowerCase());
  ok('a mistyped save code changes nothing', !wrong.same && wrong.stored && /mistyped/.test(wrong.note), wrong.note);
  ok('a save code brings the wallet over', right.same && right.stored && (gift.month !== 12 || right.owned.includes('hat:santa')), right.note);
  await ben.ev(`localStorage.removeItem('wingmates.wallet')`); // a wallet of his own again for the room
  await ben.open('/?test&lang=en'); await ben.until(`document.body?.dataset.screen === 'menu' && window.wingmates?.purse.view`, 'the menu again');

  // ---- eager taps in a local game ----
  await ana.ev(`wingmates.query.set('seed', '39'); wingmates.save.opponents = 1; document.querySelector('#start').click()`);
  await ana.until(`document.body.dataset.screen === 'game'`, 'a local game');
  const taps = await ana.ev(`
    const view = document.querySelector('#view'), tap = () => view.dispatchEvent(new PointerEvent('pointerup', { clientX: 600, clientY: 20 }));
    const done = [], c = wingmates.clock; let from = null, first = null;
    const mash = setInterval(tap, 90);
    const start = performance.now();
    while (performance.now() - start < 14000) {
      await new Promise(requestAnimationFrame);
      const g = wingmates.game, b = document.querySelector('#actions button'); if (b && g.movingSince === null) b.click();
      if (g.movingSince !== null && g.movingSince !== from) { if (first) done.push(first); from = g.movingSince; first = { ms: 0, rush: false }; }
      if (first && g.movingSince !== null) { first.ms = performance.now() - from; first.rush ||= c.rush; }
    }
    clearInterval(mash); return done;`);
  ok('tapping like mad skips nothing', taps.length > 4 && taps.every((t) => !t.rush && t.ms > 500), `${taps.length} moves, shortest ${Math.round(Math.min(...taps.map((t) => t.ms)))} ms`);
  const calm = await ana.ev(`
    const view = document.querySelector('#view'), c = wingmates.clock, t0 = performance.now(); let hurried = 0;
    while (performance.now() - t0 < 9000 && !hurried) {
      await new Promise(requestAnimationFrame);
      const g = wingmates.game, b = document.querySelector('#actions button'); if (b && g.movingSince === null) b.click();
      if (g.movingSince !== null && performance.now() - g.movingSince > 550) { view.dispatchEvent(new PointerEvent('pointerup', { clientX: 600, clientY: 20 })); hurried = c.rush ? c.pace : 0; await new Promise(r => setTimeout(r, 600)); }
    } return hurried;`);
  ok('one calm tap still hurries a move', calm === 5, `${calm} times faster`);

  // ---- music ----
  const music = await ana.ev(`
    document.querySelector('#hud .sound').click(); await new Promise(r => setTimeout(r, 300));
    const M = wingmates.sounds.music?.constructor; if (!M) return null;
    const c = new OfflineAudioContext(1, 22050 * 100, 22050), m = new M(c, c.destination);
    m.startsAt = 0.1; m.outlet.gain.value = 1; m.fill(97);
    const d = (await c.startRendering()).getChannelData(0); let peak = 0, sum = 0, quiet = 0, longest = 0;
    for (let i = 0; i < 22050 * 90; i += 1) { const v = Math.abs(d[i]); peak = Math.max(peak, v); sum += v * v; if (v > 0.002) quiet = 0; else longest = Math.max(longest, ++quiet); }
    const volumes = [wingmates.sounds.volume]; for (let i = 0; i < 2; i++) { document.querySelector('#hud .sound').click(); volumes.push(wingmates.sounds.volume); }
    return { peak, rms: Math.sqrt(sum / 22050 / 90), gap: longest / 22050, volumes };`);
  ok('the music plays, softly and without holes', music && music.peak < 0.7 && music.rms > 0.01 && music.gap < 0.6, JSON.stringify(music));
  ok('the sound button turns everything off and on', music?.volumes.join() === 'all,off,all');

  // ---- emotes and the idle takeover in a room ----
  const inPause = (b, text) => b.ev(`const x = [...document.querySelectorAll('.tbj-pause button')].find((e) => e.textContent === ${JSON.stringify(text)}); if (!x) throw new Error('no ' + ${JSON.stringify(text)}); x.click()`);
  await ana.ev(`document.querySelector('#quit').click()`); await inPause(ana, 'Quit to menu'); await ana.until(`document.body.dataset.screen === 'menu'`, 'the menu');
  await ana.ev(`document.querySelector('#pick-mode input[value=online]').click(); document.querySelector('#create').click()`);
  await ana.until(`document.querySelector('#room-code').textContent.length === 6 && !document.querySelector('#room').hidden`, 'a room');
  await ben.open(`/?test&lang=en&room=${await ana.ev(`return document.querySelector('#room-code').textContent`)}`);
  await ben.until(`document.body?.dataset.screen === 'menu' && window.wingmates?.purse.view`, 'the invite');
  await ben.ev(`wingmates.save.seat = 2; document.querySelector('#start').click()`);
  await ana.until(`document.querySelectorAll('#people li').length === 2`, 'Ben');
  await ana.ev(`document.querySelector('#start').click()`);
  await Promise.all([ana, ben].map((b) => b.until(`document.body.dataset.screen === 'game'`, 'the game')));
  await ana.ev(`document.querySelector('#say').click()`); await ana.shot('emotes');
  await ana.ev(`document.querySelector('#emotes button[aria-label="Laughing"]').click()`);
  await Promise.all([ana, ben].map((b) => b.until(`document.querySelector('.chip[data-seat="0"] .bubble')`, 'the emote')));
  await sleep(500); await ben.shot('emote');
  ok('both see the emote on the right card', true);
  await ben.until(`document.querySelector('.chip.active').dataset.left`, 'the turn clock');
  ok('the time left shows on the card of whoever is awaited', true);
  // The pause menu never stops a game with other people in it.
  await ana.ev(`window.__at = wingmates.net.seq; document.querySelector('#quit').click()`);
  ok('online, the pause menu says the game carries on, and offers no restart', await ana.ev(`const p = document.querySelector('.tbj-pause'); return /carries on/.test(p.textContent) && !/Restart/.test(p.textContent)`));
  await inPause(ana, 'Quit to menu'); await ana.until(`document.querySelector('#confirm').open`, 'the question'); await ana.ev(`document.querySelector('#stay').click(); document.querySelector('#quit').click()`);
  ok('leaving an online game asks first', await ana.ev(`return document.body.dataset.screen === 'game' && !!wingmates.net`));
  await Promise.all([ana, ben].map((b) => b.until(`!document.querySelector('#idle').hidden`, 'the takeover', 200_000)));
  ok('and it did carry on behind the menu', await ana.ev(`return !!document.querySelector('.tbj-pause[open]') && wingmates.net.seq > __at`)); await inPause(ana, 'Resume');
  await ben.shot('idle');
  ok('after two missed turns a bot plays and offers the way back', true);
  await ben.ev(`document.querySelector('#back-in').click()`);
  await ben.until(`document.querySelector('#idle').hidden`, 'coming back');
  await ana.until(`!/away/.test(document.querySelector('.chip[data-seat="2"] small').textContent)`, 'Ben being back');
  ok('and one press ends it, for both', true);
  ok('no page errors', !ana.errors.length && !ben.errors.length, JSON.stringify([...ana.errors, ...ben.errors].slice(0, 3)));
} catch (e) { console.log('FAIL', e.message); bad++; await Promise.all([ana.shot('stuck-ana'), ben.shot('stuck-ben')]); }
await Promise.all([ana.close(), ben.close()]);
console.log(bad ? 'FAILED' : 'PASSED');
process.exit(bad ? 1 : 0);
