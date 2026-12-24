// Two separate headless browsers play a whole online game, with a dropped connection and a page reload on the way.
//   node tools/online-test.mjs http://127.0.0.1:8787 12     (address, speed; the server needs PACE at 1 divided by it: --var PACE:0.083)
// Writes screenshots to recordings/ and prints a latency and desync log. Needs Edge (or set BROWSER).
import { browser, sleep } from './browser.mjs';

const [base = 'http://127.0.0.1:8787', speed = '12', limit = '100'] = process.argv.slice(2);

const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
const p95 = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length * 0.95)];
const at = 9300 + Math.floor(Math.random() * 300);
const [ana, ben] = await Promise.all([browser(base, 'Ana', at, [1280, 720]), browser(base, 'Ben', at + 300, [390, 844])]);
const flags = `test&auto&speed=${speed}`;
let failed = false;
try {
  await ana.open(`/?${flags}`);
  await ana.ev(`document.querySelector('#pick-mode input[value=online]').click(); const n=document.querySelector('#name'); n.value='Ana'; n.dispatchEvent(new Event('input')); document.querySelector('#create').click()`);
  await ana.until(`document.querySelector('#room-code').textContent.length === 6`, 'a room');
  const code = await ana.ev(`return document.querySelector('#room-code').textContent`);
  await ben.open(`/?${flags}&room=${code}`);
  await ben.ev(`const n=document.querySelector('#name'); n.value='Ben'; n.dispatchEvent(new Event('input'))`);
  await ben.shot('online-join');
  await ben.ev(`document.querySelector('#start').click()`);
  await ana.until(`document.querySelectorAll('#people li').length === 2`, 'Ben to appear');
  await ana.ev(`document.querySelector('#pick-bots input[value="1"]').click()`);
  await ana.until(`document.querySelectorAll('#people li').length === 3`, 'the bot');
  await ben.ev(`document.querySelector('#dress').click(); document.querySelector('#pick-kind input[value=hat]').click(); document.querySelector('#pick-item input[value="hat:propeller"]').click(); document.querySelector('#dress').click()`);
  await sleep(700);
  await Promise.all([ana.shot('online-lobby-host'), ben.shot('online-lobby-guest')]);
  // Ana hosts on dark oak; Ben's own table is birch, but he must see hers.
  await ana.ev(`document.querySelector('#dress').click(); document.querySelector('#pick-kind input[value=table]').click(); document.querySelector('#pick-item input[value="table:oak"]').click(); document.querySelector('#dress').click()`);
  await ben.until(`wingmates.save.table === 'birch' && wingmates.stage.stain.woodTint.value === 0`, "the host's table");
  await ana.ev(`document.querySelector('#start').click()`);
  await ben.until(`document.body.dataset.screen === 'game' && wingmates.stage.stain.woodTint.value === 0`, "the game on the host's table");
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
