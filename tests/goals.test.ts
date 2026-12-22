import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BADGES, COUNTS, QUESTS, advance, cleanTally, countsOf, dayOf, newTally, questsOn, tallies, tallyUp, type Progress } from '../shared/goals.ts';

test('each day has three different quests, every quest comes up, and days differ', () => {
  const seen = new Map<string, number>();
  let same = 0;
  for (let d = 20000; d < 20365; d++) {
    const q = questsOn(d);
    assert.equal(new Set(q).size, 3);
    assert.deepEqual(q, questsOn(d));
    if (q.join() === questsOn(d + 1).join()) same++;
    for (const id of q) seen.set(id, (seen.get(id) ?? 0) + 1);
  }
  assert.equal(seen.size, Object.keys(QUESTS).length);
  assert.ok(Math.min(...seen.values()) > 60, JSON.stringify([...seen]));
  assert.ok(same < 5);
  assert.equal(dayOf(Date.UTC(2026, 11, 23, 16)) - dayOf(Date.UTC(2026, 11, 23, 15, 59)), 1, 'midnight in Singapore');
});

test('a goal pays once, when its count passes the mark, and quests start over each day', () => {
  const day = 20500, counts = countsOf({ ...newTally(), launches: 6, bonks: 4, flights: 1, jumps: 8, homes: 4 }, 1, true);
  let p: Partial<Progress> = {};
  const got: string[] = [];
  for (let i = 0; i < 60; i++) {
    const r = advance(p, counts, day);
    p = r.progress;
    got.push(...r.reached.map((x) => `${x.kind} ${x.id}`));
  }
  assert.equal(new Set(got).size, got.length);
  assert.equal(got.length, 3 + Object.keys(BADGES).length);
  const next = advance(p, counts, day + 1);
  assert.ok(next.reached.length && next.reached.every((r) => r.kind === 'quest'));
  assert.equal(next.progress.today.games, 1);
  assert.equal(next.progress.totals.games, 61);
});

test('a clean win needs a win and no bonk; places count', () => {
  assert.deepEqual([countsOf(newTally(), 1, false).clean, countsOf(newTally(), 2, false).clean, countsOf({ ...newTally(), hits: 1 }, 1, false).clean], [1, 0, 0]);
  assert.deepEqual([1, 2, 3].map((p) => countsOf(newTally(), p, false).podiums), [1, 1, 0]);
  assert.deepEqual(Object.keys(countsOf(newTally(), 1, true)).sort(), [...COUNTS].sort());
});

test('what a bot played earns nothing, but its victims were still hit', () => {
  const t = tallies(), bonk = { type: 'captured', by: { seat: 0, plane: 0 }, victim: { seat: 2, plane: 1 }, step: 4 } as const;
  tallyUp(t, [{ type: 'launched', seat: 0, plane: 0 }, bonk], false);
  assert.deepEqual([t[0], t[2]!.hits], [newTally(), 1]);
  tallyUp(t, [{ type: 'launched', seat: 0, plane: 0 }, bonk, { type: 'flew', seat: 0, plane: 0, from: 1, to: 2 }, { type: 'jumped', seat: 0, plane: 0, from: 1, to: 5 }, { type: 'home', seat: 0, plane: 0 }]);
  assert.deepEqual(t[0], { launches: 1, bonks: 1, flights: 1, jumps: 1, homes: 1, hits: 0 });
});

test("a browser's tally is capped, and nonsense is refused", () => {
  assert.equal(cleanTally({ ...newTally(), homes: 999 })!.homes, 4);
  for (const bad of [null, undefined, 7, 'x', {}, { ...newTally(), bonks: -1 }, { ...newTally(), bonks: 1.5 }, { ...newTally(), bonks: '3' }]) assert.equal(cleanTally(bad), null);
});
