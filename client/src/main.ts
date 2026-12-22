import * as THREE from 'three';
import { applyMove, stepPoint, type GameState, type Seat } from '../../engine/index.ts';
import { Clock } from './clock.ts';
import { Director } from './director.ts';
import { HATS, WINGS, type Hat, type Outfit, type Wings } from './roster.ts';
import { load, store } from './save.ts';
import { Die, Stage, world } from './stage.ts';
import { ToyBox, type Toy } from './toys.ts';
import { Hud, Menu, fail, setScreen } from './ui.ts';

// Test hooks: ?auto plays your seat with a bot, ?speed=20 hurries, ?seed=39 fixes the dice.
const query = new URLSearchParams(location.search);
const auto = query.has('auto');
const newSeed = () => (query.has('seed') ? Number(query.get('seed')) >>> 0 : crypto.getRandomValues(new Uint32Array(1))[0]!);

const canvas = document.querySelector<HTMLCanvasElement>('#view')!;
const base = import.meta.env.BASE_URL;

async function boot(): Promise<void> {
  const save = load();
  const stage = new Stage(canvas), box = new ToyBox(), clock = new Clock(), hud = new Hud();
  clock.speed = Number(query.get('speed')) || 1;
  await Promise.all([stage.load(base), box.load(`${base}toys.glb`)]);

  let game: Director | null = null;
  /** What a tap on the table means right now. */
  let onTap: ((x: number, y: number) => void) | null = null;
  let onHover: ((x: number, y: number) => void) | null = null;
  let roll: () => void = () => {};
  let choose: (plane: number) => void = () => {};

  // ---- menu line-up ----
  let lineup: Toy[] = [];
  let hopAt = 0;
  const lineX = (seat: number) => (seat - 1.5) * 2;
  const showLineup = () => {
    lineup.forEach((t) => stage.scene.remove(t.root));
    lineup = save.outfits.map((o, i) => {
      const toy = box.make(i as Seat, o);
      toy.root.scale.setScalar(1.2);
      toy.root.position.set(lineX(i), 0, i === save.seat ? 6 : 5);
      toy.root.rotation.y = -0.12 * (i - 1.5);
      toy.spin = i === save.seat ? 14 : 0;
      stage.scene.add(toy.root);
      return toy;
    });
    stage.menuX = lineX(save.seat);
    hopAt = time;
  };

  const screenOf = (p: THREE.Vector3) => {
    const v = p.clone().project(stage.camera);
    return { x: ((v.x + 1) / 2) * innerWidth, y: ((1 - v.y) / 2) * innerHeight };
  };
  /** Index of the nearest toy to a tap, if it's near enough. */
  const nearest = (toys: { i: number; toy: Toy }[], x: number, y: number, height: number): number | null => {
    let best: number | null = null, bestD = Infinity;
    for (const { i, toy } of toys) {
      const at = toy.root.position.clone(), c = screenOf(at.clone().setY(at.y + height));
      const edge = screenOf(at.clone().add(new THREE.Vector3(toy.root.scale.x * 0.95, height, 0)));
      const d = Math.hypot(c.x - x, c.y - y);
      if (d < Math.max(26, edge.x - c.x) && d < bestD) [best, bestD] = [i, d];
    }
    return best;
  };

  const menu = new Menu(save, () => { store(save); showLineup(); }, () => start());
  const toMenu = () => {
    game?.stop();
    game = null;
    clock.clear();
    clock.rush = false;
    stage.view = 'menu';
    showLineup();
    onHover = null;
    onTap = (x, y) => {
      const hit = nearest(lineup.map((toy, i) => ({ i, toy })), x, y, 0.7);
      if (hit !== null && hit !== save.seat) menu.pick(hit as Seat);
    };
    setScreen('menu');
  };
  hud.onQuit(toMenu);

  // ---- game ----
  const opponents = (seat: Seat, n: number): Seat[] => (n === 1 ? [2] : n === 2 ? [1, 2] : [1, 2, 3]).map((d) => ((seat + d) % 4) as Seat);

  async function start(): Promise<void> {
    const seats = [save.seat, ...opponents(save.seat, save.opponents)].sort();
    const humans = auto ? [] : [save.seat];
    const seed = newSeed();
    const hats = Object.keys(HATS) as Hat[], wings = Object.keys(WINGS) as Wings[];
    const outfits: Outfit[] = save.outfits.map((o, i) => (i === save.seat ? o : { hat: hats[(seed + i * 3) % 4]!, wings: wings[((seed >>> 3) + i) % 4]! }));
    lineup.forEach((t) => stage.scene.remove(t.root));
    lineup = [];
    hud.begin(seats, humans, save.level);
    setScreen('game');

    const skip = () => { clock.rush = true; };
    onTap = skip;
    const g: Director = new Director(stage, clock, box, {
      turn: (seat) => hud.turn(seat),
      say: (e) => hud.say(e),
      progress: (state) => hud.progress(state),
      askRoll: async () => {
        clock.rush = false;
        onTap = (x, y) => {
          const c = screenOf(stage.die.group.position), r = screenOf(stage.die.group.position.clone().setX(stage.die.group.position.x + Die.SIZE));
          if (stage.die.group.visible && Math.hypot(c.x - x, c.y - y) < Math.max(30, r.x - c.x)) roll();
        };
        await hud.askRoll(g.state.sixes > 0, (fn) => { roll = fn; });
        onTap = skip;
      },
      askMove: async (seat, moves) => {
        clock.rush = false;
        const toys = moves.map((i) => ({ i, toy: g.toys[seat]![i]! }));
        const hover = (plane: number | null) => {
          const spots: Parameters<Stage['showRings']>[0] = toys.map(({ toy }) => ({ at: toy.root.position, seat }));
          if (plane !== null) spots.push({ at: world(stepPoint(seat, landing(g.state, seat, plane), plane)), seat, solid: true });
          stage.showRings(spots);
        };
        let over: number | null = null;
        hover(null);
        onHover = (x, y) => {
          const hit = nearest(toys, x, y, 0.3);
          canvas.style.cursor = hit === null ? '' : 'pointer';
          if (hit !== over) hover(over = hit);
        };
        onTap = (x, y) => { const hit = nearest(toys, x, y, 0.3); if (hit !== null) choose(hit); };
        const plane = await hud.askMove(g.state, moves, hover, (fn) => { choose = fn; });
        stage.showRings([]);
        canvas.style.cursor = '';
        onHover = null;
        onTap = skip;
        return plane;
      },
    }, { seats, humans, level: save.level, outfits, seed });
    game = g;
    const end = await g.run();
    if (!end || game !== g) return;
    onTap = null;
    hud.results(end, () => { g.stop(); game = null; void start(); }, toMenu);
  }

  // ---- input ----
  canvas.addEventListener('pointerup', (e) => onTap?.(e.clientX, e.clientY));
  canvas.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') onHover?.(e.clientX, e.clientY); });
  addEventListener('keydown', (e) => {
    if (e.repeat || !game || document.querySelector('dialog[open]')) return;
    const onButton = e.target instanceof HTMLButtonElement;
    if (e.code === 'Space' && !onButton) { e.preventDefault(); roll(); }
    if (/^[1-4]$/.test(e.key)) choose(Number(e.key) - 1);
  });

  // ---- frame loop ----
  let time = 0, last = performance.now();
  const frame = (now: number) => {
    const dt = Math.min(0.25, (now - last) / 1000);
    last = now;
    time += dt;
    clock.update(dt * 1000);
    game?.tick(now);
    game?.toys.flat().forEach((t) => t.update(dt));
    lineup.forEach((t, i) => {
      t.update(dt);
      const age = time - hopAt;
      if (i === save.seat && age < 0.5) {
        t.root.position.y = 0.5 * Math.sin((age / 0.5) * Math.PI);
        t.squash(1 + 0.12 * Math.sin((age / 0.5) * Math.PI * 2));
      } else {
        t.root.position.y = 0;
        t.squash(1);
      }
    });
    stage.render(dt, time);
  };
  toMenu();
  stage.snap();
  stage.renderer.setAnimationLoop(frame);

  if (query.has('test')) Object.assign(window, { wingmates: { stage, clock, query, get game() { return game; }, start } });
  if (auto && query.has('go')) void start();
}

/** Where a plane would come to rest. */
function landing(state: GameState, seat: Seat, plane: number): number {
  return applyMove(state, plane).state.planes[seat]![plane]!;
}

boot().catch((e: unknown) => {
  console.error(e);
  fail('The 3D table could not start. Try a current Chrome, Edge, Safari or Firefox with hardware acceleration on.');
});
