// The M4 proof: two browsers meet in public games, earn Buttons, buy something, and see each other wear it.
//   node tools/public-test.mjs http://127.0.0.1:8787 12     (address, speed; the server needs PACE at 1 divided by it: --var PACE:0.083)
// BONUS=CODE1,CODE2 also tries a bonus code in each browser (add rows to wingmates.codes first).
// Add "once" to stop after one paid game, for a real-speed check of the live site.
import { browser, sleep } from './browser.mjs';

const [base = 'http://127.0.0.1:8787', speed = '12', once] = process.argv.slice(2);
const at = 9900 + Math.floor(Math.random() * 300), slow = Math.max(120, 1500 / speed) * 1000;
const [ana, ben] = await Promise.all([browser(base, 'Ana', at, [1280, 720]), browser(base, 'Ben', at + 300, [390, 698])]);
const both = (fn) => Promise.all([ana, ben].map(fn));
let failed = false;
const ok = (what, good, detail = '') => { console.log(`${good ? 'ok  ' : 'FAIL'} ${what}${detail && `: ${detail}`}`); if (!good) failed = true; };
const $ = `const $ = (s) => document.querySelector(s);`;
const wallet = (b) => b.ev(`await wingmates.purse.refresh(); return wingmates.purse.view`);
const PAY = [100, 60, 40, 25];

async function publicGame(n) {
  await both((b) => b.ev(`${$} $('#pick-mode input[value=online]')?.click(); $('#name').value = 'RUDE WORDS'; $('#name').dispatchEvent(new Event('input')); $('#start').click()`));
  await both((b) => b.until(`document.querySelectorAll('#people li').length === 2 || document.body.dataset.screen === 'game'`, 'company'));
  if (n === 1) await both((b) => b.shot(`public-lobby-${b.name}`));
  await both((b) => b.until(`document.body.dataset.screen === 'game'`, 'the public game', 40_000));
  const codes = await both((b) => b.ev(`return wingmates.net.code`));
  ok(`game ${n}: the queue put both in one room`, codes[0] === codes[1], codes.join(' '));
  const cards = await ana.ev(`return [...document.querySelectorAll('.chip small')].map((e) => e.textContent)`);
  ok('four seats, given names, bots marked as bots', cards.length === 4 && !cards.some((c) => /RUDE/.test(c)) && cards.filter((c) => / bot$/.test(c)).length === 2, cards.join(', '));
}

const t0 = Date.now(), clock = () => `${Math.round((Date.now() - t0) / 1000)} s`;
async function finish() {
  const before = await both(wallet);
  await both((b) => b.until(`document.querySelector('#results').open && !document.querySelector('#paid').hidden`, 'the results and pay', slow));
  console.log(`     finished at ${clock()}, step ${await ana.ev(`return wingmates.net.seq`)}, stalls ${await ana.ev(`return wingmates.net.stats.stalls`)}`);
  await ana.shot('public-results');
  for (const [i, b] of [ana, ben].entries()) {
    const r = await b.ev(`return { place: wingmates.game.state.placements.indexOf(wingmates.net.you), text: document.querySelector('#paid').textContent, goals: wingmates.purse.last.reached.reduce((s, g) => s + g.pay, 0), news: [...document.querySelectorAll('#news li')].map((l) => l.textContent), desyncs: wingmates.net.stats.desyncs }`);
    const now = await wallet(b), due = PAY[r.place] + (r.place === 0 && before[i].firstWinReady ? 100 : 0) + r.goals;
    ok(`${b.name} came ${r.place + 1} and got ${due}`, now.buttons - before[i].buttons === due && !r.desyncs, [r.text, ...r.news].join(' | '));
  }
}

try {
  await both((b) => b.open(`/?test&auto&speed=${speed}`));
  await both((b) => b.ev(`document.querySelector('#purse .sound').click()`));
  const bonus = process.env.BONUS?.split(',') ?? [];
  for (const [i, b] of bonus.length ? [ana, ben].entries() : []) {
    const use = (text) => b.ev(`${$} $('#bonus').value = '${text}'; $('#redeem button').click(); for (let i = 0; i < 60 && ($('#shop-note').hidden || $('#redeem button').disabled); i++) await new Promise((r) => setTimeout(r, 50)); return $('#shop-note').textContent`);
    await b.ev(`document.querySelector('#dress').click()`);
    const said = [await use('NOTACODE'), await use(` ${bonus[i].toLowerCase()} `), await use(bonus[i])];
    ok(`${b.name}: a wrong code, a good one, the same again`, /doesn't work/.test(said[0]) && /^\+/.test(said[1]) && /already/.test(said[2]), said.join(' / '));
    await b.ev(`document.querySelector('#dress').click()`);
  }
  let rich = null, games = 0;
  await publicGame(++games);
  for (;;) {
    await finish();
    if (once) break;
    rich = (await wallet(ana)).buttons >= 150 ? ana : (await wallet(ben)).buttons >= 150 ? ben : null;
    if (rich || games === 6) break;
    await both((b) => b.ev(`document.querySelector('#back').click()`));
    await publicGame(++games);
  }
  if (once) throw null;
  if (!rich) throw new Error('nobody earned 150 Buttons');
  await both((b) => b.ev(`document.querySelector('#back').click()`));
  await sleep(500);

  const poor = rich === ana ? ben : ana;
  // Buy the 150 hat in the wardrobe, as a player would.
  const had = (await wallet(rich)).buttons;
  await rich.ev(`${$} wingmates.menu.setWallet(wingmates.purse.view); $('#dress').click(); $('#pick-kind input[value=hat]').click(); $('#pick-item input[value="hat:beanie"]').click()`);
  await sleep(600);
  await rich.shot('public-shop');
  const seat = await rich.ev(`return Number(document.querySelector('#pick-seat input:checked').value)`);
  await rich.ev(`document.querySelector('#buy').click()`);
  await rich.until(`document.querySelector('#shop-note').textContent.includes('yours')`, 'the purchase');
  const has = await wallet(rich);
  ok(`${rich.name} bought a hat for 150`, has.buttons === had - 150 && has.owned.includes('hat:beanie'), `${had} to ${has.buttons}`);
  await rich.ev(`document.querySelector('#dress').click()`);

  await rich.send('Page.reload'); // the wallet and the outfit survive
  await sleep(400);
  await rich.until(`document.body?.dataset.screen === 'menu' && window.wingmates?.purse.view`, 'the menu after a refresh');
  await rich.ev(`document.querySelector('body').click()`);
  await publicGame(++games);
  const mySeat = await rich.ev(`return wingmates.net.you`);
  const seen = await poor.ev(`return wingmates.game.outfits[${mySeat}].hat`);
  ok(`${poor.name} sees ${rich.name} wearing it in the next public game`, seen === (mySeat === seat ? 'beanie' : 'none'), `seat ${mySeat}, bought for ${seat}, wears ${seen}`);
  await sleep(2500);
  await both((b) => b.shot(`public-game-${b.name}`));
  await finish();

  // Several purchases at the same moment can't spend the same Buttons.
  for (const b of [rich, poor]) {
    const race = await b.ev(`const v = wingmates.purse; await v.refresh(); const start = v.view.buttons;
      const got = await Promise.all(['scarf:cherry', 'scarf:mint', 'die:cherry', 'wings:cocoa'].map((id) => v.buy(id))); await v.refresh();
      return { start, got, end: v.view.buttons, owned: v.view.owned }`);
    const cost = { 'hat:beanie': 0, 'scarf:cherry': 150, 'scarf:mint': 150, 'die:cherry': 200, 'wings:cocoa': 200 };
    ok(`${b.name}: four purchases at once stay within ${race.start}`, race.end >= 0 && race.start - race.end === race.owned.reduce((s, id) => s + cost[id], 0), `${race.got.join(' ')}, ${race.end} left`);
  }

  const heard = await poor.ev(`return wingmates.sounds.played`);
  ok('every sound of a game was played', ['roll', 'hop', 'fly', 'land', 'home', 'win', 'turn', 'tap', 'buttons'].every((s) => heard[s] > 0), JSON.stringify(heard));

  await poor.send('Page.reload'); // coming back to a game that's over
  await sleep(400);
  await poor.until(`document.body?.dataset.screen === 'menu' && document.querySelector('#note').textContent === 'That game has finished.'`, 'the finished note');
  ok('returning to a finished public game leads to the menu', true);
} catch (e) { if (e) { failed = true; console.error(e.message); } }
const errors = [...ana.errors, ...ben.errors];
ok('no page errors', !errors.length, errors.slice(0, 3).join(' | '));
await Promise.all([ana.close(), ben.close()]);
console.log(failed ? 'FAILED' : 'PASSED');
process.exit(failed ? 1 : 0);
