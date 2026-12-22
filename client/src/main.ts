import * as THREE from 'three';
import {
  applyMove, chooseMove, createGame, legalMoves, nextDie, seedRng, stepPoint, type GameState, type Seat,
} from '../../engine/index.ts';
import { parseCode, type RoomView } from '../../shared/protocol.ts';
import { T } from '../../shared/timing.ts';
import { Clock } from './clock.ts';
import { Director, type Decision } from './director.ts';
import { Net, savedRoom, type Lost } from './net.ts';
import { CATALOGUE, dress, owns, type Outfit, type Paid } from '../../shared/shop.ts';
import { Purse } from './purse.ts';
import { Sounds } from './sound.ts';
import { load, store } from './save.ts';
import { Die, Stage, world } from './stage.ts';
import { ToyBox, type Toy } from './toys.ts';
import { Hud, LEVELS, Menu, fail, payText, setScreen } from './ui.ts';

// Test hooks: ?auto plays your seat with a bot, ?speed=20 hurries, ?seed=39 fixes the dice (local games only).
const query = new URLSearchParams(location.search);
const auto = query.has('auto');
const newSeed = () => (query.has('seed') ? Number(query.get('seed')) >>> 0 : crypto.getRandomValues(new Uint32Array(1))[0]!);

const LOST: Record<Lost, string> = {
  'not-found': "That room doesn't exist. Check the code, or create a new room.",
  full: 'That room already has four players.',
  started: 'That game has already started. Ask to join the next one.',
  busy: 'That room has too many connections. Try again in a minute.',
  unreachable: "Can't reach the game server. Check your connection and try again.",
  replaced: 'This room is now open in another tab.',
};

const canvas = document.querySelector<HTMLCanvasElement>('#view')!;
const base = import.meta.env.BASE_URL;

async function boot(): Promise<void> {
  const save = load();
  const stage = new Stage(canvas), box = new ToyBox(), clock = new Clock(), hud = new Hud(), purse = new Purse(), sounds = new Sounds(save.sound);
  const speed = Number(query.get('speed')) || 1;
  clock.speed = speed;
  await Promise.all([stage.load(base), box.load(`${base}toys.glb`)]);

  let game: Director | null = null;
  let net: Net | null = null;
  let room: { view: RoomView; you: Seat } | null = null;
  /** What a tap on the table means right now. */
  let onTap: ((x: number, y: number) => void) | null = null;
  let onHover: ((x: number, y: number) => void) | null = null;
  let roll: () => void = () => {};
  let choose: (plane: number) => void = () => {};

  // ---- menu line-up ----
  let lineup: (Toy | null)[] = [];
  let shown = '';
  let hopAt = -1;
  const lineX = (seat: number) => (seat - 1.5) * 2;
  const clearLineup = () => {
    lineup.forEach((t) => t && stage.scene.remove(t.root));
    lineup = [];
    shown = '';
  };
  /** Everyone, or in a room just the toys people have picked. */
  const showLineup = () => {
    const look = menu.look();
    stage.setTable(look.table);
    if (look.tab === 'die') {
      stage.die.dress(look.outfit.die);
      stage.die.display(new THREE.Vector3(lineX(save.seat) + 1.05, 0, 7));
    } else stage.die.group.visible = false;
    const outfits = ([0, 1, 2, 3] as Seat[]).map((i) => (i === save.seat ? look.outfit : !room ? save.outfits[i]! : room.view.players.find((p) => p.seat === i)?.outfit ?? null));
    stage.menuX = lineX(save.seat);
    const key = JSON.stringify([save.seat, outfits]);
    if (key === shown) return;
    clearLineup();
    shown = key;
    lineup = outfits.map((o, i) => {
      if (!o) return null;
      const toy = box.make(i as Seat, o);
      toy.root.scale.setScalar(1.2);
      toy.root.position.set(lineX(i), 0, i === save.seat ? 6 : 5);
      toy.root.rotation.y = -0.12 * (i - 1.5);
      toy.spin = i === save.seat ? 14 : 0;
      stage.scene.add(toy.root);
      return toy;
    });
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

  const menu = new Menu(save, {
    changed: () => {
      store(save);
      showLineup();
      hopAt = time;
      if (room) net?.send({ t: 'me', name: save.name, seat: save.seat, outfit: save.outfits[save.seat]! });
    },
    trying: () => { showLineup(); hopAt = time; },
    buy: async (item) => {
      const result = await purse.buy(item);
      if (result === 'ok') sounds.play('buttons');
      menu.setWallet(purse.view);
      return result;
    },
    redeem: async (code) => {
      const r = await purse.redeem(code);
      if (r.result === 'ok') sounds.play('buttons');
      menu.setWallet(purse.view);
      return r;
    },
    startLocal: () => void startLocal(),
    queue: () => join({ queue: true }),
    join: (code) => join(code),
    startRoom: () => net?.send({ t: 'start' }),
    leave: () => leaveRoom(),
    table: (bots, level) => net?.send({ t: 'table', bots, level }),
  });
  const toMenu = () => {
    game?.stop();
    game = null;
    clock.clear();
    clock.rush = false;
    clock.speed = speed;
    hud.timer('');
    stage.view = 'menu';
    menu.setWallet(purse.view);
    showLineup();
    onHover = null;
    canvas.style.cursor = '';
    onTap = (x, y) => {
      const hit = nearest(lineup.flatMap((toy, i) => (toy ? [{ i, toy }] : [])), x, y, 0.7);
      if (hit !== null && hit !== save.seat) menu.pick(hit as Seat);
    };
    setScreen('menu');
  };
  const toggleSound = () => {
    sounds.set(save.sound = !save.sound);
    store(save);
    hud.sound(save.sound, toggleSound);
    setTimeout(() => sounds.play('home'), 60); // once the browser has let audio start
  };
  hud.sound(save.sound, toggleSound);
  document.addEventListener('click', (e) => { if ((e.target as Element).closest('button:not(.sound), label')) sounds.play('tap'); });
  hud.onQuit(() => (net ? hud.confirmLeave(leaveRoom) : toMenu()));

  // ---- asking the player ----
  const skip = () => { clock.rush = true; };

  async function askRoll(g: Director): Promise<void> {
    clock.rush = false;
    stage.view = 'over';
    onTap = (x, y) => {
      const c = screenOf(stage.die.group.position), r = screenOf(stage.die.group.position.clone().setX(stage.die.group.position.x + Die.SIZE));
      if (stage.die.group.visible && Math.hypot(c.x - x, c.y - y) < Math.max(30, r.x - c.x)) roll();
    };
    await hud.askRoll(g.state.sixes > 0, (fn) => { roll = fn; });
    onTap = skip;
  }

  async function askMove(g: Director, moves: number[]): Promise<number> {
    clock.rush = false;
    stage.view = 'over';
    const seat = g.state.turn;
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
    doneAsking();
    return plane;
  }

  function doneAsking(): void {
    hud.cancel();
    roll = choose = () => {};
    stage.showRings([]);
    canvas.style.cursor = '';
    onHover = null;
    onTap = skip;
  }

  /** Sets the table and plays a game to the end; null if it was stopped. */
  async function play(state: GameState, outfits: Outfit[], me: Seat | null, labels: string[], decide: (g: Director) => Promise<Decision>): Promise<GameState | null> {
    game?.stop();
    clock.clear();
    clock.rush = false;
    menu.wardrobe(false);
    clearLineup();
    stage.setTable(save.table);
    hud.closeDialogs();
    hud.paid('');
    hud.begin(state.seats, me, labels);
    setScreen('game');
    stage.gap = hud.gap();
    onHover = null;
    onTap = skip;
    const g: Director = new Director(stage, clock, box, {
      turn: (seat) => { hud.turn(seat); if (seat === me) sounds.play('turn'); },
      sound: (name, ms = 0) => sounds.play(name, clock.rush ? 0 : ms / clock.speed),
      say: (e) => hud.say(e),
      progress: (s) => hud.progress(s),
      decide: () => decide(g),
    }, state, outfits);
    game = g;
    hud.turn(state.turn);
    const end = await g.run();
    if (!end || game !== g) return null;
    onTap = null;
    return end;
  }

  // ---- on this device, against bots ----
  const opponents = (seat: Seat, n: number): Seat[] => (n === 1 ? [2] : n === 2 ? [1, 2] : [1, 2, 3]).map((d) => ((seat + d) % 4) as Seat);

  async function startLocal(): Promise<void> {
    const seats = [save.seat, ...opponents(save.seat, save.opponents)].sort();
    const me = auto ? null : save.seat, seed = newSeed();
    const any = (kind: 'hat' | 'scarf' | 'wings', n: number) => { const all = Object.keys(CATALOGUE[kind]); return all[n % all.length]; };
    const outfits: Outfit[] = save.outfits.map((o, i) => (i === save.seat ? o : dress({ hat: any('hat', seed + i * 3), scarf: any('scarf', (seed >>> 5) + i), wings: any('wings', (seed >>> 3) + i) }, 'everything')));
    purse.soloStart();
    const labels = [0, 1, 2, 3].map((s) => (s === me ? 'You' : `${LEVELS[save.level]} bot`));
    let dice = seedRng(seed), mind = seedRng(seed ^ 0x5bd1e995);

    const end = await play(createGame(seats, {}, seats[seed % seats.length]), outfits, me, labels, async (g) => {
      const mine = g.state.turn === me;
      if (g.state.phase === 'roll') {
        if (mine) await askRoll(g); else await clock.wait(T.botPause);
        let value: number;
        [value, dice] = nextDie(dice);
        return { roll: value };
      }
      const moves = legalMoves(g.state, g.state.die!);
      let plane = moves[0]!;
      if (!mine) {
        [plane, mind] = chooseMove(g.state, save.level, mind);
        await clock.wait(T.botPause);
      } else if (moves.length > 1) plane = await askMove(g, moves);
      else await clock.wait(T.onlyMovePause);
      return { plane };
    });
    if (!end) return;
    hud.results(end, { label: 'Play again', go: () => void startLocal() }, { label: 'Menu', go: toMenu });
    const played = game, paid = me === null ? null : await purse.soloFinish(end.placements.indexOf(me) + 1);
    if (game === played) showPay(paid);
  }

  function showPay(paid: Parameters<typeof payText>[0]): void {
    hud.paid(payText(paid));
    if (paid && typeof paid === 'object') setTimeout(() => sounds.play('buttons'), 900); // after the winning tune
  }

  // ---- online ----
  let owedNews: Paid | null = null;
  const setUrl = (code: string | null) => {
    const url = new URL(location.href);
    if (code) url.searchParams.set('room', code); else url.searchParams.delete('room');
    try { history.replaceState(null, '', url); } catch { /* embedded page without history access */ }
  };
  const personAt = (seat: Seat) => room?.view.players.find((p) => p.seat === seat);
  const labelOf = (seat: Seat): string => {
    const p = personAt(seat);
    if (!p) return `${LEVELS[room?.view.level ?? 'normal']} bot`;
    return seat === room!.you ? 'You' : p.here ? p.name : `${p.name} (away)`;
  };

  function join(to: ConstructorParameters<typeof Net>[0]): void {
    menu.connecting(true);
    menu.wardrobe(false);
    owedNews = null;
    const n: Net = new Net(to, { name: save.name, seat: save.seat, outfit: save.outfits[save.seat]!, wallet: purse.key }, {
      room: (view, you) => {
        if (view.open === 'public' && view.phase === 'lobby' && view.startsIn === null && !game) { // back after the end
          leaveRoom();
          return menu.note('That game has finished.');
        }
        room = { view, you };
        setUrl(view.code);
        save.seat = you;
        if (game) {
          for (const s of game.state.seats) if (personAt(s) || view.phase === 'playing') hud.label(s, labelOf(s));
        } else {
          showLineup();
        }
        menu.note();
        menu.setRoom(room);
      },
      game: (state, outfits) => void playOnline(n, state, outfits),
      paid: (p) => {
        purse.paid(p);
        if (document.querySelector<HTMLDialogElement>('#results')!.open) showPay(p); else owedNews = p; // the table is still catching up
      },
      link: (up) => hud.link(up),
      lost: (why) => {
        leftRoom();
        menu.note(LOST[why]);
      },
    });
    net = n;
  }

  function leaveRoom(): void {
    net?.leave();
    leftRoom();
  }

  function leftRoom(): void {
    net = room = null;
    setUrl(null);
    hud.link(true);
    hud.closeDialogs();
    menu.note();
    menu.setRoom(null);
    toMenu();
  }

  async function playOnline(n: Net, state: GameState, outfits: Outfit[]): Promise<void> {
    const end = await play(state, outfits, n.you, [0, 1, 2, 3].map((s) => labelOf(s as Seat)), async (g) => {
      const d = await n.next(() => {
        clock.speed = speed;
        const { turn, phase, die } = g.state;
        if (turn !== n.you) {
          const p = personAt(turn);
          if (p?.here) hud.status(`Waiting for ${p.name} to ${phase === 'roll' ? 'roll' : 'move'}.`);
        } else if (auto) {
          const act = phase === 'roll' ? { t: 'roll' } as const : { t: 'move', plane: chooseMove(g.state, 'normal', newSeed())[0] } as const;
          void clock.wait(T.botPause).then(() => n.act(act));
        } else if (phase === 'roll') {
          void askRoll(g).then(() => n.act({ t: 'roll' }));
        } else {
          const moves = legalMoves(g.state, die!); // a single choice is played by the server
          if (moves.length > 1) void askMove(g, moves).then((plane) => n.act({ t: 'move', plane }));
        }
      });
      doneAsking();
      clock.speed = speed * (n.waiting ? 2.2 : 1); // catch up when the table is behind
      return d;
    });
    if (!end || net !== n) return;
    if (room?.view.open === 'public') hud.results(end, { label: 'Find another game', go: () => { leaveRoom(); join({ queue: true }); } }, { label: 'Menu', go: leaveRoom });
    else hud.results(end, { label: 'Back to the room', go: toMenu }, { label: 'Leave', go: leaveRoom });
    if (owedNews) showPay(owedNews);
    owedNews = null;
  }

  // ---- input ----
  addEventListener('resize', () => { if (game) stage.gap = hud.gap(); });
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
    menu.tick(now);
    game?.tick(now);
    game?.toys.flat().forEach((t) => t.update(dt));
    const left = net?.deadline && game && game.state.turn === net.you && !net.waiting ? Math.ceil((net.deadline - now) / 1000) : null;
    hud.timer(left !== null && left <= 10 ? `Plays for you in ${Math.max(0, left)} s` : '');
    lineup.forEach((t, i) => {
      if (!t) return;
      t.update(dt);
      const age = time - hopAt;
      if (i === save.seat && hopAt >= 0 && age < 0.5) {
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
  void purse.refresh().then((ok) => {
    if (!ok) return;
    const owned = purse.view!.owned;
    save.outfits = save.outfits.map((o) => dress(o, owned));
    if (!owns(owned, `table:${save.table}`)) save.table = 'oak';
    store(save);
    menu.setWallet(purse.view);
    if (!game) showLineup();
  });

  // A link with a room code: straight back in if this browser has a seat there, otherwise ready to join.
  const linked = parseCode(query.get('room') ?? ''), mine = savedRoom();
  if (linked) {
    menu.prefill(linked);
    if (mine?.code === linked) join(linked);
  } else if (mine) {
    const b = document.querySelector<HTMLButtonElement>('#rejoin')!;
    b.textContent = `Go back to room ${mine.code}`;
    b.hidden = false;
    b.onclick = () => { b.hidden = true; join(mine.code); };
  }

  if (query.has('test')) Object.assign(window, { wingmates: { stage, clock, query, hud, menu, purse, sounds, get game() { return game; }, get net() { return net; }, start: startLocal } });
  if (auto && query.has('go')) void startLocal();
}

/** Where a plane would come to rest. */
function landing(state: GameState, seat: Seat, plane: number): number {
  return applyMove(state, plane).state.planes[seat]![plane]!;
}

boot().catch((e: unknown) => {
  console.error(e);
  fail('The 3D table could not start. Try a current Chrome, Edge, Safari or Firefox with hardware acceleration on.');
});
