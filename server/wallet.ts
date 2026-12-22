// A player's Buttons and what they've bought. Plain functions on plain data, so it can be tested without Cloudflare.
import { FIRST_WIN, owns, payFor, priceOf, type Paid, type WalletView } from '../shared/shop.ts';

export interface Wallet {
  buttons: number;
  owned: string[];
  /** Day number of the last first-win bonus. */
  winDay: number;
  /** Recent games already paid, so a retry can't pay twice. */
  receipts: string[];
  solo: { startedAt: number | null; day: number; games: number };
}

export const newWallet = (): Wallet => ({ buttons: 0, owned: [], winDay: -1, receipts: [], solo: { startedAt: null, day: -1, games: 0 } });

/** Days turn over at midnight in Singapore. */
const dayOf = (now: number) => Math.floor((now + 8 * 3600_000) / 86_400_000);

export const viewOf = (w: Wallet, now: number): WalletView => ({ buttons: w.buttons, owned: w.owned, firstWinReady: w.winDay !== dayOf(now) });

function pay(w: Wallet, place: number, againstPeople: boolean, now: number): Paid {
  const firstWin = place === 1 && w.winDay !== dayOf(now) ? FIRST_WIN : 0;
  if (firstWin) w.winDay = dayOf(now);
  const amount = payFor(place, againstPeople);
  w.buttons += amount + firstWin;
  return { place, pay: amount, firstWin, buttons: w.buttons };
}

/** Pays for an online game once, however often it's asked. Null if it was already paid. */
export function award(w: Wallet, receipt: string, place: number, againstPeople: boolean, now: number): Paid | null {
  if (w.receipts.includes(receipt)) return null;
  w.receipts = [...w.receipts.slice(-29), receipt];
  return pay(w, place, againstPeople, now);
}

export function buy(w: Wallet, id: string): 'ok' | 'unknown' | 'owned' | 'poor' {
  const price = priceOf(id);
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

export function soloFinish(w: Wallet, place: number, now: number): Paid | 'too-short' | 'enough-today' {
  const { startedAt } = w.solo, today = dayOf(now);
  w.solo.startedAt = null;
  if (startedAt === null || now - startedAt < SOLO.shortest) return 'too-short';
  if (w.solo.day !== today) [w.solo.day, w.solo.games] = [today, 0];
  if (w.solo.games >= SOLO.perDay) return 'enough-today';
  w.solo.games++;
  return pay(w, place, false, now);
}
