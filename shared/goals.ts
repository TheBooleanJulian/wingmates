// Daily quests and achievements: what is counted, what it takes, and what it pays. All of it pays by itself when a game ends.
import type { GameEvent, Seat } from '../engine/index.ts';

/** What one seat did in one game. */
export interface Tally { launches: number; bonks: number; flights: number; jumps: number; homes: number; hits: number }
/** The most believable in one game: bot games are counted by the browser, which can say anything. */
const MOST: Tally = { launches: 40, bonks: 40, flights: 30, jumps: 120, homes: 4, hits: 40 };
export const newTally = (): Tally => ({ launches: 0, bonks: 0, flights: 0, jumps: 0, homes: 0, hits: 0 });

/** Adds one step's events. `own` is false when a bot or the timer played it, which earns nothing; being bonked always counts. */
export function tallyUp(all: readonly Tally[], events: readonly GameEvent[], own = true): void {
  for (const e of events) {
    if (e.type === 'captured') {
      all[e.victim.seat]!.hits++;
      if (own) all[e.by.seat]!.bonks++;
    } else if (own && e.type === 'launched') all[e.seat]!.launches++;
    else if (own && e.type === 'flew') all[e.seat]!.flights++;
    else if (own && e.type === 'jumped') all[e.seat]!.jumps++;
    else if (own && e.type === 'home') all[e.seat]!.homes++;
  }
}
export const tallies = (): Tally[] => ([0, 1, 2, 3] as Seat[]).map(newTally);

/** A tally from a browser, or null if it isn't one. */
export function cleanTally(v: unknown): Tally | null {
  if (typeof v !== 'object' || v === null) return null;
  const t = newTally();
  for (const k of Object.keys(MOST) as (keyof Tally)[]) {
    const n = (v as Record<string, unknown>)[k];
    if (!Number.isInteger(n) || (n as number) < 0) return null;
    t[k] = Math.min(n as number, MOST[k]);
  }
  return t;
}

/** Everything that adds up over games. */
export const COUNTS = ['games', 'wins', 'podiums', 'online', 'launches', 'bonks', 'flights', 'jumps', 'homes', 'clean', 'triples'] as const;
export type Count = (typeof COUNTS)[number];
export type Counts = Partial<Record<Count, number>>;
/** `clean`: won without being bonked. `triples`: games with three bonks or more. */
export function countsOf(t: Tally, place: number, online: boolean): Counts {
  return {
    games: 1, wins: Number(place === 1), podiums: Number(place <= 2), online: Number(online), launches: t.launches, bonks: t.bonks, flights: t.flights,
    jumps: t.jumps, homes: t.homes, clean: Number(place === 1 && t.hits === 0), triples: Number(t.bonks >= 3),
  };
}

export interface Goal { count: Count; n: number; pay: number }
export const QUESTS = {
  play: { count: 'games', n: 2, pay: 40 }, podium: { count: 'podiums', n: 1, pay: 40 }, win: { count: 'wins', n: 1, pay: 50 },
  online: { count: 'online', n: 1, pay: 50 }, bonk: { count: 'bonks', n: 3, pay: 50 }, launch: { count: 'launches', n: 6, pay: 40 },
  fly: { count: 'flights', n: 1, pay: 40 }, jump: { count: 'jumps', n: 8, pay: 40 }, home: { count: 'homes', n: 6, pay: 50 },
} as const satisfies Record<string, Goal>;
export const BADGES = {
  takeoff: { count: 'launches', n: 1, pay: 50 }, winner: { count: 'wins', n: 1, pay: 100 }, ace: { count: 'wins', n: 10, pay: 300 },
  regular: { count: 'games', n: 10, pay: 100 }, flyer: { count: 'games', n: 50, pay: 300 }, company: { count: 'online', n: 10, pay: 200 },
  bumper: { count: 'bonks', n: 10, pay: 100 }, menace: { count: 'bonks', n: 100, pay: 400 }, triple: { count: 'triples', n: 1, pay: 100 },
  navigator: { count: 'flights', n: 25, pay: 200 }, homing: { count: 'homes', n: 50, pay: 200 }, spotless: { count: 'clean', n: 1, pay: 150 },
} as const satisfies Record<string, Goal>;
export type QuestId = keyof typeof QUESTS;
export type BadgeId = keyof typeof BADGES;
export type Reached = { kind: 'quest'; id: QuestId; pay: number } | { kind: 'badge'; id: BadgeId; pay: number };

/** Days turn over at midnight in Singapore. */
export const dayOf = (now: number): number => Math.floor((now + 8 * 3600_000) / 86_400_000);

/** The three quests of a day, the same for everyone. */
export function questsOn(day: number): QuestId[] {
  const left = Object.keys(QUESTS) as QuestId[];
  let x = (Math.imul(day, 48271) ^ 0x2545f491) >>> 0;
  return [0, 1, 2].map(() => {
    x = (Math.imul(x ^ (x >>> 15), 0x2c1b3c6d) + 0x9e3779b9) >>> 0;
    return left.splice((x >>> 8) % left.length, 1)[0]!;
  });
}

/** What a wallet remembers. `today` belongs to `day`. */
export interface Progress { totals: Counts; day: number; today: Counts }
export const progressOn = (p: Partial<Progress> | null | undefined, day: number): Progress =>
  ({ totals: { ...p?.totals }, day, today: p?.day === day ? { ...p.today } : {} });

/** Adds a game and says which goals it completed. A goal is reached at the moment its count passes the mark, so it can't pay twice. */
export function advance(before: Partial<Progress> | null | undefined, counts: Counts, day: number): { progress: Progress; reached: Reached[] } {
  const progress = progressOn(before, day), reached: Reached[] = [];
  const passes = (now: Counts, g: Goal) => (now[g.count] ?? 0) < g.n && (now[g.count] ?? 0) + (counts[g.count] ?? 0) >= g.n;
  for (const id of questsOn(day)) if (passes(progress.today, QUESTS[id])) reached.push({ kind: 'quest', id, pay: QUESTS[id].pay });
  for (const id of Object.keys(BADGES) as BadgeId[]) if (passes(progress.totals, BADGES[id])) reached.push({ kind: 'badge', id, pay: BADGES[id].pay });
  for (const c of COUNTS) for (const sum of [progress.totals, progress.today]) if (counts[c]) sum[c] = (sum[c] ?? 0) + counts[c]!;
  return { progress, reached };
}
