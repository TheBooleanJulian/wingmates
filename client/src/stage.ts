// The table: renderer, light, board, die, markers, confetti and the camera.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import layout from '../../art/layout.json';
import { stepPoint, type Point, type Seat } from '../../engine/index.ts';
import type { DieSkin, Table } from '../../shared/shop.ts';
import { COLOURS, DICE, PAPER, TABLES, type DieLook } from './roster.ts';
import { texture } from './patterns.ts';
import { CAMERA } from '../../shared/timing.ts';
import { retry } from './retry.ts';
import { still } from './motion.ts';

/** Board point (y up the board) to world space (y up off the table). */
export const world = (p: Point, y = 0) => new THREE.Vector3(p.x, y, -p.y);

const HALF = layout.half;
const rad = THREE.MathUtils.degToRad;

export type Quality = 'auto' | 'high' | 'medium' | 'low';
export type View = 'menu' | 'over' | 'low';

export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(30, 1, 0.5, 140);
  readonly die = new Die();
  view: View = 'menu';
  /** What the low camera leans towards. */
  readonly focus = new THREE.Vector3();
  closeUp = CAMERA.closeUp;
  /** World x of the character the menu camera favours. */
  menuX = 0;
  /** Upright screens: the strip between the player cards, in pixels from the top. The board stays inside it. */
  gap = { top: 0, bottom: innerHeight };
  private now = { elev: 14, zoom: 1, menu: 1, target: new THREE.Vector3() };
  private rings: THREE.Mesh[] = [];
  private wood!: THREE.Mesh;
  /** How strongly the wood is tinted, and between which colours. */
  private readonly stain = { woodTint: { value: 0 }, woodDark: { value: new THREE.Color() }, woodLight: { value: new THREE.Color() } };
  private cloths = new Map<Table, THREE.Mesh>();
  private confetti: Confetti;
  private haze = new THREE.Fog('#6b4a33');
  private pixelRatio = Math.min(devicePixelRatio, matchMedia('(pointer: coarse)').matches ? 1.5 : 2);
  private slow = 0;
  /** Automatic starts high and drops when the device can't keep up. */
  private quality: Quality = 'auto';
  private readonly sun: THREE.DirectionalLight;

  constructor(canvas: HTMLCanvasElement) {
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.toneMapping = THREE.NeutralToneMapping;
    r.setPixelRatio(this.pixelRatio);

    const pmrem = new THREE.PMREMGenerator(r);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.38;
    this.scene.background = new THREE.Color('#6b4a33');
    this.scene.fog = this.haze;

    const sun = this.sun = new THREE.DirectionalLight('#ffe9d2', 2.05);
    sun.position.set(-11, 17, 7);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -12, right: 12, top: 12, bottom: -12, near: 5, far: 40 });
    sun.shadow.normalBias = 0.03;
    sun.shadow.radius = 5;
    this.scene.add(sun, new THREE.HemisphereLight('#e4ecff', '#a77b55', 0.5), this.die.group);
    this.confetti = new Confetti(this.scene);
    addEventListener('resize', () => this.resize());
    this.resize();
  }

  async load(base: string): Promise<void> {
    const loader = new THREE.TextureLoader();
    const [board, wood] = await Promise.all(['board.png', 'wood.jpg'].map((f) => retry(() => loader.loadAsync(base + f))));
    for (const t of [board!, wood!]) {
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    }
    const slab = new THREE.Mesh(new RoundedBoxGeometry(2 * HALF, 0.26, 2 * HALF, 4, 0.06), new THREE.MeshStandardMaterial({ color: PAPER, roughness: 0.7 }));
    slab.position.y = -0.132;
    const face = new THREE.Mesh(new THREE.PlaneGeometry(2 * HALF - 0.08, 2 * HALF - 0.08), new THREE.MeshStandardMaterial({ map: board!, roughness: 0.7 }));
    face.rotation.x = -Math.PI / 2;
    const grain = new THREE.MeshStandardMaterial({ map: wood!, roughness: 0.55 });
    grain.onBeforeCompile = (sh) => { // other woods: the same grain between two other colours
      Object.assign(sh.uniforms, this.stain);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float woodTint; uniform vec3 woodDark; uniform vec3 woodLight;')
        .replace('#include <map_fragment>', `#include <map_fragment>
          float grain = smoothstep(.06, .2, dot(diffuseColor.rgb, vec3(.3, .59, .11)));
          diffuseColor.rgb = mix(diffuseColor.rgb, mix(woodDark, woodLight, grain), woodTint);`);
    };
    const table = this.wood = new THREE.Mesh(new THREE.PlaneGeometry(84, 84), grain);
    table.rotation.x = -Math.PI / 2;
    table.position.y = -0.27;
    for (const m of [slab, face, table]) m.receiveShadow = true;
    slab.castShadow = true;
    this.scene.add(slab, face, table);
  }

  /** Change the wood, or spread a cloth over it. */
  setTable(kind: Table): void {
    const { wood, cloth, haze } = TABLES[kind];
    this.stain.woodTint.value = wood ? 1 : 0;
    if (wood) {
      this.stain.woodDark.value.set(wood[0]);
      this.stain.woodLight.value.set(wood[1]);
    }
    if (cloth && !this.cloths.has(kind)) {
      const map = texture(cloth.pattern, this.renderer.capabilities.getMaxAnisotropy());
      map.repeat.set(84 / cloth.size, 84 / cloth.size);
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(84, 84), new THREE.MeshStandardMaterial({ map, roughness: cloth.rough ?? 0.95 }));
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.y = -0.262;
      mesh.receiveShadow = true;
      this.scene.add(mesh);
      this.cloths.set(kind, mesh);
    }
    this.wood.visible = !cloth;
    for (const [k, mesh] of this.cloths) mesh.visible = k === kind;
    this.haze.color.set(haze);
    (this.scene.background as THREE.Color).set(haze);
  }

  setQuality(quality: Quality): void {
    if (quality === this.quality) return;
    this.quality = quality;
    const most = matchMedia('(pointer: coarse)').matches ? 1.5 : 2, shadow = quality === 'medium' ? 1024 : 2048;
    this.pixelRatio = Math.min(devicePixelRatio, { auto: most, high: 2, medium: 1.25, low: 0.85 }[quality]);
    this.slow = 0;
    this.sun.castShadow = quality !== 'low';
    if (this.sun.shadow.mapSize.x !== shadow) {
      this.sun.shadow.mapSize.set(shadow, shadow);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null; // made again at the new size
    }
    this.renderer.setPixelRatio(this.pixelRatio);
    this.resize();
  }

  private resize(): void {
    const { innerWidth: w, innerHeight: h } = window;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
  }

  /** Rings under planes that may move, or one on the cell a plane would reach. */
  showRings(spots: { at: THREE.Vector3; seat: Seat; solid?: boolean }[]): void {
    for (const r of this.rings) {
      this.scene.remove(r);
      r.geometry.dispose();
      (r.material as THREE.Material).dispose();
    }
    this.rings = spots.map(({ at, seat, solid }) => {
      const ring = new THREE.Mesh(
        solid ? new THREE.CircleGeometry(0.5, 40) : new THREE.RingGeometry(0.56, 0.7, 48),
        new THREE.MeshBasicMaterial({ color: COLOURS[seat]!.deep, transparent: true, opacity: solid ? 0.5 : 0.95, depthWrite: false }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.copy(at).setY(0.012);
      this.scene.add(ring);
      return ring;
    });
  }

  celebrate(at: THREE.Vector3): void {
    if (!still.matches) this.confetti.burst(at);
  }

  snap(): void {
    this.moveCamera(60, 0);
  }

  /** `dt` in seconds. */
  render(dt: number, time: number): void {
    this.moveCamera(dt, time);
    const pulse = 1 + 0.07 * Math.sin(time * 5);
    for (const r of this.rings) r.scale.setScalar(pulse);
    this.confetti.update(dt);
    this.renderer.render(this.scene, this.camera);
    // Drop resolution once if the device clearly can't keep up.
    this.slow = dt > 0.03 && dt < 0.25 ? this.slow + 1 : Math.max(0, this.slow - 2);
    if (this.quality === 'auto' && this.slow > 90 && this.pixelRatio > 1) {
      this.pixelRatio = Math.max(1, this.pixelRatio - 0.5);
      this.renderer.setPixelRatio(this.pixelRatio);
      this.resize();
      this.slow = 0;
    }
  }

  private moveCamera(dt: number, time: number): void {
    const view = this.view === 'low' && still.matches ? 'over' : this.view; // no swooping for reduced motion
    const low = view === 'low';
    const k = 1 - Math.exp(-dt / CAMERA.swing);
    const n = this.now;
    n.menu += ((view === 'menu' ? 1 : 0) - n.menu) * k;
    n.elev += ((view === 'menu' ? 14 : low ? CAMERA.low : CAMERA.over) - n.elev) * k;
    n.zoom += ((low ? this.closeUp : 1) - n.zoom) * k;
    n.target.lerp(low ? this.focus.clone().multiplyScalar(CAMERA.lean) : new THREE.Vector3(), k);

    const cam = this.camera;
    const portrait = cam.aspect < 1;
    const back = new THREE.Vector3(0, Math.sin(rad(n.elev)), Math.cos(rad(n.elev)));
    const aim = (target: THREE.Vector3, dist: number) => {
      cam.position.copy(target).addScaledVector(back, dist);
      cam.lookAt(target);
      cam.updateMatrixWorld();
      cam.updateProjectionMatrix();
    };

    // Closest distance at which the whole board fits, leaving room for the player chips when upright.
    const limitX = portrait ? 0.97 : 0.9, limitY = portrait ? Math.max(0.2, ((this.gap.bottom - this.gap.top) / innerHeight) * 0.97) : 0.95;
    let lo = 8, hi = 110, mid = 0;
    const span = () => {
      let x = 0, top = -9, bottom = 9;
      for (const [cx, cz] of [[-HALF, -HALF], [HALF, -HALF], [-HALF, HALF], [HALF, HALF]] as const) {
        const p = new THREE.Vector3(cx, cz < 0 ? 0.7 * Math.cos(rad(n.elev)) : 0, cz).project(cam);
        x = Math.max(x, Math.abs(p.x));
        top = Math.max(top, p.y);
        bottom = Math.min(bottom, p.y);
      }
      return { x, half: (top - bottom) / 2, centre: (top + bottom) / 2 };
    };
    const origin = new THREE.Vector3();
    for (let i = 0; i < 14; i++) {
      mid = (lo + hi) / 2;
      aim(origin, mid);
      const s = span();
      if (s.x > limitX || s.half > limitY) lo = mid; else hi = mid;
    }
    const shift = span().centre - (portrait ? 1 - (this.gap.top + this.gap.bottom) / innerHeight : 0);

    // The menu looks at the line-up instead of the board.
    const m = n.menu;
    // Beside the panel, all four toys must fit in what's left of the width; upright, follow the chosen one.
    const free = Math.max(0.3, 1 - 424 / innerWidth), perUnit = 2 * Math.tan(rad(cam.fov / 2)) * cam.aspect;
    const menuDist = portrait ? 15 : Math.max(13.5, 8.6 / (free * perUnit));
    const menuTarget = new THREE.Vector3(portrait ? this.menuX * 0.85 : (-(1 - free) * menuDist * perUnit) / 2, portrait ? -1.75 : 0.75, 5.2);
    const target = n.target.clone().lerp(menuTarget, m);
    if (!still.matches && m > 0.001) { // the menu's slow drift from side to side
      const t = (time / CAMERA.driftTime) * Math.PI * 2, up = rad(n.elev + CAMERA.driftUp * Math.sin(t * 0.7) * m);
      back.set(0, Math.sin(up), Math.cos(up)).applyAxisAngle(new THREE.Vector3(0, 1, 0), rad(CAMERA.drift) * Math.sin(t) * m);
    }
    aim(target, THREE.MathUtils.lerp(mid * n.zoom, menuDist, m));
    // Haze starts well past the board however far back the camera sits (upright phones sit far back).
    const away = cam.position.distanceTo(target);
    this.haze.near = away + 13;
    this.haze.far = away + 48;
    // Shift the lens, not the camera, to centre the board without changing its perspective.
    cam.projectionMatrix.elements[9]! += shift * (1 - m) * n.zoom;
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
  }
}

/** Rotations that put each face on top. */
const FACE_UP: Record<number, THREE.Euler> = {
  1: new THREE.Euler(0, 0, 0), 6: new THREE.Euler(Math.PI, 0, 0),
  2: new THREE.Euler(-Math.PI / 2, 0, 0), 5: new THREE.Euler(Math.PI / 2, 0, 0),
  3: new THREE.Euler(0, 0, Math.PI / 2), 4: new THREE.Euler(0, 0, -Math.PI / 2),
};
const PIPS: Record<number, [number, number][]> = {
  1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, 1], [-1, 1], [1, -1]],
  5: [[-1, -1], [1, 1], [-1, 1], [1, -1], [0, 0]], 6: [[-1, -1], [-1, 0], [-1, 1], [1, -1], [1, 0], [1, 1]],
};

/** Shapes a pip can have, lying flat, about 1 across. */
function pipShape(kind: DieLook['pip']): THREE.BufferGeometry {
  if (!kind) return new THREE.SphereGeometry(0.5, 20, 10).scale(1, 0.12, 1);
  const shapes: THREE.Shape[] = [];
  if (kind === 'heart') {
    shapes.push(new THREE.Shape().moveTo(0, -0.52).bezierCurveTo(-0.75, -0.02, -0.55, 0.55, -0.24, 0.52).bezierCurveTo(-0.08, 0.5, 0, 0.36, 0, 0.28)
      .bezierCurveTo(0, 0.36, 0.08, 0.5, 0.24, 0.52).bezierCurveTo(0.55, 0.55, 0.75, -0.02, 0, -0.52));
  } else if (kind === 'star') {
    shapes.push(new THREE.Shape(Array.from({ length: 10 }, (_, k) => new THREE.Vector2(0, k % 2 ? 0.29 : 0.62).rotateAround(new THREE.Vector2(), (k * Math.PI) / 5))));
  } else {
    const oval = (x: number, y: number, rx: number, ry: number) => shapes.push(new THREE.Shape().absellipse(x, y, rx, ry, 0, Math.PI * 2, false, 0));
    oval(0, -0.2, 0.33, 0.26);
    for (const [x, y] of [[-0.42, 0.1], [-0.16, 0.36], [0.16, 0.36], [0.42, 0.1]] as const) oval(x, y, 0.125, 0.17);
  }
  return new THREE.ExtrudeGeometry(shapes, { depth: 0.08, bevelEnabled: false, curveSegments: 10 }).translate(0, 0, -0.03).rotateX(-Math.PI / 2);
}

export class Die {
  readonly group = new THREE.Group();
  static readonly SIZE = 0.95;
  private readonly body = new THREE.MeshStandardMaterial({ roughness: 0.35 });
  private readonly pips = new THREE.MeshStandardMaterial({ roughness: 0.5 });
  private readonly dots: THREE.Mesh[] = [];
  private readonly shapes = new Map<DieLook['pip'], THREE.BufferGeometry>();
  private skin: DieSkin | null = null;

  constructor() {
    const s = Die.SIZE;
    const cube = new THREE.Mesh(new RoundedBoxGeometry(s, s, s, 5, 0.17), this.body);
    cube.castShadow = true;
    this.group.add(cube);
    for (const [face, spots] of Object.entries(PIPS)) {
      const holder = new THREE.Group();
      holder.quaternion.setFromEuler(FACE_UP[Number(face)]!).invert();
      for (const [x, z] of spots) {
        const dot = new THREE.Mesh(undefined, this.pips);
        dot.userData.big = face === '1';
        this.dots.push(dot);
        dot.position.set(x * 0.23, s / 2, z * 0.23);
        holder.add(dot);
      }
      this.group.add(holder);
    }
    this.group.position.set(-2.4, s / 2, 2.4);
    this.group.visible = false;
    this.dress('ivory');
  }

  dress(skin: DieSkin): void {
    if (skin === this.skin) return;
    this.skin = skin;
    const { body, pips, pattern, pip, metal = 0, opacity = 1 } = DICE[skin];
    if (!this.shapes.has(pip)) this.shapes.set(pip, pipShape(pip));
    for (const dot of this.dots) {
      dot.geometry = this.shapes.get(pip)!;
      const size = dot.userData.big ? (pip ? 0.4 : 0.26) : pip ? 0.235 : 0.176;
      dot.scale.set(size, pip ? 0.25 : size, size);
    }
    const m = this.body, map = pattern ? texture(pattern) : null;
    m.color.set(map ? '#ffffff' : body);
    if (!!m.map !== !!map || m.transparent !== opacity < 1) m.needsUpdate = true;
    Object.assign(m, { map, metalness: metal, opacity, transparent: opacity < 1, roughness: opacity < 1 ? 0.12 : 0.35 });
    this.pips.color.set(pips);
    this.pips.emissive.set(skin === 'galaxy' ? '#8a6a20' : '#000000');
  }

  /** On show in the menu, a three facing the camera side. */
  display(at: THREE.Vector3): void {
    this.group.visible = true;
    this.group.position.copy(at).setY(Die.SIZE / 2);
    this.group.quaternion.setFromEuler(new THREE.Euler(0, 0.5, 0));
  }

  /** Where a seat's die lands: the open patch beside its home column. */
  static spot(seat: Seat): THREE.Vector3 {
    const col = stepPoint(seat, 54), before = stepPoint(((seat + 1) % 4) as Seat, 54);
    return world({ x: (col.x + before.x) * 0.8, y: (col.y + before.y) * 0.8 }, Die.SIZE / 2);
  }

  /** Returns a tween step that throws the die so it lands showing `value`. */
  throwTo(seat: Seat, value: number): (t: number) => void {
    const end = Die.spot(seat), g = this.group;
    const start = end.clone().multiplyScalar(2.1).setY(2.6);
    const yaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.25 + ((value * 7) % 5) * 0.12);
    const rest = yaw.multiply(new THREE.Quaternion().setFromEuler(FACE_UP[value]!));
    const axis = new THREE.Vector3(end.z, 0.6, -end.x).normalize();
    const tumble = new THREE.Quaternion();
    g.visible = true;
    return (t) => {
      const ease = 1 - (1 - t) ** 2.2;
      g.position.lerpVectors(start, end, ease);
      const bounce = t < 0.45 ? 2.6 * (1 - (t / 0.45) ** 2) : 0.7 * Math.sin(((t - 0.45) / 0.55) * Math.PI * 2) ** 2 * (1 - t) * 1.6;
      g.position.y = end.y + bounce;
      g.quaternion.copy(tumble.setFromAxisAngle(axis, (1 - ease) * 13)).multiply(rest);
    };
  }
}

class Confetti {
  private mesh: THREE.InstancedMesh;
  private bits: { p: THREE.Vector3; v: THREE.Vector3; spin: THREE.Vector3; r: THREE.Euler }[] = [];
  private age = 99;

  constructor(scene: THREE.Scene) {
    const n = 260;
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.2, 0.13), new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.8 }), n);
    this.mesh.visible = this.mesh.frustumCulled = false;
    for (let i = 0; i < n; i++) {
      this.bits.push({ p: new THREE.Vector3(), v: new THREE.Vector3(), spin: new THREE.Vector3(), r: new THREE.Euler() });
      this.mesh.setColorAt(i, new THREE.Color(COLOURS[i % 4]!.main));
    }
    scene.add(this.mesh);
  }

  burst(at: THREE.Vector3): void {
    const rnd = (k: number) => (Math.random() - 0.5) * k;
    for (const b of this.bits) {
      b.p.copy(at).add(new THREE.Vector3(rnd(1), 1, rnd(1)));
      b.v.set(rnd(9), 6 + Math.random() * 7, rnd(9));
      b.spin.set(rnd(12), rnd(12), rnd(12));
    }
    this.age = 0;
    this.mesh.visible = true;
  }

  update(dt: number): void {
    if (!this.mesh.visible) return;
    this.age += dt;
    if (this.age > 7) this.mesh.visible = false;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3().setScalar(Math.min(1, 7 - this.age));
    this.bits.forEach((b, i) => {
      if (b.p.y > 0.03) {
        b.v.y -= 9 * dt;
        b.v.multiplyScalar(Math.exp(-1.4 * dt));
        b.p.addScaledVector(b.v, dt);
        b.r.set(b.r.x + b.spin.x * dt, b.r.y + b.spin.y * dt, b.r.z + b.spin.z * dt);
      } else {
        b.p.y = 0.02 + i * 0.00005;
        b.r.set(-Math.PI / 2, 0, b.r.z);
      }
      this.mesh.setMatrixAt(i, m.compose(b.p, q.setFromEuler(b.r), s));
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
