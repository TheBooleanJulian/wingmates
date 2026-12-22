// The 2D layer: menu, player chips, controls and results. Knows nothing about Three.js.
import {
  HOME, applyMove, type Difficulty, type GameEvent, type GameState, type Seat,
} from '../../engine/index.ts';
import { COLOURS, HATS, ROSTER, WINGS, nameOf, type Hat, type Wings } from './roster.ts';
import type { Save } from './save.ts';
import { wordmark } from './wordmark.ts';

const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
const LEVELS: Record<Difficulty, string> = { easy: 'Easy', normal: 'Normal', hard: 'Hard' };
const PLACES = ['1st', '2nd', '3rd', '4th'];

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
}

export function setScreen(name: 'loading' | 'menu' | 'game'): void {
  document.body.dataset.screen = name;
  $('#menu').hidden = name !== 'menu';
  $('#hud').hidden = name !== 'game';
}

export function fail(message: string): void {
  setScreen('loading');
  $('#loading').textContent = message;
}

export class Menu {
  private readonly save: Save;
  private readonly changed: () => void;

  constructor(save: Save, changed: () => void, start: () => void) {
    this.save = save;
    this.changed = changed;
    $('#menu h1').innerHTML = wordmark();
    $('#version').textContent = __VERSION__;
    $('#start').onclick = start;
    this.draw();
  }

  pick(seat: Seat): void {
    this.save.seat = seat;
    this.draw();
    this.changed();
  }

  private group<V extends string | number>(id: string, items: { value: V; label: string; colour?: string; tint?: string }[], now: V, set: (v: V) => void): void {
    $(`${id} .options`).replaceChildren(...items.map((it) => {
      const input = el('input', { type: 'radio', name: id, checked: it.value === now });
      input.onchange = () => { set(it.value); this.changed(); };
      const label = el('label', {}, input);
      if (it.tint) label.style.setProperty('--tint', it.tint);
      if (it.colour) {
        const dot = el('span', { className: 'swatch' });
        dot.style.setProperty('--c', it.colour);
        label.append(dot);
      }
      label.append(it.label);
      return label;
    }));
  }

  private draw(): void {
    const { save } = this;
    const c = COLOURS[save.seat]!;
    for (const [k, v] of [['--seat', c.main], ['--seat-deep', c.deep], ['--seat-tint', c.tint]] as const) $('#menu').style.setProperty(k, v);
    this.group('#pick-seat', ROSTER.map((r, i) => ({ value: i as Seat, label: r.name, tint: COLOURS[i]!.tint })), save.seat, (v) => {
      save.seat = v;
      this.drawOutfit();
      for (const [k, x] of [['--seat', 'main'], ['--seat-deep', 'deep'], ['--seat-tint', 'tint']] as const) $('#menu').style.setProperty(k, COLOURS[v]![x]);
    });
    this.group('#pick-opponents', ([1, 2, 3] as const).map((n) => ({ value: n, label: String(n) })), save.opponents, (v) => { save.opponents = v; });
    this.group('#pick-level', (Object.keys(LEVELS) as Difficulty[]).map((k) => ({ value: k, label: LEVELS[k] })), save.level, (v) => { save.level = v; });
    this.drawOutfit();
  }

  private drawOutfit(): void {
    const outfit = this.save.outfits[this.save.seat]!;
    this.group('#pick-hat', (Object.keys(HATS) as Hat[]).map((k) => ({ value: k, label: HATS[k] })), outfit.hat, (v) => { outfit.hat = v; });
    this.group('#pick-wings', (Object.keys(WINGS) as Wings[]).map((k) => ({ value: k, label: WINGS[k].name, colour: WINGS[k].colour })), outfit.wings, (v) => { outfit.wings = v; });
  }
}

/** What a move would do, in a word or two. */
function outcome(state: GameState, plane: number): string {
  const { events } = applyMove(state, plane);
  const has = (t: GameEvent['type']) => events.some((e) => e.type === t);
  if (has('launched')) return 'Launch';
  if (has('home')) return 'Home!';
  const parts = [has('flew') ? 'Shortcut' : has('jumped') ? 'Jump' : '', has('captured') ? 'Bonk' : ''].filter(Boolean);
  if (parts.length) return parts.join(' + ');
  return events.some((e) => e.type === 'moved' && e.path.includes(HOME)) ? 'Bounce back' : `Move ${state.die}`;
}

export class Hud {
  private humans: Seat[] = [];

  begin(seats: Seat[], humans: Seat[], level: Difficulty): void {
    this.humans = humans;
    $('#players').replaceChildren(...seats.map((s) => {
      const chip = el('li', { className: 'chip' }, el('b', { textContent: nameOf(s) }), el('small', { textContent: humans.includes(s) ? 'You' : `${LEVELS[level]} bot` }));
      chip.dataset.seat = String(s);
      chip.style.setProperty('--seat', COLOURS[s]!.main);
      chip.style.setProperty('--seat-deep', COLOURS[s]!.deep);
      chip.append(el('div', { className: 'planes' }, ...[0, 1, 2, 3].map(() => el('i'))));
      return chip;
    }));
    this.status('');
    this.actions();
  }

  turn(seat: Seat): void {
    document.querySelectorAll<HTMLElement>('.chip').forEach((c) => c.classList.toggle('active', c.dataset.seat === String(seat)));
  }

  progress(state: GameState): void {
    for (const s of state.seats) {
      const steps = state.planes[s]!;
      const bar = $(`.chip[data-seat="${s}"] .planes`);
      bar.title = `${steps.filter((p) => p === HOME).length} of 4 home`;
      steps.forEach((p, i) => (bar.children[i] as HTMLElement).style.setProperty('--done', `${p < 0 ? 0 : 8 + (92 * p) / HOME}%`));
    }
  }

  status(text: string): void {
    $('#status').textContent = text;
  }

  say(e: GameEvent): void {
    const you = 'seat' in e && this.humans.includes(e.seat);
    const who = 'seat' in e ? (you ? 'You' : nameOf(e.seat)) : '';
    const v = (mine: string, theirs: string) => `${who} ${you ? mine : theirs}`;
    switch (e.type) {
      case 'rolled': return this.status(`${v('rolled', 'rolled')} a ${e.value}.`);
      case 'noMove': return this.status(`${v('have', 'has')} no move. A 6 launches a plane.`);
      case 'forfeited': return this.status(`Third 6 in a row! ${v('lose', 'loses')} the turn.`);
      case 'launched': return this.status(`${v('launch', 'launches')} a plane.`);
      case 'jumped': return this.status(`${v('jump', 'jumps')} ahead.`);
      case 'flew': return this.status(`${v('take', 'takes')} the shortcut.`);
      case 'captured': {
        const name = (s: Seat, me: string) => (this.humans.includes(s) ? me : nameOf(s));
        return this.status(`Bonk! ${name(e.by.seat, 'You')} sent ${name(e.victim.seat, 'you')} back to the hangar.`);
      }
      case 'home': return this.status(`${v('bring', 'brings')} a plane home.`);
      case 'finished': return this.status(`${v('have', 'has')} all four planes home!`);
    }
  }

  private actions(...buttons: HTMLElement[]): void {
    $('#actions').replaceChildren(...buttons);
  }

  /** Resolves when the player rolls; `trigger` lets the 3D die do it too. */
  askRoll(again: boolean, trigger: (roll: () => void) => void): Promise<void> {
    return new Promise((done) => {
      const roll = () => { trigger(() => {}); this.actions(); done(); };
      const b = el('button', { className: 'primary', textContent: 'Roll' });
      b.onclick = roll;
      this.status(again ? 'A 6! Roll again.' : 'Your turn. Roll the die.');
      this.actions(b);
      b.focus({ preventScroll: true });
      trigger(roll);
    });
  }

  askMove(state: GameState, moves: number[], hover: (plane: number | null) => void, trigger: (choose: (plane: number) => void) => void): Promise<number> {
    return new Promise((done) => {
      const choose = (plane: number) => {
        if (!moves.includes(plane)) return;
        trigger(() => {});
        hover(null);
        this.actions();
        this.status(`You rolled a ${state.die}.`);
        done(plane);
      };
      const own = state.planes[state.turn]!;
      // Planes in the same spot are the same choice, so offer it once.
      const distinct = moves.filter((m, i) => moves.findIndex((o) => own[o] === own[m]) === i);
      this.status(`You rolled a ${state.die}. Pick a plane.`);
      this.actions(...distinct.map((m) => {
        const b = el('button', {}, outcome(state, m), el('kbd', { textContent: String(m + 1) }));
        b.setAttribute('aria-label', `Plane ${m + 1}: ${outcome(state, m)}`);
        b.onclick = () => choose(m);
        b.onpointerenter = b.onfocus = () => hover(m);
        b.onpointerleave = b.onblur = () => hover(null);
        return b;
      }));
      trigger(choose);
    });
  }

  results(state: GameState, again: () => void, menu: () => void): void {
    const d = $<HTMLDialogElement>('#results');
    const [first] = state.placements;
    d.querySelector('h2')!.textContent = this.humans.includes(first!) ? 'You win!' : `${nameOf(first!)} wins!`;
    d.querySelector('ol')!.replaceChildren(...state.placements.map((s, i) => {
      const li = el('li', {}, `${nameOf(s)}${this.humans.includes(s) ? ' (you)' : ''} `, el('small', { textContent: `${state.planes[s]!.filter((p) => p === HOME).length} of 4 home` }));
      li.title = PLACES[i]!;
      return li;
    }));
    const close = (then: () => void) => () => { d.close(); then(); };
    $('#again').onclick = close(again);
    $('#back').onclick = close(menu);
    d.oncancel = menu;
    d.showModal();
  }

  onQuit(fn: () => void): void {
    $('#quit').onclick = fn;
  }
}
