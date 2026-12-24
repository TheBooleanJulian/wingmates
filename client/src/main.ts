import * as THREE from 'three';
import {
  HOME, applyMove, chooseMove, createGame, legalMoves, nextDie, seedRng, stepPoint, type GameState, type Seat,
} from '../../engine/index.ts';
import { parseCode, type RoomView } from '../../shared/protocol.ts';
import { ONLINE, T } from '../../shared/timing.ts';
import { Clock } from './clock.ts';
import { newTally, tallies, tallyUp } from '../../shared/goals.ts';
import { Director, type Decision } from './director.ts';
import { Net, savedRoom } from './net.ts';
import { BARE_TABLE, CATALOGUE, dress, owns, type Outfit, type Paid, type Table } from '../../shared/shop.ts';
import { Purse } from './purse.ts';
import { Sounds } from './sound.ts';
import { load, store } from './save.ts';
import { Die, Stage, world } from './stage.ts';
import { ToyBox, type Toy } from './toys.ts';
import { Hud, Menu, fail, nameIn, payText, setScreen } from './ui.ts';
import { LANGS, isLang, speak, w, type Lang, type Words } from './lang/index.ts';
import { isLocalGame, paidGame, type LocalGame } from './localgame.ts';
import { still } from './motion.ts';
import { wordmark } from './wordmark.ts';

// Test hooks: ?auto plays your seat with a bot, ?speed=20 hurries, ?seed=39 fixes the dice (local games only).
const query = new URLSearchParams(location.search);
const auto = query.has('auto');
const newSeed = () => (query.has('seed') ? Number(query.get('seed')) >>> 0 : crypto.getRandomValues(new Uint32Array(1))[0]!);

const canvas = document.querySelector<HTMLCanvasElement>('#view')!;
const base = import.meta.env.BASE_URL;

let shell: TBJShellInstance<LocalGame>;

async function boot(): Promise<void> {
  const save = load(), asked = query.get('lang'); // ?lang=zh-Hant opens the game in that language
  if (isLang(asked)) save.lang = asked;
  speak(save.lang);
  const [version, hash] = __VERSION__.slice(1, -1).split(' (');
  // Main menu, settings, news, pause, saves, tutorial and credits: the same in every TBJ game. See docs/shell.md.
  shell = TBJShell.create<LocalGame>({
    id: 'wingmates', title: 'Wingmates', version: version!, ...(hash ? { hash } : {}), logo: wordmark, tagline: () => document.querySelector('.lede p')!.textContent!, panelClass: 'patch',
    lang: save.lang, languages: Object.entries(LANGS).map(([k, l]) => [k, l.own]), onLanguage: (lang) => { menu.language(lang as Lang); store(save); drawRejoin(); showSound(); },
    defaults: { muted: save.sound === 'off', music: save.sound === 'effects' ? 0 : 100, master: 100, sfx: 100 }, // silent until asked, like before
    news: `${base}news.json`, repo: 'TheBooleanJulian/wingmates',
    controls: () => [{ id: 'roll', label: w().controls.roll, keys: ['Space'] }, ...[1, 2, 3, 4].map((n) => ({ id: `plane${n}`, label: w().controls.plane(n), keys: [`Digit${n}`, `Numpad${n}`] }))],
    onMenu: () => { clearTable(); setScreen('title'); },
    play: () => toMenu(),
    continue: () => {
      const room = savedRoom(), last = shell.saves.latest();
      if (room) return { label: w().goBack(room.code), run: () => { toMenu(); join(room.code); } };
      return last && { label: (last.summary.title as Record<Lang, string>)[save.lang], run: () => void startLocal(last.slot, last.data) };
    },
    pause: {
      can: () => !!game, live: () => !!net, stop: () => { paused = true; }, go: () => { paused = false; },
      restart: () => void startLocal(slot),
      quit: () => { if (net) hud.confirmLeave(quitRoom); else toTitle(); },
    },
    saves: {
      slots: 3, valid: isLocalGame, load: (n, data) => void startLocal(n, data), indicator: document.querySelector<HTMLElement>('#saved')!,
      places: () => [{ name: w().wallet, where: purse.view ? 'cloud' : 'offline', note: w().walletNote }, { name: w().rooms, where: 'cloud', note: w().roomsNote }],
    },
    tutorial: () => ['', '#controls', '', '#tools'].map((target, i) => ({ title: w().coach[i]![0], text: w().coach[i]![1], target })),
    intro: () => w().story.map((text, i) => ({ text, image: `${base}story/${i + 1}.jpg` })),
    credits: () => [...document.querySelector('#credits-text')!.children].map((e) => e.cloneNode(true)),
  });
  THREE.DefaultLoadingManager.onProgress = (_, done, all) => shell.progress(done / all);
  const stage = new Stage(canvas), box = new ToyBox(), clock = new Clock(), hud = new Hud(), purse = new Purse(), sounds = new Sounds({ music: 0, effects: 0 });
  const speed = Number(query.get('speed')) || 1;
  clock.speed = speed;
  await Promise.all([stage.load(base), box.load(`${base}toys.glb`)]);

  let game: Director | null = null;
  let net: Net | null = null;
  /** A game against bots stands still while the pause menu or the tutorial is open. */
  let paused = false;
  /** Where the game against bots on the table is saved; 0 while it isn't. */
  let slot = 0;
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
    stage.setTable(look.tab === 'table' ? look.table : room?.view.table ?? look.table); // the host's, unless you're choosing your own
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

  const left = savedRoom();
  const drawRejoin = (): void => { if (left) document.querySelector('#rejoin')!.textContent = w().goBack(left.code); };
  const menu = new Menu(save, {
    changed: () => {
      store(save);
      showLineup();
      hopAt = time;
      if (room) net?.send({ t: 'me', name: save.name, seat: save.seat, outfit: save.outfits[save.seat]!, table: save.table });
    },
    trying: () => { showLineup(); hopAt = time; },
    buy: async (item) => {
      const result = await purse.buy(item);
      if (result === 'ok') sounds.play('buttons');
      menu.setWallet(purse.view);
      return result;
    },
    rooms: () => purse.rooms(),
    list: (on) => net?.send({ t: 'list', on }),
    redeem: async (code) => {
      const r = await purse.redeem(code);
      if (r.result === 'ok') sounds.play('buttons');
      menu.setWallet(purse.view);
      return r;
    },
    code: () => purse.code,
    worthKeeping: () => purse.worthKeeping,
    restore: async (text) => {
      const result = await purse.restore(text);
      if (result === 'ok') settleIn();
      return result;
    },
    title: () => toTitle(),
    startLocal: () => void startLocal(),
    queue: () => join({ queue: true }),
    join: (code) => join(code),
    startRoom: () => net?.send({ t: 'start' }),
    leave: () => leaveRoom(),
    table: (bots, level) => net?.send({ t: 'table', bots, level }),
  });
  /** Nobody can wear what this wallet doesn't own. */
  const settleIn = () => {
    const owned = purse.view!.owned;
    save.outfits = save.outfits.map((o) => dress(o, owned));
    if (!owns(owned, `table:${save.table}`)) save.table = BARE_TABLE;
    store(save);
    menu.setWallet(purse.view);
    if (!game) showLineup();
  };
  purse.changed = () => menu.setWallet(purse.view);
  /** Puts the game away and lines up the toys. */
  const clearTable = () => {
    game?.stop();
    game = null;
    clock.clear();
    clock.rush = false;
    clock.speed = speed;
    hud.timer('');
    hud.idle(null);
    hud.emotes(null);
    stage.view = 'menu';
    menu.setWallet(purse.view);
    showLineup();
    onHover = null;
    canvas.style.cursor = '';
    onTap = (x, y) => {
      const hit = nearest(lineup.flatMap((toy, i) => (toy ? [{ i, toy }] : [])), x, y, 0.7);
      if (hit !== null && hit !== save.seat) menu.pick(hit as Seat);
    };
  };
  /** Choosing a game: bots, a room, or anyone. */
  const toMenu = () => {
    shell.hideMenu();
    clearTable();
    setScreen('menu');
  };
  const toTitle = () => { if (shell.bare) toMenu(); else shell.menu(); };
  const quitRoom = () => { leaveRoom(); toTitle(); };
  const toggleSound = () => {
    shell.set(shell.settings.muted || sounds.on ? { muted: !shell.settings.muted } : { master: 100 });
    setTimeout(() => sounds.play('home'), 60); // once the browser has let audio start
  };
  const showSound = (): void => hud.sound(sounds.volume, toggleSound);
  const useSettings = () => {
    sounds.set({ music: shell.level('music'), effects: shell.level('sfx') });
    showSound();
    stage.setQuality(shell.settings.quality);
    hud.keyOf = (plane) => shell.keyName(`plane${plane + 1}`);
    if (game) stage.gap = hud.gap();
  };
  shell.onChange(useSettings);
  useSettings();
  document.addEventListener('click', (e) => { if ((e.target as Element).closest('button:not(.sound), label')) sounds.play('tap'); });
  hud.onQuit(() => shell.pause());

  // ---- asking the player ----
  /** Hurries the move on the table. Taps that are part of a flurry, or left over from pressing Roll, don't count. */
  let tappedAt = -Infinity;
  const skip = () => {
    const now = performance.now(), calm = now - tappedAt > T.noHurry;
    tappedAt = now;
    const since = game?.movingSince ?? null;
    if (since !== null && calm && now - since > T.noHurry) clock.rush = true;
  };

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

  /** What each seat did in the game on the table. The server keeps its own count online. */
  let done = tallies();

  /** Sets the table and plays a game to the end; null if it was stopped. */
  async function play(state: GameState, outfits: Outfit[], table: Table, me: Seat | null, labels: string[], decide: (g: Director) => Promise<Decision>, soFar = tallies()): Promise<GameState | null> {
    game?.stop();
    clock.clear();
    clock.rush = false;
    menu.wardrobe(false);
    clearLineup();
    stage.setTable(table);
    shell.hideMenu();
    hud.closeDialogs();
    hud.paid('');
    hud.begin(state.seats, me, labels);
    setScreen('game');
    stage.gap = hud.gap();
    done = soFar;
    onHover = null;
    onTap = skip;
    const g: Director = new Director(stage, clock, box, {
      turn: (seat) => { hud.turn(seat); if (seat === me) sounds.play('turn'); },
      sound: (name, ms = 0) => sounds.play(name, ms / clock.pace),
      say: (e) => hud.say(e),
      did: (events) => tallyUp(done, events),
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

  /** Plays a new game, or one saved earlier, and keeps it in `into` as it goes. */
  async function startLocal(into = 0, saved?: LocalGame): Promise<void> {
    const keep = into || (shell.bare ? 0 : await shell.saves.free());
    if (keep === null) return; // every slot is full, and none may go
    const seats = [save.seat, ...opponents(save.seat, save.opponents)].sort();
    const me = saved ? saved.me : auto ? null : save.seat, seed = newSeed(), id = saved?.id ?? seed, level = saved?.level ?? save.level, table = saved?.table ?? save.table;
    const any = (kind: keyof Outfit, n: number) => { const all = Object.keys(CATALOGUE[kind]); return all[n % all.length]; };
    const outfits: Outfit[] = saved ? saved.outfits.map((o) => dress(o, 'everything')) : save.outfits.map((o, i) => (i === save.seat ? o : dress({ hat: any('hat', seed + i * 3), scarf: any('scarf', (seed >>> 5) + i), wings: any('wings', (seed >>> 3) + i), plane: any('plane', (seed >>> 7) + i), die: any('die', (seed >>> 9) + i * 3) }, 'everything')));
    if (paidGame.get() !== id) { purse.soloStart(); paidGame.set(id); }
    const labels = [0, 1, 2, 3].map((s) => (s === me ? w().you : w().bot(w().levels[level])));
    let dice = saved?.dice ?? seedRng(seed), mind = saved?.mind ?? seedRng(seed ^ 0x5bd1e995);
    let taught = shell.bare;

    slot = keep;
    const end = await play(saved?.state ?? createGame(seats, {}, seats[seed % seats.length]), outfits, table, me, labels, async (g) => {
      if (keep && me !== null) {
        const bots = g.state.seats.length - 1, home = g.state.planes[me]!.filter((p) => p === HOME).length, each = (say: (l: Words) => string) => Object.fromEntries(Object.entries(LANGS).map(([k, l]) => [k, say(l)])) as { en: string };
        shell.saves.write(keep, { id, state: g.state, dice, mind, me, level, outfits, table, done }, { title: each((l) => l.savedGame(l.toys[me], bots, l.levels[level])), detail: each((l) => l.savedHome(home)) });
      }
      const mine = g.state.turn === me;
      if (g.state.phase === 'roll') {
        if (mine) {
          const rolled = askRoll(g);
          if (!taught) { // your first turn ever
            taught = paused = true;
            await shell.coach();
            paused = false;
          }
          await rolled;
        } else await clock.wait(T.botPause);
        let value: number;
        [value, dice] = nextDie(dice);
        return { roll: value };
      }
      const moves = legalMoves(g.state, g.state.die!);
      let plane = moves[0]!;
      if (!mine) {
        [plane, mind] = chooseMove(g.state, level, mind);
        await clock.wait(T.botPause);
      } else if (moves.length > 1) plane = await askMove(g, moves);
      else await clock.wait(T.onlyMovePause);
      return { plane };
    }, saved?.done.map((t) => ({ ...newTally(), ...t })));
    if (!end) return;
    slot = 0;
    paidGame.set(null);
    if (keep) shell.saves.remove(keep);
    hud.results(end, { label: w().playAgain, go: () => void startLocal() }, { label: w().menu, go: toTitle }, toTitle);
    const played = game, paid = me === null ? null : await purse.soloFinish(end.placements.indexOf(me) + 1, done[me] ?? newTally());
    if (game === played) showPay(paid);
  }

  function showPay(paid: Parameters<typeof payText>[0]): void {
    hud.paid(payText(paid), paid && typeof paid === 'object' ? paid.reached : []);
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
    if (!p) return w().bot(w().levels[room?.view.level ?? 'normal']);
    const name = nameIn(room!.view, p.name);
    return seat === room!.you ? w().you : p.here && !p.idle ? name : `${name} (${w().away})`;
  };

  function join(to: ConstructorParameters<typeof Net>[0]): void {
    menu.connecting(true);
    menu.wardrobe(false);
    owedNews = null;
    const n: Net = new Net(to, { name: save.name, seat: save.seat, outfit: save.outfits[save.seat]!, table: save.table, wallet: purse.key }, {
      room: (view, you) => {
        if (view.open === 'public' && view.phase === 'lobby' && view.startsIn === null && !game) { // back after the end
          leaveRoom();
          return menu.note(w().finished);
        }
        room = { view, you };
        hud.idle(game && personAt(you)?.idle ? () => n.send({ t: 'back' }) : null);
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
      game: (state, outfits, table) => void playOnline(n, state, outfits, table),
      paid: (p) => {
        purse.paid(p);
        if (document.querySelector<HTMLDialogElement>('#results')!.open) showPay(p); else owedNews = p; // the table is still catching up
      },
      emote: (seat, emote) => {
        if (!game) return;
        hud.emote(seat, emote);
        sounds.play('emote');
      },
      link: (up) => hud.link(up),
      lost: (why) => {
        leftRoom();
        menu.note(w().lost[why]);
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

  async function playOnline(n: Net, state: GameState, outfits: Outfit[], table: Table | null): Promise<void> {
    const playing = play(state, outfits, table ?? save.table, n.you, [0, 1, 2, 3].map((s) => labelOf(s as Seat)), async (g) => {
      const d = await n.next(() => {
        clock.speed = speed;
        const { turn, phase, die } = g.state;
        if (turn !== n.you) {
          const p = personAt(turn);
          if (p?.here) hud.status((phase === 'roll' ? w().waitRoll : w().waitMove)(nameIn(room!.view, p.name)));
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
    hud.emotes((emote) => n.send({ t: 'emote', emote }));
    const end = await playing;
    if (!end || net !== n) return;
    hud.idle(null);
    if (room?.view.open === 'public') hud.results(end, { label: w().another, go: () => { leaveRoom(); join({ queue: true }); } }, { label: w().menu, go: quitRoom }, quitRoom);
    else hud.results(end, { label: w().backToRoom, go: toMenu }, { label: w().leave, go: leaveRoom }, toMenu);
    if (owedNews) showPay(owedNews);
    owedNews = null;
  }

  // ---- input ----
  addEventListener('resize', () => { if (game) stage.gap = hud.gap(); });
  canvas.addEventListener('pointerup', (e) => onTap?.(e.clientX, e.clientY));
  canvas.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') onHover?.(e.clientX, e.clientY); });
  addEventListener('keydown', (e) => {
    if (e.code === 'Escape' && document.body.dataset.screen === 'menu' && !net && !e.defaultPrevented && !document.querySelector('dialog[open]')) return toTitle();
    if (e.repeat || !game) return;
    if (e.target instanceof HTMLButtonElement && (e.code === 'Space' || e.code === 'Enter')) return; // that presses the button
    const action = shell.key(e);
    if (!action) return;
    e.preventDefault();
    if (action === 'roll') roll(); else choose(Number(action.slice(-1)) - 1);
  });

  // ---- frame loop ----
  let time = 0, last = performance.now();
  const frame = (now: number) => {
    const dt = Math.min(0.25, (now - last) / 1000);
    last = now;
    time += dt;
    if (!paused || net) clock.update(dt * 1000);
    menu.tick(now);
    game?.tick(now);
    if (!paused || net) game?.toys.flat().forEach((t) => t.update(dt));
    const waitedFor = net?.deadline && net.state && game && !net.waiting && game.movingSince === null && game.state.turn === net.state.turn ? game.state.turn : null;
    hud.clock(waitedFor, waitedFor === null ? 0 : (net!.deadline! - now) / ONLINE.turn);
    const secs = net?.deadline && game && game.state.turn === net.you && !net.waiting ? Math.ceil((net.deadline - now) / 1000) : null;
    hud.timer(secs !== null && secs <= 10 ? w().playsForYou(Math.max(0, secs)) : '');
    const tab = game ? null : menu.look().tab, turning = tab === 'plane' || tab === 'wings'; // so you can see it from behind too
    lineup.forEach((t, i) => {
      if (!t) return;
      t.update(dt);
      const rest = -0.12 * (i - 1.5);
      if (turning && i === save.seat) t.root.rotation.y += still.matches ? 0 : dt * 0.9; else t.root.rotation.y = rest;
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
    if (ok) settleIn();
  });

  // A link with a room code: straight back in if this browser has a seat there, otherwise ready to join.
  const linked = parseCode(query.get('room') ?? ''), mine = left;
  if (linked) {
    menu.prefill(linked);
    if (mine?.code === linked) join(linked);
  } else if (mine) {
    const b = document.querySelector<HTMLButtonElement>('#rejoin')!;
    drawRejoin();
    b.hidden = false;
    b.onclick = () => { b.hidden = true; join(mine.code); };
  }
  void shell.start({ menu: !linked }); // an invite goes straight to the room

  if (query.has('test')) Object.assign(window, { wingmates: { w, save, stage, clock, query, hud, menu, purse, sounds, shell, get game() { return game; }, get net() { return net; }, start: startLocal } });
  if (auto && query.has('go')) void startLocal();
}

/** Where a plane would come to rest. */
function landing(state: GameState, seat: Seat, plane: number): number {
  return applyMove(state, plane).state.planes[seat]![plane]!;
}

boot().catch((e: unknown) => {
  console.error(e);
  shell?.fail();
  fail(w().no3d);
});
