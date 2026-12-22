// Draws the board from the engine's own layout: art/board.svg, plus art/layout.json for Blender.
// Rasterise with tools/board-png.ps1.
import { readFileSync, writeFileSync } from 'node:fs';
import {
  FLIGHT_FROM, FLIGHT_TO, SEATS, TRACK, cellColour, cellPoint, stepPoint, type Point,
} from '../engine/index.ts';

const root = new URL('../art/', import.meta.url);
const pal = JSON.parse(readFileSync(new URL('palette.json', root), 'utf8')) as {
  seats: { slot: string; main: string; tint: string; deep: string }[]; paper: string; ink: string;
};
const HALF = 8.2; // board half-width in cells
const f = (n: number) => +n.toFixed(3);
const at = (p: Point) => `translate(${f(p.x)} ${f(-p.y)})`; // SVG's y points down
const angle = (from: Point, to: Point) => (Math.atan2(-(to.y - from.y), to.x - from.x) * 180) / Math.PI;
const PLANE = 'M.34 0C.34 .05 .27 .07 .2 .07L.07 .07L-.07 .3L-.15 .3L-.08 .07L-.2 .07L-.27 .15L-.33 .15L-.29 0L-.33 -.15L-.27 -.15L-.2 -.07L-.08 -.07L-.15 -.3L-.07 -.3L.07 -.07L.2 -.07C.27 -.07 .34 -.05 .34 0Z';
const CLOUD = 'M-.62 .2a.24 .24 0 0 1 .06-.47a.36 .36 0 0 1 .66-.1a.27 .27 0 0 1 .4 .2a.2 .2 0 0 1 .06 .37Z';
const out: string[] = [];

const tile = (p: Point, seat: number, size = 0.92) => {
  const c = pal.seats[seat]!;
  out.push(`<g transform="${at(p)}"><rect x="${-size / 2}" y="${-size / 2}" width="${size}" height="${size}" rx=".2" fill="${c.main}"/>`
    + `<rect x="${-size / 2 + 0.05}" y="${-size / 2 + 0.05}" width="${size - 0.1}" height="${size - 0.1}" rx=".16" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width=".025"/>`
    + `<circle r=".31" fill="${pal.paper}"/></g>`);
};

for (const s of SEATS) {
  const c = pal.seats[s]!;
  // Hangar
  const bays = [0, 1, 2, 3].map((i) => stepPoint(s, -1, i));
  const mid = { x: bays.reduce((t, b) => t + b.x, 0) / 4, y: bays.reduce((t, b) => t + b.y, 0) / 4 };
  out.push(`<g transform="${at(mid)}"><rect x="-1.5" y="-1.5" width="3" height="3" rx=".5" fill="${c.main}"/>`
    + `<rect x="-1.39" y="-1.39" width="2.78" height="2.78" rx=".4" fill="none" stroke="${pal.paper}" stroke-width=".045" stroke-dasharray=".16 .11" stroke-linecap="round" opacity=".8"/></g>`);
  for (const b of bays) {
    out.push(`<g transform="${at(b)}"><circle r=".56" fill="${c.tint}"/><circle r=".49" fill="none" stroke="${c.main}" stroke-width=".035"/>`
      + `<path d="${PLANE}" transform="rotate(-45)" fill="${c.main}" opacity=".55"/></g>`);
  }
  // Clouds between the home columns
  const next = SEATS[(s + 1) % 4]!;
  const a = stepPoint(s, 54), b = stepPoint(next, 54);
  out.push(`<path d="${CLOUD}" transform="${at({ x: (a.x + b.x) * 0.68, y: (a.y + b.y) * 0.68 })} scale(1.05)" fill="#fff" opacity=".85"/>`);
}

for (let i = 0; i < TRACK; i++) tile(cellPoint(i), cellColour(i));

for (const s of SEATS) {
  const c = pal.seats[s]!;
  // Launch pad, with an arrow to the first cell
  const pad = stepPoint(s, 0), one = stepPoint(s, 1);
  // Shortcut: drawn under the home column cell it crosses, over the open board
  const p = stepPoint(s, FLIGHT_FROM), q = stepPoint(s, FLIGHT_TO), deg = f(angle(p, q));
  out.push(`<g transform="${at(p)} rotate(${deg})"><path d="M.6 0H4.95" stroke="${c.main}" stroke-width=".1" stroke-dasharray=".2 .17" stroke-linecap="round"/>`
    + `<path d="${PLANE}" transform="translate(1.45 0) scale(1.25)" fill="${c.main}" stroke="${pal.paper}" stroke-width=".07" paint-order="stroke"/>`
    + `<path d="M5.12 -.17L5.42 0L5.12 .17Z" fill="${c.main}" stroke="${c.main}" stroke-width=".08" stroke-linejoin="round"/></g>`);
  out.push(`<g transform="${at(pad)} rotate(${f(angle(pad, one))})"><circle r=".4" fill="${c.deep}"/>`
    + `<path d="M-.17 0H.17M.04 -.14L.18 0L.04 .14" fill="none" stroke="${pal.paper}" stroke-width=".075" stroke-linecap="round" stroke-linejoin="round"/></g>`);
  // Plane mark on the shortcut's own cell
  out.push(`<path d="${PLANE}" transform="${at(p)} rotate(${deg}) scale(.78)" fill="${c.deep}"/>`);
}
for (const s of SEATS) {
  const c = pal.seats[s]!;
  for (let step = 51; step <= 55; step++) tile(stepPoint(s, step), s, 0.92);
  // Home-entry arrow on the last track cell
  const e = stepPoint(s, 50);
  out.push(`<path d="M-.13 0H.13M.02 -.12L.14 0L.02 .12" transform="${at(e)} rotate(${f(angle(e, stepPoint(s, 51)))})" fill="none" stroke="${c.deep}" stroke-width=".07" stroke-linecap="round" stroke-linejoin="round"/>`);
  // Centre petal
  const h = stepPoint(s, 56);
  out.push(`<path d="M0 0L-1.42 1.42Q0 1.62 1.42 1.42Z" transform="rotate(${f(angle({ x: 0, y: 0 }, h) - 90)})" fill="${c.main}" stroke="${pal.paper}" stroke-width=".07" stroke-linejoin="round"/>`);
}
out.push(`<circle r=".5" fill="${pal.paper}"/><path d="M0 .27C-.42 -.02 -.24 -.3 0 -.12C.24 -.3 .42 -.02 0 .27Z" fill="${pal.seats[3]!.main}"/>`);

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-HALF} ${-HALF} ${2 * HALF} ${2 * HALF}" width="2048" height="2048">
<rect x="${-HALF}" y="${-HALF}" width="${2 * HALF}" height="${2 * HALF}" fill="${pal.paper}"/>
<rect x="${-HALF + 0.17}" y="${-HALF + 0.17}" width="${2 * HALF - 0.34}" height="${2 * HALF - 0.34}" rx=".6" fill="none" stroke="${pal.ink}" stroke-opacity=".35" stroke-width=".04"/>
${out.join('\n')}
</svg>
`;
writeFileSync(new URL('board.svg', root), svg);
writeFileSync(new URL('board.html', root), `<!doctype html><style>*{margin:0}svg{display:block}</style>${svg}`);
writeFileSync(new URL('layout.json', root), JSON.stringify({
  half: HALF,
  seats: SEATS.map((s) => ({
    ...pal.seats[s]!,
    hangar: [0, 1, 2, 3].map((i) => stepPoint(s, -1, i)),
    steps: Array.from({ length: 57 }, (_, step) => stepPoint(s, step)),
  })),
}, null, 1));
