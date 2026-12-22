// Needs a database: node tools/db-local.mjs, then TEST_DATABASE_URL=... npm test. Skipped without one.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, test } from 'node:test';
import postgres from 'postgres';
import { Store, withDb, type OldWallet } from '../server/store.ts';
import { dayOf, newTally } from '../shared/goals.ts';
import { SOLO } from '../server/wallet.ts';

const url = process.env.TEST_DATABASE_URL, opts = { skip: url ? false : 'no TEST_DATABASE_URL' };
const connect = (u: string, max: number) => postgres(u, { max, fetch_types: false, onnotice: () => {} });
const sql = url ? connect(url, 8) : null!, owner = url ? connect(url.replace('wingmates_app@', 'postgres@'), 1) : null!;
after(async () => { await Promise.all([sql?.end(), owner?.end()]); });
const newId = () => randomBytes(32).toString('hex');
const store = (now?: () => number, old?: (id: string) => Promise<OldWallet | null>) => new Store(sql, old, now);
const code = async (buttons: number, more = {}) => (await owner`insert into wingmates.codes ${owner({ buttons, ...more })} returning code`)[0]!.code as string;
/** The balance must always equal what the ledger says. */
const balanced = async (id: string) => {
  const [r] = await sql`select buttons, (select coalesce(sum(amount), 0)::int from wingmates.ledger where wallet_id = ${id}) as total from wingmates.wallets where id = ${id}`;
  assert.equal(r!.buttons, r!.total);
};

test('looking at a wallet does not create one', opts, async () => {
  const id = newId();
  assert.deepEqual(await store().view(id), { buttons: 0, owned: [], firstWinReady: true, progress: { totals: {}, day: dayOf(Date.now()), today: {} } });
  assert.equal((await sql`select 1 from wingmates.wallets where id = ${id}`).length, 0);
});

test('a game pays once, even when asked ten times at once', opts, async () => {
  const id = newId(), s = store();
  const got = await Promise.all(Array.from({ length: 10 }, () => s.award(id, 'game-1', 1, true)));
  assert.deepEqual(got.filter(Boolean), [{ place: 1, pay: 100, firstWin: 100, reached: [], buttons: 200 }]);
  assert.equal((await s.award(id, 'game-2', 2, true))!.buttons, 260);
  await balanced(id);
});

test('purchases at the same moment cannot spend the same Buttons', opts, async () => {
  const id = newId(), s = store();
  await s.award(id, 'g', 1, true); // 200
  const got = await Promise.all(['scarf:cherry', 'scarf:mint', 'die:cherry', 'wings:cocoa', 'hat:beanie', 'hat:beanie'].map((i) => s.buy(id, i)));
  assert.equal(got.filter((r) => r.result === 'ok').length, 1);
  const v = await s.view(id);
  assert.equal(v.owned.length, 1);
  assert.ok(v.buttons >= 0 && v.buttons <= 50);
  assert.equal((await s.buy(id, v.owned[0]!)).result, 'owned');
  assert.equal((await s.buy(newId(), 'hat:nope')).result, 'unknown');
  await balanced(id);
});

test('games against bots keep their limits', opts, async () => {
  let now = Date.now();
  const id = newId(), s = store(() => now);
  assert.equal(await s.soloFinish(id, 1), 'too-short');
  await s.soloStart(id);
  now += SOLO.shortest;
  const got = await Promise.all(Array.from({ length: 6 }, () => s.soloFinish(id, 1)));
  assert.equal(got.filter((r) => typeof r === 'object').length, 1);
  assert.equal((await s.view(id)).buttons, 150);
  await balanced(id);
});

test('bonus codes work for everyone, once each; limits, expiry and repeatable codes are kept to', opts, async () => {
  const s = store(), a = newId(), open = await code(500);
  assert.match(open, /^[A-F0-9]{10}$/);
  assert.deepEqual((await Promise.all([s.redeem(a, open), s.redeem(a, open), s.redeem(a, open)])).map((r) => r.result).sort(), ['ok', 'used', 'used']);
  const crowd = await Promise.all(Array.from({ length: 8 }, () => s.redeem(newId(), open)));
  assert.ok(crowd.every((r) => r.result === 'ok' && r.buttons === 500), 'any player, no limit by default');
  const three = await code(40, { max_uses: 3 });
  const rush = await Promise.all(Array.from({ length: 8 }, () => s.redeem(newId(), three)));
  assert.equal(rush.filter((r) => r.result === 'ok').length, 3);
  const word = `MONEYBAGS-${newId().slice(0, 8).toUpperCase()}`;
  await code(10, { code: word, repeatable: true });
  for (let i = 0; i < 3; i++) assert.equal((await s.redeem(a, word)).result, 'ok');
  assert.equal((await s.view(a)).buttons, 530);
  assert.equal((await s.redeem(a, await code(9, { expires_at: new Date(Date.now() - 1000) }))).result, 'unknown');
  assert.equal((await s.redeem(a, "X' OR '1'='1")).result, 'unknown');
  await balanced(a);
});

test('a wallet from before Postgres moves over once, and its games stay paid', opts, async () => {
  const id = newId(), old: OldWallet = { buttons: 90, owned: ['hat:beanie'], winDay: 5, receipts: ['old-game'], solo: { startedAt: null, day: 3, games: 2 } };
  const s = store(undefined, async () => old);
  await Promise.all([s.view(id), s.view(id), s.soloStart(id)]);
  const { progress, ...rest } = await s.view(id);
  assert.deepEqual(rest, { buttons: 90, owned: ['hat:beanie'], firstWinReady: true });
  assert.deepEqual(progress.totals, {});
  assert.equal(await s.award(id, 'old-game', 1, true), null);
  assert.equal((await s.buy(id, 'hat:beanie')).result, 'owned');
});

test("the game's role cannot make codes, raise them, delete, or see other apps' data", opts, async () => {
  const c = await code(10);
  for (const q of [
    sql`insert into wingmates.codes (buttons) values (99999)`, sql`update wingmates.codes set buttons = 99999 where code = ${c}`,
    sql`update wingmates.codes set max_uses = 99`, sql`delete from wingmates.wallets`, sql`delete from wingmates.ledger`,
    sql`update wingmates.ledger set amount = 0`, sql`create table wingmates.x ()`,
  ]) await assert.rejects(q, /permission denied/);
});

test('a database that is away fails within seconds', opts, async () => {
  const t = Date.now();
  await assert.rejects(withDb('postgres://x@127.0.0.1:1/x', () => {}, (db) => new Store(db).view(newId())));
  assert.ok(Date.now() - t < 9000);
});

test('goals are counted and paid once per game, together with the place', opts, async () => {
  const id = newId(), s = store(), tally = { ...newTally(), launches: 5, bonks: 3, homes: 4 };
  const got = (await Promise.all(Array.from({ length: 6 }, () => s.award(id, 'g1', 1, true, tally)))).filter(Boolean);
  assert.equal(got.length, 1);
  const earned = got[0]!.reached.reduce((sum, r) => sum + r.pay, 0);
  assert.ok(got[0]!.reached.some((r) => r.id === 'winner') && got[0]!.reached.some((r) => r.id === 'triple'));
  const v = await s.view(id);
  assert.equal(v.buttons, 200 + earned);
  assert.deepEqual([v.progress.totals.games, v.progress.totals.bonks, v.progress.today.launches], [1, 3, 5]);
  const more = await Promise.all(['g2', 'g3', 'g4'].map((g) => s.award(id, g, 2, true, tally)));
  assert.equal(more.flatMap((m) => m!.reached).filter((r) => r.kind === 'badge' && r.id === 'bumper').length, 1);
  assert.equal((await s.view(id)).progress.totals.bonks, 12);
  await balanced(id);
});
