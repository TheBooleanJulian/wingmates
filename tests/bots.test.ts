import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyRoll, chooseMove, createGame, legalMoves, seedRng, type Difficulty, type Seat } from '../engine/index.ts';
import { simulate } from '../tools/simulate.ts';
import { position } from './helpers.ts';

/** What a level picks when it doesn't blunder, by majority over many bot seeds. */
function usual(planes: number[], die: number, level: Difficulty, others: Partial<Record<Seat, number[]>> = {}) {
  const state = applyRoll(position({ ...others, 0: planes }), die).state;
  const votes = [0, 0, 0, 0];
  for (let i = 0; i < 50; i++) votes[chooseMove(state, level, seedRng(i * 7919))[0]]!++;
  return votes.indexOf(Math.max(...votes));
}

test('normal follows launch > capture > jump > furthest', () => {
  assert.equal(usual([40, -1, 0, 0], 6, 'normal'), 1);
  assert.equal(usual([15, 1, 40, -1], 1, 'normal', { 1: [3, -1, -1, -1] }), 0);
  assert.equal(usual([1, 40, 30, -1], 1, 'normal'), 0);
  assert.equal(usual([20, 40, 30, -1], 1, 'normal'), 1);
});

test('hard takes a win when there is one', () => {
  assert.equal(usual([55, 56, 56, 56], 1, 'hard'), 0);
});

test('every level only ever returns legal moves', () => {
  for (const level of ['easy', 'normal', 'hard'] as const) {
    for (let seed = 0; seed < 40; seed++) {
      const s = applyRoll(position({ 0: [56, -1, 7, 52] }), 1 + (seed % 6)).state;
      assert.ok(legalMoves(s, s.die!).includes(chooseMove(s, level, seedRng(seed))[0]));
    }
  }
  assert.throws(() => chooseMove(createGame([0, 1]), 'easy', 1));
});

test('whole games finish, stay valid and replay exactly from their seed', () => {
  for (let seed = 0; seed < 60; seed++) {
    const seats: Seat[] = seed % 3 === 0 ? [0, 2] : seed % 3 === 1 ? [0, 1, 3] : [0, 1, 2, 3];
    const run = () => simulate({ seed, seats, levels: ['normal', 'easy', 'normal', 'easy'], rules: { playOn: seed % 2 === 0 } });
    const a = run();
    assert.deepEqual(a, run());
    assert.deepEqual([...a.state.placements].sort(), seats);
    for (const p of a.state.planes.flat()) assert.ok(p >= -1 && p <= 56);
  }
});
