import type { Difficulty, Seat } from '../../engine/index.ts';
import { VOLUMES, type Volume } from './sound.ts';
import { NAME_LENGTH } from '../../shared/protocol.ts';
import { BARE_TABLE, PLAIN, dress, tableFor, type Outfit, type Table } from '../../shared/shop.ts';
import { isLang, preferred, type Lang } from './lang/index.ts';

export interface Save {
  seat: Seat; opponents: 1 | 2 | 3; level: Difficulty; outfits: Outfit[]; table: Table; name: string; mode: 'solo' | 'online'; lang: Lang;
  /** From before v1.4.0. Only read, to fill in the sound settings the first time. */
  sound: Volume;
  /** 2 since the light table became the default; nobody chose the dark one before that. */
  v: 2;
}

const KEY = 'wingmates.v1';
const fresh = (): Save => ({
  seat: 0, opponents: 3, level: 'normal', outfits: [0, 1, 2, 3].map(() => ({ ...PLAIN })), table: BARE_TABLE, name: '', mode: 'solo',
  sound: 'off', // the GDD wants the web version silent until asked
  lang: preferred(navigator.languages), v: 2,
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
    if (raw.v === 2 || raw.table !== 'oak') save.table = tableFor(raw.table, 'everything');
    if (isLang(raw.lang)) save.lang = raw.lang;
    save.sound = VOLUMES.includes(raw.sound as Volume) ? raw.sound! : (raw.sound as unknown) === true ? 'all' : 'off'; // it was on or off before there was music
    raw.outfits?.slice(0, 4).forEach((o, i) => { save.outfits[i] = dress(o, 'everything'); }); // checked against the wallet once it loads
  } catch { /* unreadable or blocked storage: start fresh */ }
  return save;
}

export function store(save: Save): void {
  try { localStorage.setItem(KEY, JSON.stringify(save)); } catch { /* private mode: choices just won't persist */ }
}
