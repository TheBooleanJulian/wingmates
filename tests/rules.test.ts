import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { applyMove, applyRoll, createGame, hopPath, legalMoves, nextDie, seedRng, type GameState, type Seat } from '../engine/index.ts';
import { position, types } from './helpers.ts';

/** Roll and move in one go. */
function play(state: GameState, die: number, plane = 0) {
  return applyMove(applyRoll(state, die).state, plane);
}
const idle = [-1, -1, -1, -1];

test('setup rejects bad seat lists', () => {
  assert.throws(() => createGame([0]));
  assert.throws(() => createGame([0, 0]));
  assert.throws(() => createGame([0, 7 as Seat]));
  assert.throws(() => createGame([0, 1], {}, 2));
  assert.equal(createGame([2, 0]).turn, 0);
});

test('only a 6 leaves the hangar; it goes to the pad and gives another roll', () => {
  const start = createGame([0, 1, 2, 3]);
  const miss = applyRoll(start, 5);
  assert.deepEqual(types(miss.events), ['rolled', 'noMove', 'turn']);
  assert.equal(miss.state.turn, 1);
  assert.deepEqual(legalMoves(start, 6), [0, 1, 2, 3]);
  const launch = play(start, 6, 2);
  assert.deepEqual(launch.state.planes[0], [-1, -1, 0, -1]);
  assert.deepEqual([launch.state.turn, launch.state.phase], [0, 'roll']);
});

test('a plain move walks each cell and passes the turn', () => {
  const r = play(position({ 0: [0, -1, -1, -1] }), 3);
  assert.deepEqual(r.events[0], { type: 'moved', seat: 0, plane: 0, from: 0, path: [1, 2, 3] });
  assert.equal(r.state.turn, 1);
});

test('landing on own colour jumps once', () => {
  const r = play(position({ 0: [1, -1, -1, -1] }), 1);
  assert.equal(r.state.planes[0]![0], 6);
  assert.deepEqual(types(r.events), ['moved', 'jumped', 'turn']);
});

test('jump then fly, and fly then jump, and then stop', () => {
  const a = play(position({ 0: [13, -1, -1, -1] }), 1);
  assert.equal(a.state.planes[0]![0], 30);
  assert.deepEqual(types(a.events), ['moved', 'jumped', 'flew', 'turn']);
  const b = play(position({ 0: [17, -1, -1, -1] }), 1);
  assert.equal(b.state.planes[0]![0], 34);
  assert.deepEqual(types(b.events), ['moved', 'flew', 'jumped', 'turn']);
});

test('the last own-colour cell does not jump into the home column', () => {
  assert.equal(play(position({ 0: [49, -1, -1, -1] }), 1).state.planes[0]![0], 50);
  assert.equal(play(position({ 0: [45, -1, -1, -1] }), 1).state.planes[0]![0], 50);
});

test('landing captures every opposing plane on the cell, but never your own', () => {
  // Seat 0 step 16 is seat 1 step 3 (13 cells behind).
  const r = play(position({ 0: [15, 16, -1, -1], 1: [3, 3, 4, -1] }), 1);
  assert.deepEqual(r.state.planes[1], [-1, -1, 4, -1]);
  assert.deepEqual(r.state.planes[0], [16, 16, -1, -1]);
  assert.deepEqual(r.events[1], { type: 'captured', by: { seat: 0, plane: 0 }, victim: { seat: 1, plane: 0 }, step: 3 });
});

test('passing over a plane does not capture it', () => {
  assert.deepEqual(play(position({ 0: [14, -1, -1, -1], 1: [2, -1, -1, -1] }), 2).state.planes[1], [2, -1, -1, -1]);
});

test('captures happen at every stop of a chain, in order', () => {
  // Seat 1 stands on seat 0's steps 14, 18 and 30.
  const r = play(position({ 0: [13, -1, -1, -1], 1: [1, 5, 17, -1] }), 1);
  assert.deepEqual(types(r.events), ['moved', 'captured', 'jumped', 'captured', 'flew', 'captured', 'turn']);
  assert.deepEqual(r.state.planes[1], idle);
});

test('a flight captures on the home column it crosses, unless switched off', () => {
  const planes = { 0: [17, -1, -1, -1], 2: [53, 52, -1, -1] };
  assert.deepEqual(play(position(planes), 1).state.planes[2], [-1, 52, -1, -1]);
  assert.deepEqual(play(position(planes, { flightCapture: false }), 1).state.planes[2], [53, 52, -1, -1]);
});

test('planes on a pad or in a home column are safe from landings', () => {
  const r = play(position({ 0: [51, -1, -1, -1], 1: [0, 51, 52, -1] }), 1);
  assert.deepEqual(r.state.planes[1], [0, 51, 52, -1]);
});

test('home needs an exact roll; an overshoot bounces back', () => {
  assert.deepEqual(hopPath(54, 5), [55, 56, 55, 54, 53]);
  const exact = play(position({ 0: [50, -1, -1, -1] }), 6);
  assert.deepEqual(types(exact.events), ['moved', 'home', 'turn']);
  assert.equal(play(position({ 0: [55, -1, -1, -1] }), 6).state.planes[0]![0], 51);
});

test('three 6s in a row lose the turn; the flag turns that off', () => {
  for (const threeSixesForfeit of [true, false]) {
    let s = createGame([0, 1], { threeSixesForfeit });
    s = play(s, 6, 0).state;
    s = play(s, 6, 1).state;
    const third = applyRoll(s, 6);
    assert.equal(third.state.turn, threeSixesForfeit ? 1 : 0);
    assert.equal(third.state.phase, threeSixesForfeit ? 'roll' : 'move');
    if (threeSixesForfeit) assert.deepEqual(third.state.planes[0], [0, 0, -1, -1]);
  }
});

test('6, 6, other, then a new turn starts the count again', () => {
  let s = createGame([0, 1]);
  s = play(s, 6, 0).state;
  s = play(s, 6, 1).state;
  s = play(s, 3, 0).state;
  assert.deepEqual([s.turn, s.sixes], [1, 0]);
});

test('the game ends at the first finisher, ranking by planes home, then distance, then seat', () => {
  const r = play(position({ 0: [56, 56, 56, 55], 1: [50, 50, 50, 50], 2: [56, 0, -1, -1], 3: [50, 50, 50, 50] }), 1, 3);
  assert.equal(r.state.phase, 'over');
  assert.deepEqual(r.state.placements, [0, 2, 1, 3]);
  assert.throws(() => applyRoll(r.state, 1));
});

test('playOn continues for the other places and skips finished seats', () => {
  const almost = [56, 56, 56, 55];
  let s = position({ 0: almost, 1: almost, 2: almost, 3: [5, -1, -1, -1] }, { playOn: true });
  s = play(s, 1, 3).state;
  assert.deepEqual([s.phase, s.turn], ['roll', 1]);
  s = applyRoll({ ...s, turn: 3, planes: [...s.planes.slice(0, 3), idle] }, 2).state;
  assert.equal(s.turn, 1, 'seat 0 has finished, so it is skipped');
  s = play(s, 1, 3).state;
  s = play(s, 1, 3).state;
  assert.equal(s.phase, 'over');
  assert.deepEqual(s.placements, [0, 1, 2, 3]);
});

test('illegal actions throw and the input state is never changed', () => {
  const s = position({ 0: [0, -1, 56, -1] });
  const before = structuredClone(s);
  assert.throws(() => applyMove(s, 0));
  for (const bad of [0, 7, 2.5]) assert.throws(() => applyRoll(s, bad));
  const rolled = applyRoll(s, 3).state;
  assert.throws(() => applyRoll(rolled, 3));
  assert.throws(() => applyMove(rolled, 1), /cannot move/);
  assert.throws(() => applyMove(rolled, 2), /cannot move/);
  applyMove(rolled, 0);
  assert.deepEqual(s, before);
});

test('dice are repeatable from a seed and fair', () => {
  const count = [0, 0, 0, 0, 0, 0];
  let a = seedRng(39), b = seedRng(39);
  for (let i = 0; i < 60000; i++) {
    const [x, na] = nextDie(a);
    const [y, nb] = nextDie(b);
    assert.equal(x, y);
    [a, b] = [na, nb];
    count[x - 1]!++;
  }
  for (const c of count) assert.ok(Math.abs(c - 10000) < 400, `${count}`);
});

test('the engine imports nothing from outside its folder', () => {
  const dir = new URL('../engine/', import.meta.url);
  for (const f of readdirSync(dir)) {
    for (const m of readFileSync(new URL(f, dir), 'utf8').matchAll(/from '([^']+)'/g)) assert.match(m[1]!, /^\.\/[a-z]+\.ts$/);
  }
});
