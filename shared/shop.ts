// Everything you can wear or put on the table, what it costs, and what games pay. Looks only: nothing here changes play.
import type { Progress, Reached } from './goals.ts';

export const KINDS = ['hat', 'scarf', 'wings', 'plane', 'die', 'table'] as const;
export type Kind = (typeof KINDS)[number];

/** Price in Buttons; 0 is free for everyone. The first of each kind is the default. Names are in client/src/lang. */
export const CATALOGUE = {
  hat: { none: 0, propeller: 0, beanie: 150, flowers: 250, santa: 300, graduation: 400, crown: 900 },
  scarf: { none: 0, cherry: 150, mint: 150, candy: 350 },
  wings: { cream: 0, sky: 0, cocoa: 200, blossom: 250, night: 250, candy: 350, bee: 350, ladybird: 400, honey: 500, patchwork: 600, rainbow: 800, starry: 1000 },
  plane: { classic: 0, seaplane: 400, cloud: 600, balloons: 700, dragon: 900, rocket: 1200 },
  die: { ivory: 0, cherry: 200, midnight: 300, heart: 350, cookie: 400, watermelon: 450, gold: 600, jelly: 600, paw: 700, rainbow: 900, galaxy: 1200 },
  table: { birch: 0, oak: 0, white: 300, polka: 500, picnic: 800, tatami: 900, marble: 1200, stars: 1500, sakura: 1500, sky: 1500 },
} as const satisfies Record<Kind, Record<string, number>>;

export type Hat = keyof typeof CATALOGUE.hat;
export type Scarf = keyof typeof CATALOGUE.scarf;
export type Wings = keyof typeof CATALOGUE.wings;
export type Plane = keyof typeof CATALOGUE.plane;
export type DieSkin = keyof typeof CATALOGUE.die;
export type Table = keyof typeof CATALOGUE.table;
/** What each player wears and rolls. The table is shared, so it isn't part of it. */
export interface Outfit { hat: Hat; scarf: Scarf; wings: Wings; plane: Plane; die: DieSkin }
export const PLAIN: Outfit = { hat: 'none', scarf: 'none', wings: 'cream', plane: 'classic', die: 'ivory' };
export const BARE_TABLE: Table = 'birch';

/** `hat:santa`: how the wallet remembers a purchase. */
export type ItemId = `${Kind}:${string}`;

/** Price of an item, or null if there's no such thing. */
export function priceOf(id: string): number | null {
  const [kind, value, extra] = id.split(':');
  if (extra !== undefined || !KINDS.includes(kind as Kind)) return null;
  const items: Record<string, number> = CATALOGUE[kind as Kind];
  return Object.hasOwn(items, value!) ? items[value!]! : null;
}

/** Free to take home in one month of every year (1 to 12, Singapore time), and yours to keep after it. */
export const GIFTS: Readonly<Partial<Record<ItemId, number>>> = { 'hat:santa': 12 };
export const isGift = (id: string, now: number): boolean => {
  const month = Object.hasOwn(GIFTS, id) ? GIFTS[id as ItemId] : undefined;
  return month !== undefined && new Date(now + 8 * 3600_000).getUTCMonth() + 1 === month;
};
/** What it costs today. */
export const costOf = (id: string, now: number): number | null => (isGift(id, now) ? 0 : priceOf(id));

export const owns = (owned: readonly string[], id: string): boolean => priceOf(id) === 0 || owned.includes(id);

/** Anything unknown, missing or not owned becomes the plain version. */
export function dress(v: unknown, owned: readonly string[] | 'everything'): Outfit {
  const o = (typeof v === 'object' && v !== null ? v : {}) as Record<string, unknown>;
  const pick = <K extends keyof Outfit>(kind: K): Outfit[K] => {
    const id = `${kind}:${String(o[kind])}`, known = priceOf(id) !== null;
    return known && (owned === 'everything' || owns(owned, id)) ? o[kind] as Outfit[K] : PLAIN[kind];
  };
  return { hat: pick('hat'), scarf: pick('scarf'), wings: pick('wings'), plane: pick('plane'), die: pick('die') };
}

/** The table someone may lay out: theirs, or the plain one. */
export const tableFor = (v: unknown, owned: readonly string[] | 'everything'): Table =>
  (priceOf(`table:${String(v)}`) !== null && (owned === 'everything' || owns(owned, `table:${String(v)}`)) ? v as Table : BARE_TABLE);

/** Buttons for 1st to 4th place against people; half against bots only. */
export const PLACE_PAY = [100, 60, 40, 25] as const;
export const FIRST_WIN = 100;
export const payFor = (place: number, againstPeople: boolean): number => Math.floor((PLACE_PAY[place - 1] ?? 0) * (againstPeople ? 1 : 0.5));

const WEEK = 7 * 24 * 3600_000;
/** Three paid items to show off this week, gifts first. The same for everyone, worked out from the date. */
export function featured(now: number): ItemId[] {
  const paid = KINDS.flatMap((k) => Object.entries(CATALOGUE[k]).filter(([, price]) => price > 0).map(([v]): ItemId => `${k}:${v}`));
  const week = Math.floor(now / WEEK);
  return [...new Set([...paid.filter((id) => isGift(id, now)), ...[0, 1, 2].map((i) => paid[(week * 3 + i * 5) % paid.length]!)])].slice(0, 3);
}

/** `buttons` is the balance after all of it. */
export interface Paid { place: number; pay: number; firstWin: number; reached: Reached[]; buttons: number }
export interface WalletView { buttons: number; owned: string[]; firstWinReady: boolean; progress: Progress }
