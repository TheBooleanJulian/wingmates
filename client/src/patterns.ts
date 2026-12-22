// Printed patterns, drawn on canvases: tablecloths, dice faces and wings. The same picture every time.
import * as THREE from 'three';

type Draw = (g: CanvasRenderingContext2D, n: number, rnd: () => number) => void;

const disc = (g: CanvasRenderingContext2D, x: number, y: number, r: number, fill?: string) => {
  if (fill) g.fillStyle = fill;
  g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
};
const star = (g: CanvasRenderingContext2D, x: number, y: number, r: number, turn: number) => {
  g.beginPath();
  for (let k = 0; k < 10; k++) g.lineTo(x + Math.cos(turn + (k * Math.PI) / 5) * (k % 2 ? r * 0.48 : r), y + Math.sin(turn + (k * Math.PI) / 5) * (k % 2 ? r * 0.48 : r));
  g.fill();
};
const fill = (g: CanvasRenderingContext2D, n: number, colour: string) => { g.fillStyle = colour; g.fillRect(0, 0, n, n); };
/** Bands across the picture; `slant` 1 makes them diagonal and still seamless. */
const bands = (g: CanvasRenderingContext2D, n: number, colours: string[], slant: number) => {
  const w = n / colours.length;
  for (let i = -colours.length; i < colours.length * 2; i++) {
    g.fillStyle = colours[((i % colours.length) + colours.length) % colours.length]!;
    g.beginPath(); g.moveTo(i * w, 0); g.lineTo((i + 1) * w + 1, 0); g.lineTo((i + 1) * w + 1 + slant * n, n); g.lineTo(i * w + slant * n, n); g.fill();
  }
};
/** `across` spots each way, shaken a little but never touching or crossing the edge. */
const scatter = (n: number, across: number, rnd: () => number, put: (x: number, y: number, i: number) => void) => {
  for (let i = 0; i < across * across; i++) put(((i % across) + 0.3 + rnd() * 0.4) * (n / across), (Math.floor(i / across) + 0.3 + rnd() * 0.4) * (n / across), i);
};
/** Faint threads both ways. */
const weave = (g: CanvasRenderingContext2D, n: number, rnd: () => number) => {
  for (let i = 0; i < n; i += 2) {
    g.fillStyle = `rgb(255 255 255 / ${rnd() * 0.07})`; g.fillRect(i, 0, 1, n);
    g.fillStyle = `rgb(0 0 0 / ${rnd() * 0.07})`; g.fillRect(0, i, n, 1);
  }
};
const RAINBOW = ['#e79a94', '#f0bd86', '#f1dd92', '#a9cf9f', '#97bfdc', '#b9a5d8'];

const DRAW = {
  // ---- tablecloths, seamless ----
  picnic: (g, n, rnd) => {
    fill(g, n, '#f4ebdb'); g.fillStyle = 'rgb(178 74 70 / .52)'; g.fillRect(0, 0, n / 2, n); g.fillRect(0, 0, n, n / 2); weave(g, n, rnd);
  },
  polka: (g, n, rnd) => {
    fill(g, n, '#a8cdb8'); g.fillStyle = '#f8f1e2';
    for (const [x, y] of [[0.25, 0.25], [0.75, 0.75]] as const) disc(g, x * n, y * n, n * 0.115);
    weave(g, n, rnd);
  },
  stars: (g, n, rnd) => {
    fill(g, n, '#2c3354');
    scatter(n, 5, rnd, (x, y, i) => { g.fillStyle = i % 4 ? '#e9d9ae' : '#d8a545'; star(g, x, y, 9 + rnd() * 15, rnd() * 6); });
    weave(g, n, rnd);
  },
  sakura: (g, n, rnd) => {
    fill(g, n, '#efccd3');
    scatter(n, 5, rnd, (x, y, i) => {
      const r = 24 + rnd() * 16, turn = rnd() * 6;
      if (i % 5 === 3) { // a loose petal
        g.save(); g.translate(x, y); g.rotate(turn); g.fillStyle = '#e4a3b1'; g.beginPath(); g.ellipse(0, 0, 9, 15, 0, 0, 7); g.fill(); g.restore();
        return;
      }
      for (let k = 0; k < 5; k++) {
        const a = turn + (k / 5) * Math.PI * 2;
        g.save(); g.translate(x + Math.cos(a) * r * 0.62, y + Math.sin(a) * r * 0.62); g.rotate(a); g.fillStyle = i % 2 ? '#fff6f4' : '#dd8fa2'; g.beginPath(); g.ellipse(0, 0, r * 0.56, r * 0.42, 0, 0, 7); g.fill(); g.restore();
      }
      disc(g, x, y, r * 0.2, '#d9a648');
    });
    weave(g, n, rnd);
  },
  sky: (g, n, rnd) => {
    fill(g, n, '#93c1de');
    scatter(n, 3, rnd, (x, y, i) => {
      const s = 0.75 + rnd() * 0.45, puff = (dx: number, dy: number, r: number) => disc(g, x + dx * s, y + dy * s, r * s);
      g.fillStyle = i % 3 ? '#f6fafb' : '#dcebf3';
      puff(-58, 8, 30); puff(-22, -14, 42); puff(26, -6, 36); puff(62, 10, 26); g.fillRect(x - 58 * s, y + 6 * s, 120 * s, 31 * s);
    });
    weave(g, n, rnd);
  },
  tatami: (g, n, rnd) => {
    for (const [x, y, w, h] of [[0, 0, n, n / 2], [0, n / 2, n, n / 2]] as const) {
      g.fillStyle = y ? '#c9c290' : '#c2bd8b'; g.fillRect(x, y, w, h);
      for (let i = 0; i < h; i += 4) { g.fillStyle = `rgb(90 88 40 / ${0.1 + rnd() * 0.14})`; g.fillRect(x, y + i, w, 1.5); }
      for (let i = 0; i < w; i += 32) { g.fillStyle = 'rgb(90 88 40 / .1)'; g.fillRect(i, y, 2, h); }
      g.fillStyle = '#55694f'; g.fillRect(x, y, w, 15); g.fillRect(x, y + h - 15, w, 15);
    }
  },
  marble: (g, n, rnd) => {
    fill(g, n, '#e9e5de');
    g.lineCap = 'round';
    for (let v = 0; v < 15; v++) {
      let x = rnd() * n, y = rnd() * n, a = 0.6 + rnd() * 0.6;
      const thick = v < 4 ? 9 : 2.5, points: [number, number][] = [[x, y]];
      for (let k = 0; k < 34; k++) { a += (rnd() - 0.5) * 0.7; a += (0.85 - a) * 0.1; points.push([x += Math.cos(a) * 26, y += Math.sin(a) * 26]); }
      for (const [layer, alpha] of [[3.5, 0.05], [2, 0.07], [1, 0.2]] as const) for (const dx of [-n, 0]) for (const dy of [-n, 0]) { // wrap round the edges
        g.strokeStyle = `rgb(112 108 112 / ${alpha})`; g.lineWidth = thick * layer; g.beginPath();
        for (const [px, py] of points) g.lineTo(px + dx, py + dy);
        g.stroke();
      }
    }
  },
  // ---- dice, one face ----
  cookie: (g, n, rnd) => {
    fill(g, n, '#d3a066');
    for (let i = 0; i < 900; i++) disc(g, rnd() * n, rnd() * n, 1 + rnd() * 3, rnd() < 0.5 ? 'rgb(150 98 48 / .35)' : 'rgb(245 212 160 / .4)');
  },
  watermelon: (g, n) => {
    fill(g, n, '#3f7d4a');
    for (const [inset, colour] of [[0.07, '#a9cf8f'], [0.115, '#f2e9d2'], [0.15, '#df5a60']] as const) {
      g.fillStyle = colour; g.beginPath(); g.roundRect(inset * n, inset * n, n * (1 - 2 * inset), n * (1 - 2 * inset), n * 0.14); g.fill();
    }
  },
  rainbow: (g, n) => bands(g, n, RAINBOW, 0),
  galaxy: (g, n, rnd) => {
    fill(g, n, '#2a2450');
    for (const [x, y, r, c] of [[0.3, 0.3, 0.5, '126 74 160'], [0.75, 0.6, 0.45, '58 110 170'], [0.4, 0.85, 0.35, '196 92 150']] as const) {
      const glow = g.createRadialGradient(x * n, y * n, 0, x * n, y * n, r * n);
      glow.addColorStop(0, `rgb(${c} / .85)`); glow.addColorStop(1, `rgb(${c} / 0)`); g.fillStyle = glow; g.fillRect(0, 0, n, n);
    }
    for (let i = 0; i < 90; i++) disc(g, rnd() * n, rnd() * n, 0.6 + rnd() * 1.6, `rgb(255 250 235 / ${0.4 + rnd() * 0.6})`);
  },
  // ---- wings, seen from above: the nose points down ----
  candy: (g, n) => bands(g, n, Array.from({ length: 16 }, (_, i) => (i % 2 ? '#cf5a63' : '#f8efe0')), 0.5),
  bee: (g, n) => bands(g, n, Array.from({ length: 12 }, (_, i) => (i % 2 ? '#4a3a2c' : '#ecb73f')), 0),
  ladybird: (g, n) => {
    fill(g, n, '#cf4a45'); g.fillStyle = '#38292a';
    for (const [x, y] of [[0.1, 0.6], [0.2, 0.52], [0.3, 0.62], [0.4, 0.53], [0.6, 0.53], [0.7, 0.62], [0.8, 0.52], [0.9, 0.6], [0.43, 0.14], [0.57, 0.14]] as const) disc(g, x * n, y * n, n * 0.032);
  },
  patchwork: (g, n) => {
    const c = ['#e3b8a8', '#a9c6b0', '#efdcae', '#b3bfdd', '#d79aa4', '#f3ead9'], s = n / 12;
    for (let y = 0; y < 12; y++) for (let x = 0; x < 12; x++) {
      g.fillStyle = c[(x * 5 + y * 7 + (x * y) % 3) % c.length]!; g.fillRect(x * s, y * s, s, s);
      g.strokeStyle = 'rgb(110 84 60 / .75)'; g.lineWidth = n / 256; g.setLineDash([n / 90, n / 110]); g.strokeRect(x * s + 3, y * s + 3, s - 6, s - 6);
    }
  },
  rainbowWing: (g, n) => bands(g, n, [...RAINBOW, ...[...RAINBOW].reverse()], 0),
  starry: (g, n, rnd) => {
    fill(g, n, '#343c69');
    scatter(n, 11, rnd, (x, y, i) => { g.fillStyle = i % 3 ? '#f1e4bd' : '#e0ad3c'; star(g, x, y, n * (0.012 + rnd() * 0.014), rnd() * 6); });
  },
} as const satisfies Record<string, Draw>;

export type Pattern = keyof typeof DRAW;
const SMALL: Pattern[] = ['picnic', 'polka', 'cookie', 'watermelon', 'rainbow', 'galaxy'];
const made = new Map<Pattern, THREE.CanvasTexture>();

export function texture(kind: Pattern, anisotropy = 4): THREE.CanvasTexture {
  let t = made.get(kind);
  if (!t) {
    const n = SMALL.includes(kind) ? 256 : 1024, canvas = Object.assign(document.createElement('canvas'), { width: n, height: n });
    let seed = 7;
    DRAW[kind](canvas.getContext('2d')!, n, () => (seed = (seed * 16807) % 2147483647) / 2147483647);
    t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = anisotropy;
    made.set(kind, t);
  }
  return t;
}
