import { COLOURS } from './roster.ts';

// Felt-strip letters: one thick stroke per letter with a running stitch along its middle.
const LETTERS: [path: string, width: number][] = [
  ['M0 0L15 70L31 24L47 70L62 0', 62], ['M0 0V70', 0], ['M0 70V0L46 70V0', 46], ['M54 12A34 35 0 1 0 56 42H34', 56],
  ['M0 70V0L29 44L58 0V70', 58], ['M0 70L27 0L54 70M12 46H42', 54], ['M0 0H50M25 0V70', 50], ['M40 0H0V70H40M0 35H33', 40],
  ['M42 11C35 -4 3 -4 3 16C3 37 44 32 44 54C44 74 7 74 0 58', 44],
];

export function wordmark(): string {
  let x = 14;
  const felt: string[] = [], thread: string[] = [];
  LETTERS.forEach(([d, w], i) => {
    const y = 16 + (i % 2 ? 3 : 0);
    felt.push(`<path d="${d}" transform="translate(${x} ${y})" stroke="${COLOURS[i % 4]!.main}"/>`);
    thread.push(`<path d="${d}" transform="translate(${x} ${y})"/>`);
    x += w + 27;
  });
  return `<svg viewBox="0 0 ${x - 12} 106" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <g stroke-width="20">${felt.join('')}</g><g stroke="#fff8ea" stroke-width="2.4" stroke-dasharray="5.500 6">${thread.join('')}</g></svg>`;
}
