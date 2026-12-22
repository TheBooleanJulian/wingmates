// Aeroplane Chess rules as a pure state machine: every function returns a new state plus the
// events that led to it, in order, for the client to animate. No randomness lives here; the
// caller supplies the die value, so an online client can replay exactly what the server did.

import {
  FLIGHT_CROSSES, FLIGHT_FROM, FLIGHT_TO, HANGAR, HOME, LAST_TRACK, PAD,
  isOwnColour, oppositeSeat, trackCell, type Seat,
} from './board.ts';

export interface Rules {
  /** Three 6s in a row lose the turn; the third 6 isn't played. */
  threeSixesForfeit: boolean;
  /** A shortcut flight sends home any opposing plane on the home-column cell it crosses. */
  flightCapture: boolean;
  /** Keep playing for the remaining places after the first player finishes. */
  playOn: boolean;
}

export const DEFAULT_RULES: Rules = { threeSixesForfeit: true, flightCapture: true, playOn: false };

export interface GameState {
  rules: Rules;
  /** Seats in play, in turn order. */
  seats: Seat[];
  /** planes[seat][plane] = step; seats not in play stay in the hangar. */
  planes: number[][];
  turn: Seat;
  phase: 'roll' | 'move' | 'over';
  /** The die waiting to be played, only in phase 'move'. */
  die: number | null;
  /** 6s rolled in a row this turn. */
  sixes: number;
  /** Seats that brought all four planes home, in order. */
  finished: Seat[];
  /** Final order, best first, once phase is 'over'. */
  placements: Seat[];
}

export interface PlaneRef { seat: Seat; plane: number }

export type GameEvent =
  | { type: 'rolled'; seat: Seat; value: number }
  | { type: 'forfeited'; seat: Seat }
  | { type: 'noMove'; seat: Seat }
  | { type: 'launched'; seat: Seat; plane: number }
  /** Hops cell by cell; `path` includes the turn-round when overshooting the centre. */
  | { type: 'moved'; seat: Seat; plane: number; from: number; path: number[] }
  | { type: 'jumped' | 'flew'; seat: Seat; plane: number; from: number; to: number }
  | { type: 'captured'; by: PlaneRef; victim: PlaneRef; step: number }
  | { type: 'home'; seat: Seat; plane: number }
  | { type: 'finished'; seat: Seat; place: number }
  | { type: 'turn'; seat: Seat; extra: boolean }
  | { type: 'over'; placements: Seat[] };

export interface Result { state: GameState; events: GameEvent[] }

export function createGame(seats: readonly Seat[], rules: Partial<Rules> = {}, first?: Seat): GameState {
  const inPlay = [...new Set(seats)].sort((a, b) => a - b);
  if (inPlay.length !== seats.length || inPlay.length < 2 || inPlay.some((s) => ![0, 1, 2, 3].includes(s))) {
    throw new Error('A game needs 2 to 4 different seats');
  }
  const turn = first ?? inPlay[0]!;
  if (!inPlay.includes(turn)) throw new Error('The first seat is not in the game');
  return {
    rules: { ...DEFAULT_RULES, ...rules },
    seats: inPlay,
    planes: [0, 1, 2, 3].map(() => [HANGAR, HANGAR, HANGAR, HANGAR]),
    turn, phase: 'roll', die: null, sixes: 0, finished: [], placements: [],
  };
}

/** Planes that the current seat may move with this die. */
export function legalMoves(state: GameState, die: number): number[] {
  const moves: number[] = [];
  state.planes[state.turn]!.forEach((step, plane) => {
    if (step === HOME) return;
    if (step === HANGAR && die !== 6) return;
    moves.push(plane);
  });
  return moves;
}

/** Cells visited when moving `die` cells from `step`, bouncing off the centre on an overshoot. */
export function hopPath(step: number, die: number): number[] {
  const path: number[] = [];
  let at = step;
  let dir = 1;
  for (let i = 0; i < die; i++) {
    if (at === HOME) dir = -1;
    at += dir;
    path.push(at);
  }
  return path;
}

export function applyRoll(state: GameState, value: number): Result {
  if (state.phase !== 'roll') throw new Error(`Cannot roll in phase '${state.phase}'`);
  if (!Number.isInteger(value) || value < 1 || value > 6) throw new Error('A die shows 1 to 6');
  const next = structuredClone(state);
  const seat = next.turn;
  const events: GameEvent[] = [{ type: 'rolled', seat, value }];
  next.sixes = value === 6 ? next.sixes + 1 : 0;

  if (next.rules.threeSixesForfeit && next.sixes === 3) {
    events.push({ type: 'forfeited', seat });
    passTurn(next, events);
  } else if (legalMoves(next, value).length === 0) {
    // Never happens on a 6: any plane not yet home can use one.
    events.push({ type: 'noMove', seat });
    passTurn(next, events);
  } else {
    next.phase = 'move';
    next.die = value;
  }
  return { state: next, events };
}

export function applyMove(state: GameState, plane: number): Result {
  if (state.phase !== 'move' || state.die === null) throw new Error(`Cannot move in phase '${state.phase}'`);
  if (!legalMoves(state, state.die).includes(plane)) throw new Error(`Plane ${plane} cannot move on a ${state.die}`);
  const next = structuredClone(state);
  const { turn: seat, die } = state;
  const events: GameEvent[] = [];
  const own = next.planes[seat]!;
  const from = own[plane]!;

  if (from === HANGAR) {
    own[plane] = PAD;
    events.push({ type: 'launched', seat, plane });
  } else {
    const path = hopPath(from, die);
    own[plane] = path[path.length - 1]!;
    events.push({ type: 'moved', seat, plane, from, path });
    captureAt(next, seat, plane, events);
    resolveJumps(next, seat, plane, events);
    if (own[plane] === HOME) events.push({ type: 'home', seat, plane });
  }

  if (own.every((s) => s === HOME)) {
    next.finished.push(seat);
    events.push({ type: 'finished', seat, place: next.finished.length });
    if (!next.rules.playOn || next.finished.length >= next.seats.length - 1) {
      next.phase = 'over';
      next.die = null;
      next.placements = rank(next);
      events.push({ type: 'over', placements: [...next.placements] });
    } else {
      passTurn(next, events);
    }
  } else if (die === 6) {
    next.phase = 'roll';
    next.die = null;
    events.push({ type: 'turn', seat, extra: true });
  } else {
    passTurn(next, events);
  }
  return { state: next, events };
}

/**
 * One colour jump and one flight at most, in either order: 14 -> 18 -> 30, or 18 -> 30 -> 34.
 * That cap is the standard rule and is what rules out endless chains.
 */
function resolveJumps(state: GameState, seat: Seat, plane: number, events: GameEvent[]): void {
  const own = state.planes[seat]!;
  let jumped = false;
  let flown = false;
  for (;;) {
    const from = own[plane]!;
    if (!isOwnColour(seat, from)) return;
    if (from === FLIGHT_FROM && !flown) {
      flown = true;
      own[plane] = FLIGHT_TO;
      events.push({ type: 'flew', seat, plane, from, to: FLIGHT_TO });
      if (state.rules.flightCapture) captureCrossed(state, seat, plane, events);
    } else if (!jumped && from + 4 <= LAST_TRACK) {
      jumped = true;
      own[plane] = from + 4;
      events.push({ type: 'jumped', seat, plane, from, to: from + 4 });
    } else {
      return;
    }
    captureAt(state, seat, plane, events);
  }
}

function captureAt(state: GameState, seat: Seat, plane: number, events: GameEvent[]): void {
  const cell = trackCell(seat, state.planes[seat]![plane]!);
  if (cell === null) return;
  for (const other of state.seats) {
    if (other === seat) continue;
    state.planes[other]!.forEach((step, i) => {
      if (trackCell(other, step) === cell) sendBack(state, { seat, plane }, { seat: other, plane: i }, events);
    });
  }
}

function captureCrossed(state: GameState, seat: Seat, plane: number, events: GameEvent[]): void {
  const other = oppositeSeat(seat);
  state.planes[other]!.forEach((step, i) => {
    if (step === FLIGHT_CROSSES) sendBack(state, { seat, plane }, { seat: other, plane: i }, events);
  });
}

function sendBack(state: GameState, by: PlaneRef, victim: PlaneRef, events: GameEvent[]): void {
  const row = state.planes[victim.seat]!;
  events.push({ type: 'captured', by, victim, step: row[victim.plane]! });
  row[victim.plane] = HANGAR;
}

function passTurn(state: GameState, events: GameEvent[]): void {
  let i = state.seats.indexOf(state.turn);
  do i = (i + 1) % state.seats.length; while (state.finished.includes(state.seats[i]!));
  state.turn = state.seats[i]!;
  state.phase = 'roll';
  state.die = null;
  state.sixes = 0;
  events.push({ type: 'turn', seat: state.turn, extra: false });
}

/** Finishers first, then planes home, then total distance; a dead heat goes to the earlier seat. */
function rank(state: GameState): Seat[] {
  const home = (s: Seat) => state.planes[s]!.filter((p) => p === HOME).length;
  const distance = (s: Seat) => state.planes[s]!.reduce((sum, p) => sum + p, 0);
  const rest = state.seats
    .filter((s) => !state.finished.includes(s))
    .sort((a, b) => home(b) - home(a) || distance(b) - distance(a) || a - b);
  return [...state.finished, ...rest];
}
