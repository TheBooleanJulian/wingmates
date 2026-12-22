import palette from '../../art/palette.json';
import type { Seat } from '../../engine/index.ts';
import type { DieSkin, ItemId, Kind, Scarf, Table, Wings } from '../../shared/shop.ts';
import { w } from './lang/index.ts';
import type { Pattern } from './patterns.ts';

/** Characters by seat: their meshes in toys.glb. Their names are in lang/. */
export const SLOTS = ['char_a', 'char_b', 'char_c', 'char_d'] as const;

export const COLOURS = palette.seats;
export const PAPER = palette.paper;
export const nameOf = (seat: Seat) => w().toys[seat];

/** How things in the shop look. Prices are in shared/shop.ts, names in lang/. `chip` is the dot beside the name. */
export const WINGS: Record<Wings, { colour: string; pattern?: Pattern; chip?: string }> = {
  cream: { colour: '#f3ead9' }, sky: { colour: '#a9cbdc' }, cocoa: { colour: '#7a5440' }, blossom: { colour: '#e9a9b8' }, night: { colour: '#3d4465' }, honey: { colour: '#e2a83a' },
  candy: { colour: '#f8efe0', pattern: 'candy', chip: 'repeating-linear-gradient(45deg, #f8efe0 0 3px, #cf5a63 3px 6px)' },
  bee: { colour: '#ecb73f', pattern: 'bee', chip: 'repeating-linear-gradient(90deg, #ecb73f 0 3px, #4a3a2c 3px 6px)' },
  ladybird: { colour: '#cf4a45', pattern: 'ladybird', chip: 'radial-gradient(circle at 35% 35%, #38292a 2px, #0000 2.5px), radial-gradient(circle at 68% 65%, #38292a 2px, #0000 2.5px), #cf4a45' },
  patchwork: { colour: '#efdcae', pattern: 'patchwork', chip: 'conic-gradient(#e3b8a8 25%, #a9c6b0 0 50%, #efdcae 0 75%, #b3bfdd 0)' },
  rainbow: { colour: '#f1dd92', pattern: 'rainbowWing', chip: 'linear-gradient(90deg, #e79a94, #f1dd92, #a9cf9f, #97bfdc, #b9a5d8)' },
  starry: { colour: '#343c69', pattern: 'starry', chip: 'radial-gradient(circle at 35% 40%, #f1e4bd 1.5px, #0000 2px), radial-gradient(circle at 65% 62%, #e0ad3c 1.5px, #0000 2px), #343c69' },
};
/** Two colours alternate along the scarf. */
export const SCARVES: Record<Exclude<Scarf, 'none'>, [string, string]> = {
  cherry: ['#b4474b', '#b4474b'], mint: ['#8fc4a8', '#8fc4a8'], candy: ['#f8efe0', '#c9515a'],
};
export interface DieLook { body: string; pips: string; pattern?: Pattern; pip?: 'heart' | 'star' | 'paw'; metal?: number; opacity?: number; chip?: string }
export const DICE: Record<DieSkin, DieLook> = {
  ivory: { body: '#fbf4e6', pips: '#8f423f' }, cherry: { body: '#b4474b', pips: '#fbf4e6' },
  midnight: { body: '#2f3557', pips: '#f1d9a0' }, gold: { body: '#e0ad3c', pips: '#4e3412', metal: 0.55 },
  heart: { body: '#e48a9f', pips: '#fff8f0', pip: 'heart' }, cookie: { body: '#d3a066', pips: '#43281a', pattern: 'cookie' },
  watermelon: { body: '#df5a60', pips: '#2b1d16', pattern: 'watermelon', chip: 'radial-gradient(#df5a60 45%, #f2e9d2 50% 58%, #3f7d4a 62%)' },
  jelly: { body: '#8a55c4', pips: '#fffaf5', opacity: 0.8 }, paw: { body: '#f0dcbf', pips: '#80503c', pip: 'paw' },
  rainbow: { body: '#f1dd92', pips: '#45372a', pattern: 'rainbow', chip: 'linear-gradient(90deg, #e79a94, #f1dd92, #a9cf9f, #97bfdc, #b9a5d8)' },
  galaxy: { body: '#3a2f6b', pips: '#ffe9a8', pattern: 'galaxy', pip: 'star', chip: 'radial-gradient(circle at 35% 35%, #9a5cbc, #2a2450 75%)' },
};
/** Either wood, tinted between two colours (or left as it is), or a pattern repeating every `size` cells. `haze` is the far end of the table. */
export const TABLES: Record<Table, { haze: string; chip: string; wood?: [dark: string, light: string]; cloth?: { pattern: Pattern; size: number; rough?: number } }> = {
  birch: { haze: '#c9a67c', chip: '#dcbb8e', wood: ['#b88c5a', '#e8cba0'] },
  oak: { haze: '#6b4a33', chip: '#8a5a35' },
  white: { haze: '#b9b1a4', chip: '#e2dccf', wood: ['#a59c8d', '#ebe5d9'] },
  polka: { haze: '#93b5a2', chip: 'radial-gradient(#f8f1e2 35%, #a8cdb8 40%)', cloth: { pattern: 'polka', size: 2.6 } },
  picnic: { haze: '#8a5a4a', chip: 'conic-gradient(#b24a46 25%, #d99a92 0 50%, #f4ebdb 0 75%, #d99a92 0)', cloth: { pattern: 'picnic', size: 2.6 } },
  tatami: { haze: '#a39d6c', chip: 'linear-gradient(#55694f 20%, #c9c290 0 80%, #55694f 0)', cloth: { pattern: 'tatami', size: 9 } },
  marble: { haze: '#c4bfb8', chip: '#e9e5de', cloth: { pattern: 'marble', size: 16, rough: 0.35 } },
  stars: { haze: '#2a2c42', chip: '#2c3354', cloth: { pattern: 'stars', size: 9 } },
  sakura: { haze: '#d9b3bb', chip: 'radial-gradient(#d9a648 15%, #fff6f4 20% 50%, #efccd3 55%)', cloth: { pattern: 'sakura', size: 10 } },
  sky: { haze: '#9dc3da', chip: 'linear-gradient(#93c1de 50%, #f6fafb 0)', cloth: { pattern: 'sky', size: 11 } },
};

export const swatchOf = (id: ItemId): string | undefined => {
  const [kind, value] = id.split(':') as [Kind, string];
  if (kind === 'wings') return WINGS[value as Wings].chip ?? WINGS[value as Wings].colour;
  if (kind === 'die') return DICE[value as DieSkin].chip ?? DICE[value as DieSkin].body;
  if (kind === 'table') return TABLES[value as Table].chip;
  if (kind === 'scarf' && value !== 'none') return value === 'candy' ? WINGS.candy.chip : SCARVES[value as Exclude<Scarf, 'none'>][1];
  return undefined;
};
