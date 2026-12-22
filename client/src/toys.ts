// Loads the plush models and builds toys: a character sitting in a felt plane, with real-time fur.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { retry } from './retry.ts';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { IDLE } from '../../shared/timing.ts';
import type { Seat } from '../../engine/index.ts';
import type { Hat, Outfit, Plane, Scarf, Wings } from '../../shared/shop.ts';
import { COLOURS, SCARVES, SLOTS, WINGS } from './roster.ts';
import { texture, type Pattern } from './patterns.ts';

/** Fur layers: the main cost of a frame. */
export const SHELLS = matchMedia('(pointer: coarse)').matches ? 6 : 10;
/** Toy size on the board, in cells. */
export const TOY_SCALE = 0.74;

const felt = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
/** Felt whose wing-coloured parts (attribute `wing`) carry a print, laid on from above. */
const prints = new Map<Pattern, THREE.MeshStandardMaterial>();
function printed(pattern: Pattern): THREE.MeshStandardMaterial {
  let m = prints.get(pattern);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
    m.customProgramCacheKey = () => 'printed-felt';
    m.onBeforeCompile = (s) => {
      s.uniforms.print = { value: texture(pattern) };
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float wing;\nvarying float vWing;\nvarying vec2 vPrint;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWing = wing; vPrint = position.xz * vec2(1., -1.) / 1.6 + .5;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D print;\nvarying float vWing;\nvarying vec2 vPrint;')
        .replace('#include <color_fragment>', '#include <color_fragment>\nif (vWing > .5) diffuseColor.rgb = texture2D(print, vPrint).rgb;');
    };
    prints.set(pattern, m);
  }
  return m;
}
const bead = new THREE.MeshStandardMaterial({ color: '#070505', roughness: 0.12 });

/** Shell fur: copies of the surface pushed outwards, each keeping only the dots where a strand is that long. */
function furMaterial(length: number): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, alphaToCoverage: true });
  m.onBeforeCompile = (s) => {
    s.uniforms.furLength = { value: length };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float shell;\nuniform float furLength;\nvarying float vShell;\nvarying vec3 vFur;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vShell = shell; vFur = position;
        transformed += (objectNormal - vec3(0., .35 * shell, 0.)) * furLength * shell;`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying float vShell; varying vec3 vFur;
        float furHash(vec3 p) { p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 cell = vFur * 95.;
        float tall = .45 + .55 * furHash(floor(cell));
        float d = length(fract(cell) - .5);
        float r = .78 * (1. - vShell / tall * .75) * step(vShell, tall);
        diffuseColor.a = clamp((r - d) / max(fwidth(d), .08) + .5, 0., 1.);
        if (diffuseColor.a < .08) discard;
        diffuseColor.rgb *= mix(.7, 1.08, vShell);`);
  };
  return m;
}
const plushFur = furMaterial(0.026);
const planeFur = furMaterial(0.013);

function shells(base: THREE.BufferGeometry): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  g.index = base.index;
  for (const [k, a] of Object.entries(base.attributes)) g.setAttribute(k, a);
  g.instanceCount = SHELLS;
  g.setAttribute('shell', new THREE.InstancedBufferAttribute(new Float32Array(Array.from({ length: SHELLS }, (_, i) => (i + 1) / SHELLS)), 1));
  g.boundingSphere = base.boundingSphere;
  return g;
}

function recolour(g: THREE.BufferGeometry, fn: (c: THREE.Color) => void): THREE.BufferGeometry {
  const next = g.clone();
  const from = g.getAttribute('color');
  const to = new Float32Array(from.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < from.count; i++) {
    c.setRGB(from.getX(i), from.getY(i), from.getZ(i));
    fn(c);
    c.toArray(to, i * 3);
  }
  next.setAttribute('color', new THREE.BufferAttribute(to, 3));
  next.computeBoundingSphere();
  return next;
}

/** Base surface plus fur shells. Only the base casts a shadow. */
function furry(base: THREE.BufferGeometry, coat: THREE.BufferGeometry, fur: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const skin = new THREE.Mesh(base, felt);
  skin.castShadow = skin.receiveShadow = true;
  const pile = new THREE.Mesh(coat, fur);
  pile.receiveShadow = true;
  g.add(skin, pile);
  return g;
}

function solid(g: THREE.BufferGeometry, m: THREE.Material): THREE.Mesh {
  const mesh = new THREE.Mesh(g, m);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

interface CharacterParts { fur: THREE.BufferGeometry; coat: THREE.BufferGeometry; trim: THREE.BufferGeometry; bead: THREE.BufferGeometry }
interface PlaneParts { fur: THREE.BufferGeometry; coat: THREE.BufferGeometry; trim: THREE.BufferGeometry; prop: THREE.BufferGeometry }

export class ToyBox {
  private raw = new Map<string, THREE.BufferGeometry>();
  private characters: CharacterParts[] = [];
  private planes = new Map<string, PlaneParts>();
  private hats = new Map<string, THREE.BufferGeometry>();
  private scarves = new Map<Scarf, THREE.BufferGeometry>();
  private kits = new Map<string, THREE.BufferGeometry>();

  async load(url: string): Promise<void> {
    const gltf = await retry(() => new GLTFLoader().loadAsync(url));
    gltf.scene.traverse((o) => { if (o instanceof THREE.Mesh) this.raw.set(o.name, o.geometry as THREE.BufferGeometry); });
    this.characters = SLOTS.map((slot) => {
      // The dyes were mixed pale for Blender's fibres, which deepen them; do the same here.
      const fur = recolour(this.raw.get(`${slot}_fur`)!, (c) => {
        const hsl = c.getHSL({ h: 0, s: 0, l: 0 });
        c.setRGB(c.r ** 1.55, c.g ** 1.55, c.b ** 1.55).lerp(new THREE.Color(1, 1, 1), hsl.l > 0.9 ? 0.05 : 0);
      });
      return { fur, coat: shells(fur), trim: this.raw.get(`${slot}_trim`)!, bead: this.raw.get(`${slot}_bead`)! };
    });
  }

  private plane(seat: Seat, wings: Wings): PlaneParts {
    const key = `${seat}-${wings}`;
    let p = this.planes.get(key);
    if (!p) {
      const main = new THREE.Color(COLOURS[seat]!.main), deep = new THREE.Color(COLOURS[seat]!.deep), wing = new THREE.Color(WINGS[wings].colour);
      const paint = (c: THREE.Color) => c.copy(c.r > 0.5 ? main : c.g > 0.5 ? deep : wing);
      const [fur, trim, prop] = ['fur', 'trim', 'prop'].map((k) => recolour(this.raw.get(`plane_${k}`)!, paint)) as [THREE.BufferGeometry, THREE.BufferGeometry, THREE.BufferGeometry];
      prop.translate(0, -0.21, 0); // spin about the shaft
      const from = this.raw.get('plane_trim')!.getAttribute('color');
      trim.setAttribute('wing', new THREE.BufferAttribute(Float32Array.from({ length: from.count }, (_, i) => (from.getX(i) <= 0.5 && from.getY(i) <= 0.5 ? 1 : 0)), 1));
      p = { fur, coat: shells(fur), trim, prop };
      this.planes.set(key, p);
    }
    return p;
  }

  private hat(kind: Exclude<Hat, 'none'>, seat: Seat): THREE.BufferGeometry {
    const key = `${kind}-${seat}`;
    let g = this.hats.get(key);
    if (!g) this.hats.set(key, g = buildHat(kind, COLOURS[seat]!.main));
    return g;
  }

  private scarf(kind: Exclude<Scarf, 'none'>): THREE.BufferGeometry {
    let g = this.scarves.get(kind);
    if (!g) this.scarves.set(kind, g = buildScarf(SCARVES[kind]));
    return g;
  }

  private kit(kind: Exclude<Plane, 'classic'>, seat: Seat): THREE.BufferGeometry {
    const key = `${kind}-${seat}`;
    let g = this.kits.get(key);
    if (!g) this.kits.set(key, g = buildKit(kind, COLOURS[seat]!.main, COLOURS[seat]!.deep));
    return g;
  }

  make(seat: Seat, outfit: Outfit): Toy {
    const toy = new Toy(seat);
    const ch = this.characters[seat]!, pl = this.plane(seat, outfit.wings);
    const plush = furry(ch.fur, ch.coat, plushFur);
    plush.add(solid(ch.trim, felt), solid(ch.bead, bead));
    if (outfit.hat !== 'none') plush.add(solid(this.hat(outfit.hat, seat), felt));
    if (outfit.scarf !== 'none') plush.add(solid(this.scarf(outfit.scarf), felt));
    plush.position.set(0, 0.2, -0.02);
    plush.scale.setScalar(0.76);
    const plane = furry(pl.fur, pl.coat, planeFur);
    toy.prop = solid(pl.prop, felt);
    toy.prop.position.y = 0.21;
    const { pattern } = WINGS[outfit.wings];
    plane.add(solid(pl.trim, pattern ? printed(pattern) : felt), toy.prop);
    if (outfit.plane && outfit.plane !== 'classic') plane.add(solid(this.kit(outfit.plane, seat), felt));
    toy.body.add(plane, plush);
    return toy;
  }
}

/** `root` holds position and heading; `body` holds squash, bank and tumble. */
const still = matchMedia('(prefers-reduced-motion: reduce)');

export class Toy {
  readonly root = new THREE.Group();
  readonly body = new THREE.Group();
  /** Between the two: the slow bobbing of a plane in the air, which never touches where the toy is. */
  private readonly air = new THREE.Group();
  private age = Math.random() * 60;
  prop!: THREE.Mesh;
  spin = 0;
  readonly seat: Seat;

  constructor(seat: Seat) {
    this.seat = seat;
    this.root.add(this.air);
    this.air.add(this.body);
    this.root.scale.setScalar(TOY_SCALE);
  }

  /** 1 = at rest; above stretches, below squashes, keeping roughly the same volume. */
  squash(k: number): void {
    this.body.scale.set(1 / Math.sqrt(k), k, 1 / Math.sqrt(k));
  }

  update(dt: number): void {
    this.prop.rotation.z += (still.matches ? this.spin : Math.max(this.spin, IDLE.prop)) * dt;
    if (still.matches) return this.air.rotation.set(0, 0, 0), void this.air.position.set(0, 0, 0);
    this.age += dt;
    this.air.position.y = IDLE.height * (1 + 0.6 * Math.sin(this.age * IDLE.speed));
    this.air.position.x = IDLE.sway * Math.sin(this.age * IDLE.speed * 0.63);
    this.air.position.z = IDLE.sway * Math.sin(this.age * IDLE.speed * 0.47 + 2);
    this.air.rotation.y = IDLE.turn * Math.sin(this.age * IDLE.speed * 0.38);
    this.air.rotation.z = IDLE.tilt * Math.sin(this.age * IDLE.speed * 0.63 + 1);
    this.air.rotation.x = IDLE.tilt * 0.6 * Math.sin(this.age * IDLE.speed * 0.81);
  }
}

function coloured(g: THREE.BufferGeometry, hex: string): THREE.BufferGeometry {
  const c = new THREE.Color(hex);
  const flat = g.index ? g.toNonIndexed() : g;
  flat.deleteAttribute('uv');
  flat.setAttribute('color', new THREE.BufferAttribute(new Float32Array(Array.from({ length: flat.getAttribute('position').count }, () => [c.r, c.g, c.b]).flat()), 3));
  return flat;
}

function buildHat(kind: Exclude<Hat, 'none'>, main: string): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const cream = '#f3ead9';
  const ball = (r: number, hex: string, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, ry = 0) =>
    parts.push(coloured(new THREE.SphereGeometry(r, 20, 14).scale(sx, sy, sz).rotateY(ry).translate(x, y, z), hex));
  if (kind === 'propeller') {
    parts.push(coloured(new THREE.SphereGeometry(0.21, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.8, 1).translate(0, 0.935, 0), main));
    ball(0.17, cream, 0, 0.945, 0.13, 1, 0.14, 1);
    ball(0.03, cream, 0, 1.12, 0);
    for (const a of [0.5, 0.5 + Math.PI]) ball(0.09, '#c9716c', 0.09 * Math.cos(a), 1.145, -0.09 * Math.sin(a), 1, 0.13, 0.4, a);
  } else if (kind === 'santa') {
    const curve = new THREE.CatmullRomCurve3([[0, 0.93, 0], [0, 1.07, -0.01], [0.06, 1.19, -0.03], [0.17, 1.22, -0.04], [0.26, 1.13, -0.04]].map(([x, y, z]) => new THREE.Vector3(x, y, z)));
    const tube = new THREE.TubeGeometry(curve, 24, 1, 20);
    const pos = tube.getAttribute('position');
    for (let i = 0; i < pos.count; i++) { // taper from brim to tip
      const t = Math.floor(i / 21) / 24, c = curve.getPointAt(t), r = 0.215 * (1 - t) + 0.02;
      pos.setXYZ(i, c.x + (pos.getX(i) - c.x) * r, c.y + (pos.getY(i) - c.y) * r, c.z + (pos.getZ(i) - c.z) * r);
    }
    tube.computeVertexNormals();
    parts.push(coloured(tube, '#c0453f'));
    parts.push(coloured(new THREE.TorusGeometry(0.205, 0.05, 12, 32).rotateX(Math.PI / 2).translate(0, 0.945, 0), '#fffaf0'));
    ball(0.055, '#fffaf0', 0.27, 1.1, -0.04);
  } else if (kind === 'beanie') {
    parts.push(coloured(new THREE.SphereGeometry(0.235, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.95, 1).translate(0, 0.92, 0), main));
    for (let i = 0; i < 22; i++) { // ribbed brim
      const a = (i / 22) * Math.PI * 2;
      ball(0.04, cream, 0.232 * Math.cos(a), 0.935, 0.232 * Math.sin(a), 0.85, 1.35, 0.85);
    }
    ball(0.085, cream, 0, 1.17, 0);
  } else if (kind === 'flowers') {
    parts.push(coloured(new THREE.TorusGeometry(0.235, 0.024, 8, 36).rotateX(Math.PI / 2).translate(0, 0.91, 0), '#7f9b6a'));
    const petals = ['#f6efe2', '#e39aa6', '#e8c25c', '#a9b6e0'];
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + Math.PI / 2, x = 0.245 * Math.cos(a), z = 0.245 * Math.sin(a);
      for (let k = 0; k < 5; k++) {
        const b = (k / 5) * Math.PI * 2;
        ball(0.036, petals[i % 4]!, x + 0.04 * Math.cos(b) * Math.sin(a), 0.93 + 0.04 * Math.sin(b), z - 0.04 * Math.cos(b) * Math.cos(a));
      }
      ball(0.026, i % 4 === 2 ? '#8a5a35' : '#e8b545', x * 1.13, 0.935, z * 1.13);
    }
  } else if (kind === 'crown') {
    const gold = '#e0ad3c';
    parts.push(coloured(new THREE.CylinderGeometry(0.2, 0.185, 0.1, 32, 1, true).translate(0, 0.985, 0), gold));
    parts.push(coloured(new THREE.CylinderGeometry(0.182, 0.17, 0.1, 32).translate(0, 0.98, 0), '#a8434a'));
    parts.push(coloured(new THREE.TorusGeometry(0.192, 0.02, 10, 36).rotateX(Math.PI / 2).translate(0, 0.94, 0), '#c98f25'));
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + Math.PI / 2, x = 0.198 * Math.cos(a), z = 0.198 * Math.sin(a);
      parts.push(coloured(new THREE.ConeGeometry(0.068, 0.15, 14).translate(x, 1.075, z), gold));
      ball(0.03, i % 2 ? '#8fb7d6' : '#c9515a', x * 1.03, 1.155, z * 1.03);
    }
  } else {
    parts.push(coloured(new THREE.CylinderGeometry(0.19, 0.21, 0.13, 28).translate(0, 0.98, 0), '#33374f'));
    parts.push(coloured(new THREE.BoxGeometry(0.5, 0.025, 0.5).rotateY(0.35).translate(0, 1.055, 0), '#3d4260'));
    ball(0.022, '#d8a545', 0, 1.075, 0);
    parts.push(coloured(new THREE.CylinderGeometry(0.008, 0.008, 0.27, 6).rotateZ(Math.PI / 2).translate(0.13, 1.074, 0.03), '#d8a545'));
    parts.push(coloured(new THREE.CylinderGeometry(0.01, 0.026, 0.13, 8).translate(0.265, 1.005, 0.03), '#d8a545'));
  }
  return mergeGeometries(parts);
}

/** Wound once round the neck with one end hanging down the front. */
function buildScarf([a, b]: [string, string]): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [], N = 24;
  for (let i = 0; i < N; i++) { // short lengths, so stripes can alternate
    const arc = (Math.PI * 2) / N;
    const g = new THREE.TorusGeometry(0.235, 0.062, 10, 3, arc * 1.04).rotateZ(i * arc).rotateX(Math.PI / 2).scale(1, 0.95, 0.92).translate(0, 0.4, 0);
    parts.push(coloured(g, Math.floor(i / 2) % 2 ? a : b));
  }
  for (let i = 0; i < 4; i++) {
    parts.push(coloured(new THREE.SphereGeometry(0.06, 14, 10).scale(1, 0.85, 0.5).rotateX(-0.25).translate(0.1 + i * 0.012, 0.36 - i * 0.052, 0.262 + i * 0.012), i % 2 ? a : b));
  }
  return mergeGeometries(parts);
}

/** Parts added to the plane. It is 1.5 wide and 1.2 long, nose towards +z, belly at 0. */
function buildKit(kind: Exclude<Plane, 'classic'>, main: string, deep: string): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [], cream = '#f3ead9';
  const add = (g: THREE.BufferGeometry, hex: string) => parts.push(coloured(g, hex));
  const ball = (r: number, hex: string, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1) => add(new THREE.SphereGeometry(r, 18, 12).scale(sx, sy, sz).translate(x, y, z), hex);
  const rod = (hex: string, r: number, points: [number, number, number][]) => add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))), 16, r, 8), hex);
  if (kind === 'seaplane') {
    for (const x of [-0.4, 0.4]) {
      add(new THREE.CapsuleGeometry(0.095, 0.9, 8, 18).rotateX(Math.PI / 2).translate(x, 0.095, 0.16), cream);
      add(new THREE.TorusGeometry(0.097, 0.02, 8, 24).translate(x, 0.095, 0.5), deep);
      add(new THREE.TorusGeometry(0.097, 0.02, 8, 24).translate(x, 0.095, -0.2), deep);
      for (const z of [0, 0.2]) rod(deep, 0.02, [[x, 0.12, z], [x * 0.85, 0.2, z], [x * 0.7, 0.27, z]]);
    }
  } else if (kind === 'cloud') {
    const puffs: [number, number, number][] = [[0, 0.56, 0.17], [0.3, 0.46, 0.19], [0.5, 0.2, 0.18], [0.52, -0.12, 0.2], [0.36, -0.42, 0.18], [0.12, -0.64, 0.17]];
    for (const [x, z, r] of puffs) for (const side of x ? [-1, 1] : [1]) ball(r, '#fbfaf6', x * side, 0.09, z, 1, 0.62, 1);
    for (const side of [-1, 1]) { ball(0.09, '#e4edf3', 0.42 * side, 0.16, 0.34); ball(0.1, '#e4edf3', 0.46 * side, 0.17, -0.28); }
  } else if (kind === 'balloons') {
    const tie: [number, number, number] = [0, 0.4, -0.5];
    for (const [x, y, z, hex] of [[-0.24, 1.12, -0.66, '#e0757a'], [0.25, 1.05, -0.62, '#8fb7d6'], [0.02, 1.34, -0.74, '#efc355']] as const) {
      ball(0.19, hex, x, y, z, 1, 1.16, 1);
      add(new THREE.ConeGeometry(0.04, 0.05, 10).translate(x, y - 0.235, z), hex);
      rod(cream, 0.008, [tie, [x * 0.4, (y + 0.4) / 2 - 0.08, z + 0.04], [x, y - 0.24, z]]);
    }
  } else if (kind === 'dragon') {
    rod(main, 0.055, [[0, 0.24, -0.56], [0, 0.2, -0.76], [0.1, 0.26, -0.92], [0.2, 0.42, -0.94]]);
    add(new THREE.ConeGeometry(0.11, 0.2, 4).scale(1, 1, 0.45).rotateZ(-0.5).translate(0.24, 0.53, -0.94), deep);
    for (const [z, y, r] of [[-0.3, 0.42, 0.075], [-0.43, 0.41, 0.07], [-0.86, 0.33, 0.045]] as const) add(new THREE.ConeGeometry(r, r * 2.4, 4).scale(0.45, 1, 1).translate(z < -0.8 ? 0.05 : 0, y + r * 0.6, z), deep);
    for (const side of [-1, 1]) {
      add(new THREE.ConeGeometry(0.045, 0.17, 10).rotateX(-0.6).translate(0.12 * side, 0.45, 0.32), cream); // horns
      ball(0.05, '#fffdf6', 0.11 * side, 0.34, 0.43); ball(0.026, '#2b211c', 0.125 * side, 0.35, 0.472);
      for (const [x, z] of [[0.34, -0.12], [0.5, -0.12], [0.64, -0.1]] as const) add(new THREE.ConeGeometry(0.07, 0.19, 3).scale(1, 1, 0.35).rotateX(-Math.PI / 2).translate(x * side, 0.25, z), deep);
    }
  } else {
    for (const x of [-0.47, 0.47]) {
      add(new THREE.CapsuleGeometry(0.1, 0.42, 8, 20).rotateX(Math.PI / 2).translate(x, 0.36, 0.12), cream);
      add(new THREE.ConeGeometry(0.1, 0.24, 20).rotateX(Math.PI / 2).translate(x, 0.36, 0.52), deep);
      add(new THREE.TorusGeometry(0.1, 0.022, 8, 24).translate(x, 0.36, 0.22), deep);
      add(new THREE.CylinderGeometry(0.075, 0.115, 0.12, 20).rotateX(Math.PI / 2).translate(x, 0.36, -0.2), '#6d6470');
      add(new THREE.ConeGeometry(0.095, 0.36, 16).rotateX(-Math.PI / 2).translate(x, 0.36, -0.42), '#e8873c');
      add(new THREE.ConeGeometry(0.055, 0.24, 14).rotateX(-Math.PI / 2).translate(x, 0.385, -0.37), '#f8d264');
      for (const side of [-1, 1]) add(new THREE.ConeGeometry(0.07, 0.2, 3).scale(1, 1, 0.3).rotateX(Math.PI / 2).rotateZ(Math.PI / 2).translate(x + side * 0.12, 0.36, -0.1), deep);
    }
  }
  return mergeGeometries(parts);
}
