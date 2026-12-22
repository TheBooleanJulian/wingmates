// The database goes away during a game: play must go on, and the pay must arrive once it's back. Local only.
//   PG_BIN=... node --experimental-strip-types tools/outage-test.mjs     (with dev:server running, PACE well below 1)
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { applyMove, applyRoll, legalMoves } from '../engine/index.ts';

const base = '127.0.0.1:8787', key = randomBytes(16).toString('hex'), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const db = (...a) => execFileSync(process.execPath, ['tools/db-local.mjs', ...a], { stdio: 'ignore' });
const wallet = async () => { const r = await fetch(`http://${base}/api/wallet`, { headers: { Authorization: `Bearer ${key}` } }); return r.ok ? await r.json() : r.status; };
let bad = 0;
const ok = (what, good, detail = '') => { console.log(good ? 'ok  ' : 'FAIL', what, detail); if (!good) bad++; };

const ws = new WebSocket(`ws://${base}/api/play`), send = (m) => ws.send(JSON.stringify(m));
let state, seq = 0, steps = 0, paid = null, over, playing = new Promise((r) => { over = r; });
const act = () => {
  if (state.phase === 'over') return over();
  if (state.turn !== 0) return;
  if (state.phase === 'roll') return send({ t: 'roll', seq });
  const moves = legalMoves(state, state.die);
  if (moves.length > 1) send({ t: 'move', seq, plane: moves[0] });
};
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.t === 'joined') { send({ t: 'table', bots: 3, level: 'normal' }); setTimeout(() => send({ t: 'start' }), 200); }
  if (m.t === 'paid') paid = m.paid;
  if (m.t === 'game') { [state, seq] = [m.state, m.seq]; act(); }
  if (m.t === 'step') { state = ('roll' in m.act ? applyRoll(state, m.act.roll) : applyMove(state, m.act.plane)).state; seq = m.seq; steps++; act(); }
};
ws.onopen = () => send({ t: 'join', name: 'Ana', seat: 0, outfit: {}, wallet: key });
while (steps < 30) await sleep(50);
db('stop');
try {
  const at = steps;
  ok('the shop says it is closed instead of hanging', (await wallet()) === 503);
  await Promise.race([playing, sleep(90_000)]);
  ok('the game played on to the end', state.phase === 'over', `steps ${at} to ${steps}`);
  await sleep(1500);
  ok('nothing paid yet', paid === null);
} finally { db(); }
for (const t = Date.now(); !paid && Date.now() - t < 40_000;) await sleep(200);
const w = await wallet(), place = state.placements.indexOf(0) + 1, due = [50, 30, 20, 12][place - 1] + (place === 1 ? 100 : 0), goals = (paid?.reached ?? []).reduce((s, g) => s + g.pay, 0);
ok('paid once the database was back', paid && paid.pay + paid.firstWin === due && w.buttons === due + goals, JSON.stringify({ place, paid, buttons: w.buttons }));
ws.close();
process.exit(bad ? 1 : 0);
