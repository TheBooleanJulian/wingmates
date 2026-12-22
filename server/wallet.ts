// A player's Buttons and what they've bought. Plain functions on plain data, so it can be tested without a database. store.ts keeps it.
import { advance, countsOf, dayOf, progressOn, type Progress, type Tally } from '../shared/goals.ts';
import { FIRST_WIN, costOf, owns, payFor, type Paid, type WalletView } from '../shared/shop.ts';

export interface Wallet {
  buttons: number;
  owned: string[];
  /** Day number of the last first-win bonus. */
  winDay: number;
  solo: { startedAt: number | null; day: number; games: number };
  progress: Partial<Progress>;
}

export const newWallet = (): Wallet => ({ buttons: 0, owned: [], winDay: -1, solo: { startedAt: null, day: -1, games: 0 }, progress: {} });

export const viewOf = (w: Wallet, now: number): WalletView => ({ buttons: w.buttons, owned: w.owned, firstWinReady: w.winDay !== dayOf(now), progress: progressOn(w.progress, dayOf(now)) });

/** `did` is missing for games from before goals existed; they pay by place only. */
export function pay(w: Wallet, place: number, againstPeople: boolean, now: number, did?: { tally: Tally; online: boolean } | null): Paid {
  const firstWin = place === 1 && w.winDay !== dayOf(now) ? FIRST_WIN : 0;
  if (firstWin) w.winDay = dayOf(now);
  const amount = payFor(place, againstPeople);
  const { progress, reached } = did ? advance(w.progress, countsOf(did.tally, place, did.online), dayOf(now)) : { progress: w.progress, reached: [] };
  w.progress = progress;
  w.buttons += amount + firstWin + reached.reduce((sum, r) => sum + r.pay, 0);
  return { place, pay: amount, firstWin, reached, buttons: w.buttons };
}

export function buy(w: Wallet, id: string, now: number): 'ok' | 'unknown' | 'owned' | 'poor' {
  const price = costOf(id, now);
  if (price === null) return 'unknown';
  if (owns(w.owned, id)) return 'owned';
  if (w.buttons < price) return 'poor';
  w.buttons -= price;
  w.owned = [...w.owned, id];
  return 'ok';
}

/**
 * Games against bots run in the browser, so their result can't be checked. These two limits keep a made-up
 * result from being worth more than playing: a game must take a while, and only so many count per day.
 */
export const SOLO = { shortest: 2 * 60_000, perDay: 10 };

export function soloStart(w: Wallet, now: number): void {
  w.solo.startedAt = now;
}

export function soloFinish(w: Wallet, place: number, now: number, tally: Tally | null = null): Paid | 'too-short' | 'enough-today' {
  const { startedAt } = w.solo, today = dayOf(now);
  w.solo.startedAt = null;
  if (startedAt === null || now - startedAt < SOLO.shortest) return 'too-short';
  if (w.solo.day !== today) [w.solo.day, w.solo.games] = [today, 0];
  if (w.solo.games >= SOLO.perDay) return 'enough-today';
  w.solo.games++;
  return pay(w, place, false, now, tally && { tally, online: false });
}
