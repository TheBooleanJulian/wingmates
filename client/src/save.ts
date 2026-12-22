import type { Difficulty, Seat } from '../../engine/index.ts';
import { NAME_LENGTH } from '../../shared/protocol.ts';
import { CATALOGUE, PLAIN, dress, type Outfit, type Table } from '../../shared/shop.ts';

export interface Save {
  seat: Seat; opponents: 1 | 2 | 3; level: Difficulty; outfits: Outfit[]; table: Table; name: string; mode: 'solo' | 'online'; sound: boolean;
}

const KEY = 'wingmates.v1';
const fresh = (): Save => ({
  seat: 0, opponents: 3, level: 'normal', outfits: [0, 1, 2, 3].map(() => ({ ...PLAIN })), table: 'oak', name: '', mode: 'solo',
  sound: false, // the GDD wants the web version silent until asked
});

export function load(): Save {
  const save = fresh();
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Save>;
    if ([0, 1, 2, 3].includes(raw.seat as number)) save.seat = raw.seat!;
    if ([1, 2, 3].includes(raw.opponents as number)) save.opponents = raw.opponents!;
    if (['easy', 'normal', 'hard'].includes(raw.level as string)) save.level = raw.level!;
    if (typeof raw.name === 'string') save.name = raw.name.slice(0, NAME_LENGTH);
    if (raw.mode === 'online') save.mode = 'online';
    if (Object.hasOwn(CATALOGUE.table, raw.table as string)) save.table = raw.table!;
    save.sound = raw.sound === true;
    raw.outfits?.slice(0, 4).forEach((o, i) => { save.outfits[i] = dress(o, 'everything'); }); // checked against the wallet once it loads
  } catch { /* unreadable or blocked storage: start fresh */ }
  return save;
}

export function store(save: Save): void {
  try { localStorage.setItem(KEY, JSON.stringify(save)); } catch { /* private mode: choices just won't persist */ }
}
