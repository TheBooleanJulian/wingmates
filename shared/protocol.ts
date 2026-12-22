// What the browser and the server say to each other. The server never trusts a message: everything
// from a client goes through parseClient().
import type { Difficulty, GameState, Seat } from '../engine/index.ts';
import { dress, tableFor, type Outfit, type Paid, type Table } from './shop.ts';

/** No 0/O, 1/I/L: codes get read out loud. */
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 6;
export const NAME_LENGTH = 16;
export const MAX_MESSAGE = 1000;

export type ClientMsg =
  /** `token` is the key to a seat, `wallet` the key to your Buttons. */
  | { t: 'join'; name: string; seat: Seat; outfit: Outfit; table: Table; token?: string; wallet?: string }
  | { t: 'me'; name: string; seat: Seat; outfit: Outfit; table: Table }
  | { t: 'table'; bots: number; level: Difficulty }
  /** The host opens the room to anyone, or closes it to newcomers without the code. */
  | { t: 'list'; on: boolean }
  | { t: 'start' }
  /** `seq` is the last step seen, so a click that arrives after the timer already played is ignored. */
  | { t: 'roll'; seq: number }
  | { t: 'move'; seq: number; plane: number }
  /** Back after a bot took over for not playing. Playing or sending an emote says the same. */
  | { t: 'back' }
  | { t: 'emote'; emote: Emote }
  | { t: 'sync' }
  | { t: 'leave' };

/** All that players can say to each other: there is no chat. */
export const EMOTES = ['happy', 'laugh', 'love', 'wow', 'cry', 'angry'] as const;
export type Emote = (typeof EMOTES)[number];

/** `idle`: connected, but let the timer run out so often that a bot plays for them until they're back. */
/** An open room as the list shows it. `host` is a given name. */
export interface OpenRoom { code: string; host: string; players: number; bots: number; level: Difficulty }

export interface PlayerView { seat: Seat; name: string; outfit: Outfit; here: boolean; idle: boolean }
export interface RoomView {
  code: string;
  /** Public rooms come from the queue: no host, given names, and they start by themselves. */
  open: 'private' | 'public';
  /** A private room its host has put on the list of open rooms. */
  listed: boolean;
  /** Strangers may be here, so everyone goes by a given name. */
  given: boolean;
  /** Milliseconds until a public game starts. Null in a public lobby means its game is over. */
  startsIn: number | null;
  phase: 'lobby' | 'playing';
  players: PlayerView[];
  host: Seat | null;
  bots: number;
  level: Difficulty;
  /** The host's table. Null in public rooms, where everyone sees their own. */
  table: Table | null;
  /** Milliseconds the player whose turn it is has left; null when nobody is being waited for. */
  left: number | null;
}

/** Strangers get a name made of these, so nobody can write to them through a name. */
export const GIVEN = {
  first: ['Sunny', 'Cosy', 'Merry', 'Sleepy', 'Brave', 'Fluffy', 'Lucky', 'Gentle', 'Jolly', 'Snug', 'Breezy', 'Bouncy'],
  second: ['Otter', 'Panda', 'Robin', 'Koala', 'Finch', 'Fox', 'Hedgehog', 'Seal', 'Badger', 'Puffin', 'Mole', 'Deer'],
} as const;

export type ErrorCode = 'not-found' | 'full' | 'started' | 'busy';
export type Act = { roll: number } | { plane: number };

export type ServerMsg =
  /** The token is this player's key to the seat. Only they ever get it. */
  | { t: 'joined'; code: string; token: string }
  | { t: 'room'; room: RoomView; you: Seat }
  /** Full state: at the start, after reconnecting, or on request. */
  | { t: 'game'; id: number; seq: number; state: GameState; outfits: Outfit[]; table: Table | null; left: number | null }
  /** One roll or move. `check` is the checksum of the state after it; `left` is the time the next player has. */
  | { t: 'step'; seq: number; act: Act; check: string; left: number | null }
  | { t: 'emote'; seat: Seat; emote: Emote }
  /** What the last game earned you. */
  | { t: 'paid'; paid: Paid }
  | { t: 'error'; code: ErrorCode }
  | { t: 'replaced' };

const isSeat = (v: unknown): v is Seat => v === 0 || v === 1 || v === 2 || v === 3;
const isInt = (v: unknown, lo: number, hi: number): v is number => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;
const isLevel = (v: unknown): v is Difficulty => v === 'easy' || v === 'normal' || v === 'hard';

export function cleanName(v: unknown): string {
  const s = typeof v === 'string' ? v.normalize('NFC').replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').replace(/\s+/g, ' ').trim() : '';
  return [...s].slice(0, NAME_LENGTH).join('').trim() || 'Guest';
}

/** 128 random bits in hex, made by the browser. */
export const isWalletKey = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{32}$/.test(v);

/** A well-formed message with only known fields, or null. */
export function parseClient(raw: unknown): ClientMsg | null {
  if (typeof raw !== 'string' || raw.length > MAX_MESSAGE) return null;
  let m: Record<string, unknown>;
  try { m = JSON.parse(raw) as Record<string, unknown>; } catch { return null; }
  if (typeof m !== 'object' || m === null) return null;
  switch (m.t) {
    case 'join':
    case 'me': {
      if (!isSeat(m.seat)) return null;
      const who = { name: cleanName(m.name), seat: m.seat, outfit: dress(m.outfit, 'everything'), table: tableFor(m.table, 'everything') };
      if (m.t === 'me') return { t: 'me', ...who };
      return {
        t: 'join', ...who,
        ...(typeof m.token === 'string' ? { token: m.token } : {}),
        ...(isWalletKey(m.wallet) ? { wallet: m.wallet } : {}),
      };
    }
    case 'table': return isInt(m.bots, 0, 3) && isLevel(m.level) ? { t: 'table', bots: m.bots, level: m.level } : null;
    case 'list': return typeof m.on === 'boolean' ? { t: 'list', on: m.on } : null;
    case 'roll': return isInt(m.seq, 0, 1e9) ? { t: 'roll', seq: m.seq } : null;
    case 'move': return isInt(m.seq, 0, 1e9) && isInt(m.plane, 0, 3) ? { t: 'move', seq: m.seq, plane: m.plane } : null;
    case 'emote': return EMOTES.includes(m.emote as Emote) ? { t: 'emote', emote: m.emote as Emote } : null;
    case 'start': case 'sync': case 'leave': case 'back': return { t: m.t };
    default: return null;
  }
}

/** The code in whatever someone typed or pasted, or null. */
export function parseCode(text: string): string | null {
  const s = text.toUpperCase().replace(/[\s-]/g, '');
  return s.length === CODE_LENGTH && [...s].every((c) => CODE_ALPHABET.includes(c)) ? s : null;
}

/** Checksum of everything that matters in a game (FNV-1a). Both sides compute it after every step. */
export function checksum(s: GameState): string {
  const text = JSON.stringify([s.seats, s.planes, s.turn, s.phase, s.die, s.sixes, s.finished, s.placements]);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(16).padStart(8, '0');
}
