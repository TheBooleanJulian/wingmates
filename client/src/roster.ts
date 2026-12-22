import palette from '../../art/palette.json';
import type { Seat } from '../../engine/index.ts';
import { CATALOGUE, type DieSkin, type ItemId, type Kind, type Scarf, type Wings } from '../../shared/shop.ts';

/** Characters by slot. Swap a design by changing the name here and its meshes in toys.glb. */
export const ROSTER = [
  { slot: 'char_a', name: 'Butter' },
  { slot: 'char_b', name: 'Kaya' },
  { slot: 'char_c', name: 'Taro' },
  { slot: 'char_d', name: 'Lychee' },
] as const;

export const COLOURS = palette.seats;
export const PAPER = palette.paper;
export const nameOf = (seat: Seat) => ROSTER[seat].name;

/** How things in the shop look. Names and prices are in shared/shop.ts. */
export const WINGS: Record<Wings, string> = {
  cream: '#f3ead9', sky: '#a9cbdc', cocoa: '#7a5440', blossom: '#e9a9b8', night: '#3d4465', honey: '#e2a83a',
};
/** Two colours alternate along the scarf. */
export const SCARVES: Record<Exclude<Scarf, 'none'>, [string, string]> = {
  cherry: ['#b4474b', '#b4474b'], mint: ['#8fc4a8', '#8fc4a8'], candy: ['#f8efe0', '#c9515a'],
};
export const DICE: Record<DieSkin, { body: string; pips: string; metal: number }> = {
  ivory: { body: '#fbf4e6', pips: '#8f423f', metal: 0 }, cherry: { body: '#b4474b', pips: '#fbf4e6', metal: 0 },
  midnight: { body: '#2f3557', pips: '#f1d9a0', metal: 0 }, gold: { body: '#e0ad3c', pips: '#4e3412', metal: 0.55 },
};

export const nameOfItem = (id: ItemId): string => {
  const [kind, value] = id.split(':') as [Kind, string];
  return (CATALOGUE[kind] as Record<string, readonly [string, number]>)[value]![0];
};
export const swatchOf = (id: ItemId): string | undefined => {
  const [kind, value] = id.split(':') as [Kind, string];
  if (kind === 'wings') return WINGS[value as Wings];
  if (kind === 'die') return DICE[value as DieSkin].body;
  if (kind === 'scarf' && value !== 'none') return SCARVES[value as Exclude<Scarf, 'none'>][1];
  return undefined;
};
