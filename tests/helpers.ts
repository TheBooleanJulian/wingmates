import { createGame, type Difficulty, type GameEvent, type GameState, type Rules, type Seat } from '../engine/index.ts';
import { simulate } from '../tools/simulate.ts';

/** A game with planes placed by hand. */
export function position(planes: Partial<Record<Seat, number[]>>, rules: Partial<Rules> = {}, turn: Seat = 0): GameState {
  const state = createGame([0, 1, 2, 3], rules, turn);
  for (const [seat, steps] of Object.entries(planes)) state.planes[Number(seat)] = [...steps];
  return state;
}

export const types = (events: GameEvent[]) => events.map((e) => e.type);

/** Share of two-player games the first level wins, swapping seats every game. */
export function winShare(strong: Difficulty, weak: Difficulty, games: number): number {
  let wins = 0;
  for (let seed = 0; seed < games; seed++) {
    const flip = seed % 2 === 1;
    const levels: Difficulty[] = [flip ? weak : strong, 'easy', flip ? strong : weak, 'easy'];
    if (simulate({ seed, seats: [0, 2], levels }).state.placements[0] === (flip ? 2 : 0)) wins++;
  }
  return wins / games;
}
