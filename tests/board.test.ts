import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  FLIGHT_CROSSES, FLIGHT_FROM, FLIGHT_TO, SEATS, TRACK, cellColour, cellPoint, isOwnColour, oppositeSeat, stepPoint, trackCell,
} from '../engine/index.ts';

test('the track has 13 cells of each colour and neighbours never match', () => {
  const count = [0, 0, 0, 0];
  for (let c = 0; c < TRACK; c++) {
    count[cellColour(c)]!++;
    assert.notEqual(cellColour(c), cellColour((c + 1) % TRACK));
  }
  assert.deepEqual(count, [13, 13, 13, 13]);
});

test('own-colour steps are 2, 6, 10 ... 50 for every seat', () => {
  for (const seat of SEATS) {
    const own = Array.from({ length: 58 }, (_, i) => i - 1).filter((s) => isOwnColour(seat, s));
    assert.deepEqual(own, [2, 6, 10, 14, 18, 22, 26, 30, 34, 38, 42, 46, 50]);
  }
});

test('track cells sit on distinct points and consecutive cells touch', () => {
  const seen = new Set<string>();
  for (let c = 0; c < TRACK; c++) {
    const a = cellPoint(c), b = cellPoint((c + 1) % TRACK);
    seen.add(`${a.x},${a.y}`);
    assert.ok(Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) === 1);
  }
  assert.equal(seen.size, TRACK);
});

test('the last track cell leads straight into the home column', () => {
  for (const seat of SEATS) {
    const a = stepPoint(seat, 50), b = stepPoint(seat, 51);
    assert.equal(Math.hypot(a.x - b.x, a.y - b.y), 1);
  }
});

test('a drawn shortcut really passes over the cell the rules say it crosses', () => {
  for (const seat of SEATS) {
    const a = stepPoint(seat, FLIGHT_FROM), b = stepPoint(seat, FLIGHT_TO);
    assert.deepEqual({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, stepPoint(oppositeSeat(seat), FLIGHT_CROSSES));
  }
});

test('hangar bays are distinct and off the track; only track steps have a track cell', () => {
  const bays = SEATS.flatMap((s) => [0, 1, 2, 3].map((p) => JSON.stringify(stepPoint(s, -1, p))));
  assert.equal(new Set(bays).size, 16);
  for (const step of [-1, 0, 51, 56]) assert.equal(trackCell(1, step), null);
  assert.deepEqual(stepPoint(0, 0), { x: -3.98, y: -7 });
});
