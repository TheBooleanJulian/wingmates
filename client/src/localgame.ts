// A game against bots as it is kept in this browser, saved whenever the table waits for a decision.
import { HOME, type Difficulty, type GameState, type Seat } from '../../engine/index.ts';
import type { Tally } from '../../shared/goals.ts';
import type { Outfit, Table } from '../../shared/shop.ts';

export interface LocalGame {
  /** Tells games apart: which one the server's clock for Buttons belongs to. */
  id: number;
  state: GameState;
  /** The dice and the bots' whims carry on where they were, so loading again never changes a roll. */
  dice: number; mind: number;
  me: Seat; level: Difficulty; outfits: Outfit[]; table: Table; done: Tally[];
}

const whole = (v: unknown, lo: number, hi: number): v is number => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;
const list = (v: unknown, length: number, each: (x: unknown) => boolean): v is unknown[] => Array.isArray(v) && v.length === length && v.every(each);

/** Can this be played on? Browsers' storage can be edited or cut short. */
export function isLocalGame(v: unknown): v is LocalGame {
  const g = v as Partial<LocalGame> | null, s = g?.state as Partial<GameState> | undefined;
  if (!g || typeof g !== 'object' || !s || typeof s !== 'object') return false;
  const seat = (x: unknown) => whole(x, 0, 3), seats = s.seats as unknown;
  if (!Array.isArray(seats) || seats.length < 2 || seats.length > 4 || !seats.every(seat) || new Set(seats).size !== seats.length) return false;
  const rolled = s.phase === 'move' ? whole(s.die, 1, 6) : s.phase === 'roll' && s.die === null;
  return rolled && seats.includes(s.turn as Seat) && seats.includes(g.me as Seat) && whole(s.sixes, 0, 3) && !!s.rules && typeof s.rules === 'object'
    && list(s.planes, 4, (p) => list(p, 4, (x) => whole(x, -1, HOME))) && Array.isArray(s.finished) && s.finished.every(seat) && Array.isArray(s.placements) && s.placements.length === 0
    && [g.id, g.dice, g.mind].every((n) => whole(n, 0, 2 ** 32 - 1)) && ['easy', 'normal', 'hard'].includes(g.level as string)
    && list(g.outfits, 4, (o) => !!o && typeof o === 'object') && typeof g.table === 'string'
    && list(g.done, 4, (t) => !!t && typeof t === 'object' && Object.values(t).every((n) => whole(n, 0, 1e6)));
}

/** The game the server's clock is running for, so an old game picked up again starts the clock only when it has to. */
const KEY = 'wingmates.solo';
export const paidGame = {
  get: (): number | null => { try { return Number(localStorage.getItem(KEY)) || null; } catch { return null; } },
  set: (id: number | null): void => { try { if (id === null) localStorage.removeItem(KEY); else localStorage.setItem(KEY, String(id)); } catch { /* blocked storage: nothing is saved anyway */ } },
};
