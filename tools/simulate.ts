import {
  applyMove, applyRoll, chooseMove, createGame, nextDie, seedRng,
  type Difficulty, type GameEvent, type GameState, type Rules, type Seat,
} from '../engine/index.ts';

export interface SimOptions { seed: number; seats: readonly Seat[]; levels: readonly Difficulty[]; rules?: Partial<Rules> }

/** Play one all-bot game. `levels` is indexed by seat. */
export function simulate(o: SimOptions): { state: GameState; events: GameEvent[]; rolls: number } {
  let state = createGame(o.seats, o.rules, o.seats[o.seed % o.seats.length]);
  let dice = seedRng(o.seed * 2654435761);
  let mind = seedRng(o.seed * 40503 + 1);
  const events: GameEvent[] = [];
  let rolls = 0;
  while (state.phase !== 'over') {
    let r;
    if (state.phase === 'roll') {
      let value: number;
      [value, dice] = nextDie(dice);
      if (++rolls > 20000) throw new Error(`Game ${o.seed} doesn't end`);
      r = applyRoll(state, value);
    } else {
      let plane: number;
      [plane, mind] = chooseMove(state, o.levels[state.turn]!, mind);
      r = applyMove(state, plane);
    }
    state = r.state;
    events.push(...r.events);
  }
  return { state, events, rolls };
}
