import type { Difficulty, Seat } from '../../engine/index.ts';
import { HATS, WINGS, type Outfit } from './roster.ts';
import { NAME_LENGTH } from '../../shared/protocol.ts';

export interface Save { seat: Seat; opponents: 1 | 2 | 3; level: Difficulty; outfits: Outfit[]; name: string; mode: 'solo' | 'online' }

const KEY = 'wingmates.v1';
const fresh = (): Save => ({ seat: 0, opponents: 3, level: 'normal', outfits: [0, 1, 2, 3].map(() => ({ hat: 'none', wings: 'cream' })), name: '', mode: 'solo' });

export function load(): Save {
  const save = fresh();
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Save>;
    if ([0, 1, 2, 3].includes(raw.seat as number)) save.seat = raw.seat!;
    if ([1, 2, 3].includes(raw.opponents as number)) save.opponents = raw.opponents!;
    if (['easy', 'normal', 'hard'].includes(raw.level as string)) save.level = raw.level!;
    if (typeof raw.name === 'string') save.name = raw.name.slice(0, NAME_LENGTH);
    if (raw.mode === 'online') save.mode = 'online';
    raw.outfits?.slice(0, 4).forEach((o, i) => {
      if (Object.hasOwn(HATS, o.hat)) save.outfits[i]!.hat = o.hat;
      if (Object.hasOwn(WINGS, o.wings)) save.outfits[i]!.wings = o.wings;
    });
  } catch { /* unreadable or blocked storage: start fresh */ }
  return save;
}

export function store(save: Save): void {
  try { localStorage.setItem(KEY, JSON.stringify(save)); } catch { /* private mode: choices just won't persist */ }
}
