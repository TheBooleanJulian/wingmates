// The emotes, drawn as felt faces. There's no chat; these six are all players can say.
import type { Emote } from '../../shared/protocol.ts';

const eyes = '<circle cx="-6.5" cy="-3" r="2.2"/><circle cx="6.5" cy="-3" r="2.2"/>';
const line = (d: string, more = '') => `<path d="${d}" fill="none" stroke="#45372a" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"${more}/>`;
const cheeks = '<g fill="#e08a80" opacity=".7"><circle cx="-11" cy="3" r="2.6"/><circle cx="11" cy="3" r="2.6"/></g>';
const mouth = '<path d="M-7 3H7C7 9 4 12 0 12S-7 9-7 3Z"/><path d="M-4 9.6C-2 7.8 2 7.8 4 9.6 3 11.2 1.6 12 0 12S-3 11.2-4 9.6Z" fill="#cf5a63"/>';
const tears = '<g fill="#7fb4d6"><path d="M-9 1C-11.500 5-12 7-9.500 8S-6.500 5.500-9 1Z"/><path d="M9 1C11.500 5 12 7 9.500 8S6.500 5.500 9 1Z"/></g>';

const FACES: Record<Emote, [felt: string, face: string]> = {
  happy: ['#f0cf7a', eyes + cheeks + line('M-6 4C-3 8.500 3 8.500 6 4')],
  laugh: ['#f0cf7a', line('M-10-1.500 -6.500-4.500 -3-1.500M3-1.500 6.500-4.500 10-1.500') + cheeks + mouth],
  love: ['#eeb0b8', '<g fill="#c4474f"><path id="h" d="M-6.500 1.500C-11-2-11-6.500-8.500-6.500-7.300-6.500-6.500-5.500-6.500-4.800-6.500-5.500-5.700-6.500-4.500-6.500-2-6.500-2-2-6.500 1.500Z"/><path d="M6.500 1.500C2-2 2-6.500 4.500-6.500 5.700-6.500 6.500-5.500 6.500-4.800 6.500-5.500 7.300-6.500 8.500-6.500 11-6.500 11-2 6.500 1.500Z"/></g>'.replace(' id="h"', '') + line('M-5.500 5C-3 9 3 9 5.500 5')],
  wow: ['#b9cfe6', '<circle cx="-6.500" cy="-3.500" r="3"/><circle cx="6.500" cy="-3.500" r="3"/><ellipse cy="6.500" rx="3.600" ry="4.600"/>' + line('M-10-10.500C-8.500-12-6-12-4.500-11M10-10.500C8.500-12 6-12 4.500-11')],
  cry: ['#b9cfe6', eyes + tears + line('M-5 8.500C-3 5 3 5 5 8.500')],
  angry: ['#e59a83', eyes + line('M-11-9-4-6M11-9 4-6') + line('M-5 8C-3 5 3 5 5 8')],
};

export const face = (e: Emote): string => {
  const [felt, inside] = FACES[e];
  return `<svg viewBox="-19 -19 38 38" aria-hidden="true"><circle r="18" fill="${felt}"/><circle r="15.500" fill="none" stroke="#45372a" stroke-opacity=".45" stroke-width="1.100" stroke-dasharray="3 2.400"/><g fill="#45372a">${inside}</g></svg>`;
};
