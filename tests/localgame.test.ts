import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { isLocalGame, type LocalGame } from '../client/src/localgame.ts';
import { applyRoll, createGame } from '../engine/index.ts';
import { tallies } from '../shared/goals.ts';
import { PLAIN } from '../shared/shop.ts';

const game = (): LocalGame => ({ id: 39, state: createGame([0, 2]), dice: 39, mind: 7, me: 0, level: 'hard', outfits: [0, 1, 2, 3].map(() => ({ ...PLAIN })), table: 'birch', done: tallies() });

test('a saved game survives storage, while rolling and while choosing', () => {
  assert.ok(isLocalGame(JSON.parse(JSON.stringify(game()))));
  const state = applyRoll(game().state, 6).state;
  assert.equal(state.phase, 'move');
  assert.ok(isLocalGame(JSON.parse(JSON.stringify({ ...game(), state }))));
});

test('a damaged saved game is refused', () => {
  const g = game(), s = g.state;
  const bad: unknown[] = [null, 5, {}, { ...g, state: null }, { ...g, me: 1 }, { ...g, level: 'silly' }, { ...g, dice: -1 }, { ...g, outfits: [] }, { ...g, done: [{ bonks: 'x' }] },
    ...[{ seats: [0] }, { seats: [0, 0] }, { seats: [0, 9] }, { turn: 3 }, { phase: 'over' }, { phase: 'move', die: null }, { die: 4 }, { planes: [[0]] }, { planes: s.planes.map((p) => p.map(() => 99)) }, { placements: [0, 2] }].map((x) => ({ ...g, state: { ...s, ...x } }))];
  bad.forEach((v, i) => assert.equal(isLocalGame(v), false, `case ${i}`));
});

test('the news is complete, in order, and about this version', () => {
  const read = (p: string) => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8'));
  const news = read('../client/public/news.json') as { schema: number; entries: { id: string; type: string; version: string; date: string; title: object; text?: object; changes?: { kind: string; text: object }[] }[] };
  assert.equal(news.schema, 1);
  assert.equal(news.entries[0]!.version, read('../package.json').version);
  assert.deepEqual(news.entries.map((e) => e.date), news.entries.map((e) => e.date).sort().reverse());
  assert.equal(new Set(news.entries.map((e) => e.id)).size, news.entries.length);
  for (const e of news.entries) {
    for (const text of [e.title, e.text, ...(e.changes ?? []).map((c) => c.text)]) if (text) assert.deepEqual(Object.keys(text), ['en', 'zh-Hans', 'zh-Hant'], e.id);
    for (const c of e.changes ?? []) assert.ok(['new', 'improved', 'fixed'].includes(c.kind));
  }
});
