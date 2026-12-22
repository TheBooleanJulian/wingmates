// Bot policy. A bot sees only GameState, never the dice RNG, so it can't peek at future rolls.

import { HANGAR, HOME, type Seat } from './board.ts';
import { applyMove, applyRoll, legalMoves, type GameEvent, type GameState } from './rules.ts';
import { nextFloat, type RngState } from './rng.ts';

export type Difficulty = 'easy' | 'normal' | 'hard';

const LEVELS: Record<Difficulty, { blunder: number; lookahead: boolean }> = {
  easy: { blunder: 0.6, lookahead: false },
  normal: { blunder: 0.1, lookahead: false },
  hard: { blunder: 0, lookahead: true },
};

/** Pick a plane in phase 'move'. `rng` is the bot's own stream, separate from the dice. */
export function chooseMove(state: GameState, level: Difficulty, rng: RngState): [number, RngState] {
  if (state.phase !== 'move' || state.die === null) throw new Error('There is no move to choose');
  const moves = legalMoves(state, state.die);
  const [chance, afterChance] = nextFloat(rng);
  const [pick, next] = nextFloat(afterChance);
  const { blunder, lookahead } = LEVELS[level];
  if (chance < blunder) return [moves[Math.floor(pick * moves.length)]!, next];

  const score = lookahead ? lookaheadScore : heuristicScore;
  let best = moves[0]!;
  let bestScore = -Infinity;
  for (const plane of moves) {
    const s = score(state, plane);
    if (s > bestScore) [best, bestScore] = [plane, s];
  }
  return [best, next];
}

/** Launch > capture > jump or fly > advance the furthest plane. */
function heuristicScore(state: GameState, plane: number): number {
  const { events } = applyMove(state, plane);
  const has = (...types: GameEvent['type'][]) => events.some((e) => types.includes(e.type));
  if (has('launched')) return 1000;
  const from = state.planes[state.turn]![plane]!;
  return (has('captured') ? 500 : 0) + (has('jumped', 'flew') ? 200 : 0) + from;
}

/** Position after the move, less the average damage of the next roll at the table. */
function lookaheadScore(state: GameState, plane: number): number {
  const seat = state.turn;
  const after = applyMove(state, plane).state;
  if (after.phase === 'over') return Infinity;
  if (after.turn === seat) return evaluate(after, seat);
  let total = 0;
  for (let die = 1; die <= 6; die++) {
    const rolled = applyRoll(after, die).state;
    if (rolled.phase !== 'move') {
      total += evaluate(rolled, seat);
      continue;
    }
    // Assume the opponent picks whatever is worst for us.
    total += Math.min(...legalMoves(rolled, die).map((m) => evaluate(applyMove(rolled, m).state, seat)));
  }
  return total / 6;
}

function evaluate(state: GameState, seat: Seat): number {
  let score = 0;
  for (const s of state.seats) {
    const value = state.planes[s]!.reduce((sum, step) => sum + planeValue(step), 0);
    score += s === seat ? value : -value / (state.seats.length - 1);
  }
  return score;
}

function planeValue(step: number): number {
  if (step === HANGAR) return 0;
  if (step === HOME) return 80;
  return 15 + step + (step > 50 ? 5 : 0); // leaving the hangar costs about six rolls
}
