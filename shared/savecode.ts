// The save code: the wallet key, written so a person can copy it down. Same letters as room codes, plus a check that
// catches typing mistakes before anything is asked of the server.
import { CODE_ALPHABET, isWalletKey } from './protocol.ts';

const BASE = BigInt(CODE_ALPHABET.length), CHECK = 1021n, LENGTH = 28;

/** "K7MP-X4QR-…": seven groups of four. */
export function toSaveCode(key: string): string {
  const k = BigInt(`0x${key}`);
  let n = k * CHECK + (k % CHECK), s = '';
  for (let i = 0; i < LENGTH; i++, n /= BASE) s = CODE_ALPHABET[Number(n % BASE)] + s;
  return s.match(/.{4}/g)!.join('-');
}

/** The key in whatever someone typed or pasted, or null if it isn't a save code. */
export function fromSaveCode(text: string): string | null {
  const s = text.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (s.length !== LENGTH || [...s].some((c) => !CODE_ALPHABET.includes(c))) return null;
  const n = [...s].reduce((sum, c) => sum * BASE + BigInt(CODE_ALPHABET.indexOf(c)), 0n), k = n / CHECK;
  const key = k.toString(16).padStart(32, '0');
  return n % CHECK === k % CHECK && isWalletKey(key) ? key : null;
}
