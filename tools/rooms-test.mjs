// Open rooms: a private room is never listed; once its host opens it, a stranger can join from the list, and typed names stay hidden.
//   node tools/rooms-test.mjs http://127.0.0.1:8787
import { browser, sleep } from './browser.mjs';

const [base = 'http://127.0.0.1:8787'] = process.argv.slice(2);
const at = 9000 + Math.floor(Math.random() * 100);
const [ana, ben] = await Promise.all([browser(base, 'Ana', at, [1280, 720]), browser(base, 'Ben', at + 150, [390, 698])]);
let failed = false;
const ok = (what, good, detail = '') => { console.log(`${good ? 'ok  ' : 'FAIL'} ${what}${detail && `: ${detail}`}`); if (!good) failed = true; };
const listed = async (code) => (await (await fetch(`${base}/api/rooms`)).json()).find((r) => r.code === code);
const online = (b, name) => b.ev(`document.querySelector('#pick-mode input[value=online]').click(); const n = document.querySelector('#name'); n.value = '${name}'; n.dispatchEvent(new Event('input'))`);
const gone = async (code) => { for (let i = 0; i < 20; i++) { if (!(await listed(code))) return true; await sleep(250); } return false; };
try {
  await Promise.all([ana, ben].map((b) => b.open('/?test')));
  await online(ana, 'SECRETANA');
  await ana.ev(`document.querySelector('#create').click()`);
  await ana.until(`document.querySelector('#room-code').textContent.length === 6`, 'a room');
  const code = await ana.ev(`return document.querySelector('#room-code').textContent`);
  await sleep(1000);
  ok('a new room is private', !(await listed(code)) && await ana.ev(`return document.querySelector('#pick-open input:checked').value === 'closed'`));
  await ana.ev(`document.querySelector('#pick-open input[value=open]').click()`);
  await ana.until(`!document.querySelector('#listed').hidden`, 'the open room note');
  await sleep(500);
  const ad = await listed(code);
  ok('opened, it is on the list under a given name', ad?.players === 1 && !/SECRET/.test(JSON.stringify(ad)), JSON.stringify(ad));
  await ana.shot('rooms-host');
  await online(ben, 'RUDEBEN');
  await ben.until(`document.querySelectorAll('#rooms li').length > 0`, 'the list', 15_000);
  await ben.ev(`document.querySelector('#open-rooms').scrollIntoView()`);
  await ben.shot('rooms-list');
  await ben.ev(`const i = wingmates.menu.rooms.findIndex((r) => r.code === '${code}'); document.querySelectorAll('#rooms button')[i].click()`);
  await Promise.all([ana, ben].map((b) => b.until(`document.querySelectorAll('#people li').length === 2`, 'both in the room')));
  const texts = await Promise.all([ana, ben].map((b) => b.ev(`return document.querySelector('#people').innerText`)));
  ok('nobody sees a typed name', !/RUDEBEN/.test(texts[0]) && !/SECRETANA/.test(texts[1]), texts.join(' / ').replace(/\s+/g, ' '));
  ok('a guest has no switch', await ben.ev(`return document.querySelector('#pick-open').hidden`));
  await ana.ev(`document.querySelector('#pick-open input[value=closed]').click()`);
  ok('closed, it leaves the list', await gone(code));
  await ana.ev(`document.querySelector('#pick-open input[value=open]').click()`);
  await sleep(700);
  ok('opened again, it is back with two people', (await listed(code))?.players === 2);
  await ana.ev(`document.querySelector('#start').click()`);
  await Promise.all([ana, ben].map((b) => b.until(`document.body.dataset.screen === 'game'`, 'the game')));
  ok('a game that started leaves the list', await gone(code));
  const chips = await ben.ev(`return [...document.querySelectorAll('.chip')].map((e) => e.innerText).join(' ')`);
  ok('nor in the game', !/SECRETANA/.test(chips), chips.replace(/\s+/g, ' '));
} catch (e) { failed = true; console.error(e.message); }
const errors = [...ana.errors, ...ben.errors];
ok('no page errors', !errors.length, errors.slice(0, 3).join(' | '));
await Promise.all([ana.close(), ben.close()]);
console.log(failed ? 'FAILED' : 'PASSED');
process.exit(failed ? 1 : 0);
