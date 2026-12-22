import palette from '../../art/palette.json';
import type { Seat } from '../../engine/index.ts';
import type { Hat, Wings } from '../../shared/protocol.ts';

export type { Hat, Outfit, Wings } from '../../shared/protocol.ts';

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

export const HATS: Record<Hat, string> = { none: 'No hat', propeller: 'Propeller cap', santa: 'Santa hat', graduation: 'Graduation cap' };
export const WINGS: Record<Wings, { name: string; colour: string }> = {
  cream: { name: 'Cream', colour: '#f3ead9' },
  cocoa: { name: 'Cocoa', colour: '#7a5440' },
  sky: { name: 'Sky', colour: '#a9cbdc' },
  night: { name: 'Night', colour: '#3d4465' },
};
