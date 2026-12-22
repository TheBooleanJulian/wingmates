import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CATALOGUE, KINDS, PLAIN, dress, featured, priceOf } from '../shared/shop.ts';
import { SOLO, award, buy, newWallet, soloFinish, soloStart, viewOf } from '../server/wallet.ts';

const DAY = 86_400_000;
/** 10:00 in Singapore. */
const T0 = Date.UTC(2026, 11, 22, 2);

test('places pay 100, 60, 40, 25 against people and half against bots, plus 100 for the first win of the day', () => {
  const w = newWallet();
  assert.deepEqual([2, 3, 4].map((p) => award(w, `a${p}`, p, true, T0)!.pay), [60, 40, 25]);
  assert.deepEqual([2, 3, 4].map((p) => award(w, `b${p}`, p, false, T0)!.pay), [30, 20, 12]);
  assert.equal(w.buttons, 187);
  assert.ok(viewOf(w, T0).firstWinReady);
  assert.deepEqual(award(w, 'c', 1, true, T0), { place: 1, pay: 100, firstWin: 100, buttons: 387 });
  assert.ok(!viewOf(w, T0).firstWinReady);
  assert.equal(award(w, 'd', 1, false, T0)!.firstWin, 0);
  assert.equal(award(w, 'e', 1, false, Date.UTC(2026, 11, 22, 15, 59))!.firstWin, 0, 'still the same day in Singapore');
  assert.equal(award(w, 'f', 1, false, Date.UTC(2026, 11, 22, 16))!.firstWin, 100, 'midnight there');
});

test('the same game never pays twice', () => {
  const w = newWallet();
  award(w, 'game', 1, true, T0);
  for (let i = 0; i < 29; i++) award(w, `other${i}`, 4, true, T0);
  const before = w.buttons;
  assert.equal(award(w, 'game', 1, true, T0 + DAY), null);
  assert.equal(w.buttons, before);
});

test('buying: exact price, never into debt, never twice, never something that does not exist', () => {
  const w = { ...newWallet(), buttons: 300 };
  assert.equal(buy(w, 'hat:crown'), 'poor');
  assert.equal(buy(w, 'hat:santa'), 'ok');
  assert.deepEqual([w.buttons, w.owned], [0, ['hat:santa']]);
  w.buttons = 1000;
  for (const id of ['hat:santa', 'hat:none', 'wings:cream']) assert.equal(buy(w, id), 'owned');
  for (const id of ['hat:toString', 'hat', '', 'hat:', 'constructor:name', 'hat:santa:x', '__proto__:x']) assert.equal(buy(w, id), 'unknown', id);
  assert.deepEqual([w.buttons, w.owned], [1000, ['hat:santa']]);
});

test('games against bots: too short, unannounced or beyond the daily limit pay nothing', () => {
  const w = newWallet();
  assert.equal(soloFinish(w, 1, T0), 'too-short');
  soloStart(w, T0);
  assert.equal(soloFinish(w, 1, T0 + SOLO.shortest - 1), 'too-short');
  let now = T0;
  for (let i = 0; i < SOLO.perDay; i++) {
    soloStart(w, now); now += SOLO.shortest;
    assert.equal(typeof soloFinish(w, 4, now), 'object');
    assert.equal(soloFinish(w, 4, now + SOLO.shortest), 'too-short', 'one start, one finish');
  }
  assert.equal(w.buttons, SOLO.perDay * 12);
  soloStart(w, now);
  assert.equal(soloFinish(w, 1, now + SOLO.shortest), 'enough-today');
  soloStart(w, now + DAY);
  assert.equal(typeof soloFinish(w, 1, now + DAY + SOLO.shortest), 'object');
});

test('the catalogue: a free default first, prices within the GDD range, and dress() only allows what is owned', () => {
  for (const kind of KINDS) {
    const items = Object.entries(CATALOGUE[kind]);
    assert.equal(items[0]![1][1], 0);
    for (const [value, [name, price]] of items) {
      assert.equal(priceOf(`${kind}:${value}`), price);
      assert.ok(name && (price === 0 || (price >= 150 && price <= 1500)), value);
    }
  }
  for (const junk of [null, 7, 'x', [], {}, { hat: '__proto__', wings: 5 }]) assert.deepEqual(dress(junk, 'everything'), PLAIN);
  assert.deepEqual(dress({ hat: 'crown', scarf: 'mint', wings: 'sky', die: 'gold' }, ['die:gold']), { hat: 'none', scarf: 'none', wings: 'sky', die: 'gold' });
});

test('three different featured items, changing weekly, and every paid item gets its turn', () => {
  const seen = new Set<string>();
  for (let w = 0; w < 60; w++) {
    const now = T0 + w * 7 * DAY, three = featured(now);
    assert.equal(new Set(three).size, 3);
    assert.notDeepEqual(featured(now + 7 * DAY), three);
    for (const id of three) { assert.ok(priceOf(id)! > 0); seen.add(id); }
  }
  assert.equal(seen.size, KINDS.flatMap((k) => Object.values(CATALOGUE[k])).filter(([, p]) => p > 0).length);
});
