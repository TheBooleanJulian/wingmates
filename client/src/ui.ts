// The 2D layer: menu, player chips, controls and results. Knows nothing about Three.js.
import {
  HOME, applyMove, type Difficulty, type GameEvent, type GameState, type Seat,
} from '../../engine/index.ts';
import { COLOURS, HATS, ROSTER, WINGS, nameOf, type Hat, type Wings } from './roster.ts';
import type { Save } from './save.ts';
import { parseCode, type RoomView } from '../../shared/protocol.ts';
import { wordmark } from './wordmark.ts';

const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
export const LEVELS: Record<Difficulty, string> = { easy: 'Easy', normal: 'Normal', hard: 'Hard' };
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

export interface MenuEvents {
  /** A choice changed; it's already in the save. */
  changed(): void;
  startLocal(): void;
  /** null opens a new room. */
  join(code: string | null): void;
  startRoom(): void;
  leave(): void;
  /** The host changed the bots. */
  table(bots: number, level: Difficulty): void;
}

const show = (sel: string, on: boolean) => { $(sel).hidden = !on; };

export class Menu {
  private room: { view: RoomView; you: Seat } | null = null;
  private busy = false;
  /** Set when the page was opened from an invite link. */
  private invited: string | null = null;
  private readonly save: Save;
  private readonly on: MenuEvents;

  constructor(save: Save, on: MenuEvents) {
    this.save = save;
    this.on = on;
    $('#menu h1').innerHTML = wordmark();
    $('#version').textContent = __VERSION__;
    const name = $<HTMLInputElement>('#name'), code = $<HTMLInputElement>('#code');
    name.value = save.name;
    name.oninput = () => { save.name = name.value; on.changed(); };
    $<HTMLFormElement>('#join').onsubmit = (e) => {
      e.preventDefault();
      const c = parseCode(code.value);
      if (c) on.join(c); else this.note('A room code has 6 letters and numbers, like K7MPX4.');
    };
    $('#start').onclick = () => (this.room ? on.startRoom() : save.mode === 'online' ? on.join(this.invited) : on.startLocal());
    $('#new-room').onclick = () => { this.invited = null; this.note(); this.draw(); };
    $('#leave').onclick = () => on.leave();
    $('#invite').onclick = () => void this.invite();
    this.draw();
  }

  pick(seat: Seat): void {
    if (this.room?.view.players.some((p) => p.seat === seat)) return;
    this.save.seat = seat;
    this.draw();
    this.on.changed();
  }

  note(text = ''): void {
    $('#note').textContent = text;
    show('#note', text !== '');
  }

  /** Waiting for the server. */
  connecting(on: boolean): void {
    this.busy = on;
    this.note(on ? 'Connecting…' : '');
    this.draw();
  }

  setRoom(room: { view: RoomView; you: Seat } | null): void {
    this.room = room;
    this.busy = false;
    this.draw();
  }

  prefill(code: string): void {
    this.save.mode = 'online';
    this.invited = code;
    this.draw();
  }

  private async invite(): Promise<void> {
    const url = new URL(location.pathname, location.origin);
    url.searchParams.set('room', this.room!.view.code);
    const b = $('#invite');
    try {
      if ('share' in navigator && matchMedia('(pointer: coarse)').matches) return await navigator.share({ title: 'Wingmates', text: 'Play Wingmates with me', url: url.href });
      await navigator.clipboard.writeText(url.href);
      b.textContent = 'Link copied';
      setTimeout(() => { b.textContent = 'Copy invite link'; }, 2000);
    } catch (e) {
      if ((e as Error).name !== 'AbortError') this.note(`Couldn't copy the link. Tell your friends the code instead.`);
    }
  }

  private group<V extends string | number>(id: string, items: { value: V; label: string; colour?: string; tint?: string; off?: boolean }[], now: V, set: (v: V) => void): void {
    $(`${id} .options`).replaceChildren(...items.map((it) => {
      const input = el('input', { type: 'radio', name: id, value: String(it.value), checked: it.value === now, disabled: !!it.off });
      input.onchange = () => { set(it.value); this.on.changed(); };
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
    const { save, room } = this;
    // Redrawing replaces the options, so put the keyboard focus back where it was.
    const focus = document.activeElement instanceof HTMLInputElement && document.activeElement.type === 'radio' ? document.activeElement : null;
    const online = !room && save.mode === 'online';
    const hosting = !!room && room.view.host === room.you;
    show('#pick-mode', !room);
    show('#room', !!room);
    show('#leave', !!room);
    show('#online', online);
    show('#join', !this.invited);
    show('#new-room', !!this.invited);
    if (room) this.invited = null;
    show('#pick-opponents', !room && !online);
    show('#pick-bots', hosting);
    show('#pick-level', hosting ? room.view.bots > 0 : !room && !online);

    this.tint(save.seat);
    this.group('#pick-mode', [{ value: 'solo', label: 'Play bots' }, { value: 'online', label: 'Play online' }], save.mode, (v) => { save.mode = v as Save['mode']; this.note(); this.draw(); });
    const taken = (s: Seat) => !!room?.view.players.some((p) => p.seat === s && s !== room.you);
    this.group('#pick-seat', ROSTER.map((r, i) => ({ value: i as Seat, label: r.name, tint: COLOURS[i]!.tint, off: taken(i as Seat) })), save.seat, (v) => {
      save.seat = v;
      this.drawOutfit();
      this.tint(v);
    });
    const levels = (Object.keys(LEVELS) as Difficulty[]).map((k) => ({ value: k, label: LEVELS[k] }));
    if (room) {
      const { view } = room;
      this.group('#pick-bots', [0, 1, 2, 3].map((n) => ({ value: n, label: n ? String(n) : 'None', off: n > 4 - view.players.length })), view.bots, (n) => this.on.table(n, view.level));
      this.group('#pick-level', levels, view.level, (v) => this.on.table(view.bots, v));
      this.drawPeople(view, room.you);
    } else {
      this.group('#pick-opponents', ([1, 2, 3] as const).map((n) => ({ value: n, label: String(n) })), save.opponents, (v) => { save.opponents = v; });
      this.group('#pick-level', levels, save.level, (v) => { save.level = v; });
    }
    this.drawOutfit();

    const start = $<HTMLButtonElement>('#start');
    const host = room?.view.players.find((p) => p.seat === room.view.host);
    const enough = !room || room.view.players.length + room.view.bots >= 2;
    start.textContent = !room ? (!online ? 'Start game' : this.invited ? `Join room ${this.invited}` : 'Create a room')
      : room.view.phase === 'playing' ? 'Joining the game…'
        : !hosting ? `Waiting for ${host?.name ?? 'the host'} to start` : enough ? 'Start game' : 'Invite a friend or add a bot';
    start.disabled = this.busy || (!!room && (!hosting || !enough || room.view.phase === 'playing'));
    if (focus) document.querySelector<HTMLInputElement>(`input[name="${focus.name}"][value="${focus.value}"]`)?.focus({ preventScroll: true });
  }

  private drawPeople(view: RoomView, you: Seat): void {
    $('#room-code').textContent = view.code;
    const row = (colour: string, name: string, about: string) => {
      const dot = el('span', { className: 'swatch' });
      dot.style.setProperty('--c', colour);
      return el('li', {}, dot, el('b', { textContent: name }), el('small', { textContent: about }));
    };
    $('#people').replaceChildren(
      ...view.players.map((p) => row(COLOURS[p.seat]!.main, p.name, [nameOf(p.seat), p.seat === you && 'you', p.seat === view.host && 'host', !p.here && 'away'].filter(Boolean).join(', '))),
      ...(view.bots ? [row('#ddcfb8', `${view.bots} ${view.bots > 1 ? 'bots' : 'bot'}`, LEVELS[view.level])] : []),
    );
  }

  private tint(seat: Seat): void {
    for (const [k, v] of [['--seat', 'main'], ['--seat-deep', 'deep'], ['--seat-tint', 'tint']] as const) $('#menu').style.setProperty(k, COLOURS[seat]![v]);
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
  private me: Seat | null = null;
  private labels: string[] = [];

  /** `labels` say who plays each seat: "You", "Ana", "Normal bot". */
  begin(seats: Seat[], me: Seat | null, labels: string[]): void {
    this.me = me;
    this.labels = labels;
    $('#players').replaceChildren(...seats.map((s) => {
      const chip = el('li', { className: 'chip' }, el('b', { textContent: nameOf(s) }), el('small', { textContent: labels[s]! }));
      chip.dataset.seat = String(s);
      chip.style.setProperty('--seat', COLOURS[s]!.main);
      chip.style.setProperty('--seat-deep', COLOURS[s]!.deep);
      chip.append(el('div', { className: 'planes' }, ...[0, 1, 2, 3].map(() => el('i'))));
      return chip;
    }));
    this.status('');
    this.actions();
  }

  /** The strip between the upper and lower player cards. */
  gap(): { top: number; bottom: number } {
    const gap = { top: 0, bottom: innerHeight };
    document.querySelectorAll('.chip').forEach((c) => {
      const r = c.getBoundingClientRect();
      if (r.top < innerHeight / 3) gap.top = Math.max(gap.top, r.bottom); else gap.bottom = Math.min(gap.bottom, r.top);
    });
    return gap;
  }

  label(seat: Seat, text: string): void {
    this.labels[seat] = text;
    const small = document.querySelector(`.chip[data-seat="${seat}"] small`);
    if (small) small.textContent = text;
  }

  /** The "plays for you" warning; called every frame, so only touch the page when it changes. */
  timer(text: string): void {
    const t = $('#timer');
    if (t.textContent === text) return;
    t.textContent = text;
    t.hidden = !text;
  }

  link(up: boolean): void {
    show('#link', !up);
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
    const you = 'seat' in e && e.seat === this.me;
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
        const name = (s: Seat, me: string) => (s === this.me ? me : nameOf(s));
        return this.status(`Bonk! ${name(e.by.seat, 'You')} sent ${name(e.victim.seat, 'you')} back to the hangar.`);
      }
      case 'home': return this.status(`${v('bring', 'brings')} a plane home.`);
      case 'finished': return this.status(`${v('have', 'has')} all four planes home!`);
    }
  }

  private actions(...buttons: HTMLElement[]): void {
    $('#actions').replaceChildren(...buttons);
  }

  /** The server moved on without an answer. */
  cancel(): void {
    this.actions();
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

  results(state: GameState, again: { label: string; go: () => void }, menu: { label: string; go: () => void }): void {
    const d = $<HTMLDialogElement>('#results');
    const [first] = state.placements;
    d.querySelector('h2')!.textContent = first === this.me ? 'You win!' : `${nameOf(first!)} wins!`;
    d.querySelector('ol')!.replaceChildren(...state.placements.map((s, i) => {
      const li = el('li', {}, `${nameOf(s)} (${s === this.me ? 'you' : this.labels[s]}) `, el('small', { textContent: `${state.planes[s]!.filter((p) => p === HOME).length} of 4 home` }));
      li.title = PLACES[i]!;
      return li;
    }));
    const close = (then: () => void) => () => { d.close(); then(); };
    for (const [id, b] of [['#again', again], ['#back', menu]] as const) {
      $(id).textContent = b.label;
      $(id).onclick = close(b.go);
    }
    d.oncancel = again.label === 'Play again' ? menu.go : again.go;
    d.showModal();
  }

  /** Something else is about to take over the screen. */
  closeDialogs(): void {
    document.querySelectorAll<HTMLDialogElement>('dialog[open]').forEach((d) => d.close());
  }

  confirmLeave(leave: () => void): void {
    const d = $<HTMLDialogElement>('#confirm');
    $('#stay').onclick = () => d.close();
    $('#go').onclick = () => { d.close(); leave(); };
    d.showModal();
  }

  onQuit(fn: () => void): void {
    $('#quit').onclick = fn;
  }
}
