// Seeded dice (mulberry32). The state is one uint32, so a room can store it next to the game.
// It is deliberately NOT part of GameState: whoever holds it can predict every roll.

export type RngState = number;

export function seedRng(seed: number): RngState {
  return seed >>> 0;
}

/** Next float in [0, 1) and the new RNG state. */
export function nextFloat(rng: RngState): [number, RngState] {
  const next = (rng + 0x6d2b79f5) >>> 0;
  let t = next;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return [((t ^ (t >>> 14)) >>> 0) / 4294967296, next];
}

export function nextDie(rng: RngState): [number, RngState] {
  const [f, next] = nextFloat(rng);
  return [1 + Math.floor(f * 6), next];
}
