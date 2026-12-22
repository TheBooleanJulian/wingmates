import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CATALOGUE, GIFTS, KINDS, PLAIN, costOf, dress, featured, priceOf } from '../shared/shop.ts';
import { SOLO, buy, newWallet, pay, soloFinish, soloStart, viewOf } from '../server/wallet.ts';

const DAY = 86_400_000;
/** 10:00 in Singapore. */
const T0 = Date.UTC(2026, 11, 22, 2);

test('places pay 100, 60, 40, 25 against people and half against bots, plus 100 for the first win of the day', () => {
  const w = newWallet();
  assert.deepEqual([2, 3, 4].map((p) => pay(w, p, true, T0).pay), [60, 40, 25]);
  assert.deepEqual([2, 3, 4].map((p) => pay(w, p, false, T0).pay), [30, 20, 12]);
  assert.equal(w.buttons, 187);
  assert.ok(viewOf(w, T0).firstWinReady);
  assert.deepEqual(pay(w, 1, true, T0), { place: 1, pay: 100, firstWin: 100, reached: [], buttons: 387 });
  assert.ok(!viewOf(w, T0).firstWinReady);
  assert.equal(pay(w, 1, false, T0).firstWin, 0);
  assert.equal(pay(w, 1, false, Date.UTC(2026, 11, 22, 15, 59)).firstWin, 0, 'still the same day in Singapore');
  assert.equal(pay(w, 1, false, Date.UTC(2026, 11, 22, 16)).firstWin, 100, 'midnight there');
});

test('buying: exact price, never into debt, never twice, never something that does not exist', () => {
  const w = { ...newWallet(), buttons: 300 };
  const T0 = Date.UTC(2026, 5, 1); // no gifts in June
  assert.equal(buy(w, 'hat:crown', T0), 'poor');
  assert.equal(buy(w, 'hat:santa', T0), 'ok');
  assert.deepEqual([w.buttons, w.owned], [0, ['hat:santa']]);
  w.buttons = 1000;
  for (const id of ['hat:santa', 'hat:none', 'wings:cream']) assert.equal(buy(w, id, T0), 'owned');
  for (const id of ['hat:toString', 'hat', '', 'hat:', 'constructor:name', 'hat:santa:x', '__proto__:x']) assert.equal(buy(w, id, T0), 'unknown', id);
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
    assert.equal(items[0]![1], 0);
    for (const [value, price] of items) {
      assert.equal(priceOf(`${kind}:${value}`), price);
      assert.ok((price === 0 || (price >= 150 && price <= 1500)), value);
    }
  }
  for (const junk of [null, 7, 'x', [], {}, { hat: '__proto__', wings: 5 }]) assert.deepEqual(dress(junk, 'everything'), PLAIN);
  assert.deepEqual(dress({ hat: 'crown', scarf: 'mint', wings: 'sky', die: 'gold' }, ['die:gold']), { hat: 'none', scarf: 'none', wings: 'sky', plane: 'classic', die: 'gold' });
});

test('three different featured items, changing weekly, and every paid item gets its turn', () => {
  const seen = new Set<string>();
  for (let w = 0; w < 60; w++) {
    const now = T0 + w * 7 * DAY, three = featured(now);
    assert.equal(new Set(three).size, 3);
    assert.notDeepEqual(featured(now + 7 * DAY), three);
    for (const id of three) { assert.ok(priceOf(id)! > 0); seen.add(id); }
  }
  assert.equal(seen.size, KINDS.flatMap((k) => Object.values(CATALOGUE[k])).filter((p) => p > 0).length);
});

test('the Santa hat is free in December, Singapore time, and stays yours', () => {
  const nov = Date.UTC(2026, 10, 30, 15, 59), dec = Date.UTC(2026, 10, 30, 16), last = Date.UTC(2026, 11, 31, 15, 59), jan = Date.UTC(2026, 11, 31, 16);
  assert.deepEqual([nov, dec, last, jan].map((t) => costOf('hat:santa', t)), [300, 0, 0, 300]);
  assert.equal(costOf('hat:crown', dec), 900);
  assert.equal(costOf('hat:nope', dec), null);
  const w = newWallet();
  assert.equal(buy(w, 'hat:santa', nov), 'poor');
  assert.equal(buy(w, 'hat:santa', dec), 'ok');
  assert.deepEqual([w.buttons, w.owned], [0, ['hat:santa']]);
  assert.equal(buy(w, 'hat:santa', jan), 'owned');
  assert.equal(dress({ ...PLAIN, hat: 'santa' }, w.owned).hat, 'santa');
  assert.equal(dress({ ...PLAIN, hat: 'santa' }, []).hat, 'none', 'it has to be taken first');
  assert.equal(featured(dec)[0], 'hat:santa');
  assert.equal(new Set(featured(dec)).size, 3);
  for (const id of Object.keys(GIFTS)) assert.ok(priceOf(id));
});
