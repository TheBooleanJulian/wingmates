// The 2D layer: menu, player chips, controls and results. Knows nothing about Three.js.
import {
  HOME, applyMove, type Difficulty, type GameEvent, type GameState, type Seat,
} from '../../engine/index.ts';
import {
  CATALOGUE, costOf, featured, isGift, owns, priceOf, type ItemId, type Kind, type Outfit, type Paid, type Table, type WalletView,
} from '../../shared/shop.ts';
import { COLOURS, SLOTS, nameOf, swatchOf } from './roster.ts';
import { LANGS, givenName, nameOfItem, speak, w, type Lang, type Who } from './lang/index.ts';
import type { Save } from './save.ts';
import { BADGES, QUESTS, questsOn, type BadgeId, type Goal, type Reached } from '../../shared/goals.ts';
import { EMOTES, parseCode, type Emote, type OpenRoom, type RoomView } from '../../shared/protocol.ts';
import { face } from './emotes.ts';
import type { Volume } from './sound.ts';
import { fromSaveCode } from '../../shared/savecode.ts';
import { wordmark } from './wordmark.ts';

const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
const LEVELS: Difficulty[] = ['easy', 'normal', 'hard'];
/** Written the way the current language writes numbers. */
const num = (n: number) => n.toLocaleString(w().numbers);
/** A player's name; the ones given to strangers are translated. */
export const nameIn = (view: RoomView, name: string): string => (view.given ? givenName(name) : name);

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
  /** Trying something on, or taking it off again. */
  trying(): void;
  buy(item: ItemId): Promise<'ok' | 'owned' | 'poor' | 'unknown' | 'unreachable'>;
  redeem(code: string): Promise<{ result: 'ok' | 'used' | 'unknown' | 'unreachable'; added: number }>;
  /** The save code of this browser's Buttons. */
  code(): string;
  /** Would switching to another save lose something? */
  worthKeeping(): boolean;
  restore(code: string): Promise<'ok' | 'same' | 'bad' | 'unreachable'>;
  /** The language changed. */
  spoken(): void;
  startLocal(): void;
  /** Enter the next public game. */
  queue(): void;
  /** null opens a new room. */
  join(code: string | null): void;
  /** The rooms anyone may join; null if they can't be fetched. */
  rooms(): Promise<OpenRoom[] | null>;
  /** The host opens or closes the room. */
  list(on: boolean): void;
  startRoom(): void;
  leave(): void;
  /** The host changed the bots. */
  table(bots: number, level: Difficulty): void;
}

/** Opens a yes-or-no dialog; Escape is no. */
function ask(sel: string): Promise<boolean> {
  const d = $<HTMLDialogElement>(sel);
  return new Promise((done) => {
    d.returnValue = '';
    d.onclose = () => done(d.returnValue === 'yes');
    d.showModal();
  });
}

const show = (sel: string, on: boolean) => { $(sel).hidden = !on; };
const amount = (n: number) => w().buttons(num(n), n);

/** What a finished game paid, in words. Empty when there's nothing to say. */
export function payText(p: Paid | 'too-short' | 'enough-today' | null): string {
  if (p === null) return '';
  if (p === 'too-short') return w().tooShort;
  if (p === 'enough-today') return w().enoughToday;
  return w().paid(amount(p.pay + p.firstWin), num(p.buttons), p.firstWin > 0);
}

/** "Quest done: Bonk 3 toys +50" */
const reachedText = (r: Reached): string => (r.kind === 'quest' ? w().questDone(goalText(QUESTS[r.id]), num(r.pay)) : w().badgeDone(w().badges[r.id], num(r.pay)));
const goalText = (g: Goal): string => w().goals[g.count](g.n);

/** "Cocoa wings" where "Cocoa" alone wouldn't say what it is. */
const fullName = (id: ItemId): string => w().full(id.split(':')[0] as Kind, nameOfItem(w(), id));

const ROOMS_EVERY = 6000;
type Tab = 'week' | Kind;
const TABS: Tab[] = ['week', 'hat', 'scarf', 'wings', 'plane', 'die', 'table'];

export class Menu {
  private room: { view: RoomView; you: Seat } | null = null;
  private busy = false;
  /** Set when the page was opened from an invite link. */
  private invited: string | null = null;
  private wallet: WalletView | null = null;
  private dressing = false;
  private tab: Tab = 'week';
  /** Picked in the wardrobe but not owned: worn by the toy on show only. */
  private trial: ItemId | null = null;
  /** performance.now() when a public game starts. */
  private startsAt: number | null = null;
  /** The list of open rooms, and when to ask for it again. */
  private rooms: OpenRoom[] | null = [];
  private askAgain = 0;
  private readonly save: Save;
  private readonly on: MenuEvents;

  constructor(save: Save, on: MenuEvents) {
    this.save = save;
    this.on = on;
    $('#menu h1').innerHTML = wordmark();
    $('#version').textContent = __VERSION__;
    const lang = $<HTMLSelectElement>('#lang');
    lang.replaceChildren(...Object.entries(LANGS).map(([k, l]) => el('option', { value: k, textContent: l.own, lang: l.tag })));
    lang.value = save.lang;
    lang.onchange = () => {
      speak(save.lang = lang.value as Lang);
      this.note();
      this.shopNote();
      this.draw();
      on.spoken();
    };
    speak(save.lang);
    const name = $<HTMLInputElement>('#name'), code = $<HTMLInputElement>('#code');
    name.value = save.name;
    name.oninput = () => { save.name = name.value; on.changed(); };
    $<HTMLFormElement>('#join').onsubmit = (e) => {
      e.preventDefault();
      const c = parseCode(code.value);
      if (c) on.join(c); else this.note(w().badCode);
    };
    $('#start').onclick = () => (this.room ? on.startRoom() : save.mode !== 'online' ? on.startLocal() : this.invited ? on.join(this.invited) : on.queue());
    $('#create').onclick = () => on.join(null);
    $('#dress').onclick = () => this.wardrobe(!this.dressing);
    $('#buy').onclick = () => void this.buy();
    $<HTMLFormElement>('#redeem').onsubmit = (e) => { e.preventDefault(); void this.redeem(); };
    $('#show-code').onclick = () => void this.showCode();
    $<HTMLFormElement>('#restore').onsubmit = (e) => { e.preventDefault(); void this.restore(); };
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

  /** The look to show: what's worn, plus anything being tried on. */
  look(): { outfit: Outfit; table: Table; tab: Tab | null } {
    const outfit = { ...this.save.outfits[this.save.seat]! }, look = { outfit, table: this.save.table, tab: this.dressing ? this.tab : null };
    if (this.trial) {
      const [kind, value] = this.trial.split(':') as [Kind, string];
      if (kind === 'table') look.table = value as Table; else Object.assign(outfit, { [kind]: value });
      if (look.tab === 'week') look.tab = kind;
    }
    return look;
  }

  setWallet(view: WalletView | null): void {
    this.wallet = view;
    this.draw();
  }

  wardrobe(open: boolean): void {
    if (open === this.dressing) return;
    this.dressing = open;
    this.trial = null;
    this.shopNote();
    this.draw();
    $('#menu').scrollTop = 0;
    this.on.trying();
  }

  private shopNote(text = ''): void {
    $('#shop-note').textContent = text;
    show('#shop-note', text !== '');
  }

  private async buy(): Promise<void> {
    const item = this.trial, b = $<HTMLButtonElement>('#buy');
    if (!item) return;
    b.disabled = true;
    const result = await this.on.buy(item);
    if (result === 'ok' || result === 'owned') {
      if (this.trial === item) this.wear(item);
      this.shopNote(w().bought(fullName(item)));
    } else {
      this.shopNote(result === 'poor' ? w().poor : w().notBought);
    }
    this.draw();
  }

  private async redeem(): Promise<void> {
    const box = $<HTMLInputElement>('#bonus'), b = $<HTMLButtonElement>('#redeem button');
    if (!box.value.trim() || b.disabled) return;
    b.disabled = true;
    const { result, added } = await this.on.redeem(box.value);
    b.disabled = false;
    if (result === 'ok') box.value = '';
    this.shopNote({ ok: w().codeOk(amount(added)), used: w().codeUsed, unknown: w().codeUnknown, unreachable: w().codeUnreachable }[result]);
    this.draw();
  }

  private saveNote(text: string): void {
    $('#save-note').textContent = text;
    show('#save-note', text !== '');
  }

  private async showCode(): Promise<void> {
    $('#save-code').textContent = this.on.code();
    show('#save-code', true);
    try {
      await navigator.clipboard.writeText(this.on.code());
      this.saveNote(w().codeCopied);
    } catch { this.saveNote(w().codeShown); }
  }

  private async restore(): Promise<void> {
    const box = $<HTMLInputElement>('#old-code'), b = $<HTMLButtonElement>('#restore button');
    if (!box.value.trim() || b.disabled) return;
    const key = fromSaveCode(box.value);
    if (key && key !== fromSaveCode(this.on.code()) && this.on.worthKeeping() && !await ask('#swap')) return;
    b.disabled = true;
    const result = await this.on.restore(box.value);
    b.disabled = false;
    if (result === 'ok') {
      box.value = '';
      show('#save-code', false);
    }
    this.saveNote({ ok: w().restored(amount(this.wallet?.buttons ?? 0)), same: w().sameSave, bad: w().badSave, unreachable: w().saveUnreachable }[result]);
  }

  private wear(item: ItemId): void {
    const [kind, value] = item.split(':') as [Kind, string];
    this.trial = null;
    if (kind === 'table') this.save.table = value as Table; else Object.assign(this.save.outfits[this.save.seat]!, { [kind]: value });
    this.on.changed();
  }

  /** Called every frame, for the public game's countdown. */
  tick(now: number): void {
    if (now > this.askAgain && !this.room && !this.busy && !document.hidden && !$('#open-rooms').hidden && $('#open-rooms').offsetParent) {
      this.askAgain = now + ROOMS_EVERY;
      void this.on.rooms().then((r) => { this.rooms = r; this.drawRooms(); });
    }
    if (this.startsAt === null) return;
    const s = Math.max(0, Math.ceil((this.startsAt - now) / 1000)), n = this.room?.view.players.length ?? 0;
    const text = `${w().soFar(n)} ${w().startsIn(s, n < 4)}`;
    if ($('#public-room').textContent !== text) $('#public-room').textContent = text;
  }

  note(text = ''): void {
    $('#note').textContent = text;
    show('#note', text !== '');
  }

  /** Waiting for the server. */
  connecting(on: boolean): void {
    this.busy = on;
    this.note(on ? w().connecting : '');
    this.draw();
  }

  setRoom(room: { view: RoomView; you: Seat } | null): void {
    this.askAgain = 0;
    this.room = room;
    this.busy = false;
    this.startsAt = room && room.view.open === 'public' && room.view.startsIn !== null ? performance.now() + room.view.startsIn : null;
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
      if ('share' in navigator && matchMedia('(pointer: coarse)').matches) return await navigator.share({ title: 'Wingmates', text: w().invitation, url: url.href });
      await navigator.clipboard.writeText(url.href);
      b.textContent = w().copied;
      setTimeout(() => { b.textContent = w().copyInvite; }, 2000);
    } catch (e) {
      if ((e as Error).name !== 'AbortError') this.note(w().copyFailed);
    }
  }

  private group<V extends string | number>(id: string, items: { value: V; label: string; colour?: string | undefined; tint?: string; off?: boolean; price?: string }[], now: V | null, set: (v: V) => void): void {
    $(`${id} .options`).replaceChildren(...items.map((it) => {
      const input = el('input', { type: 'radio', name: id, value: String(it.value), checked: it.value === now, disabled: !!it.off });
      input.onchange = () => { set(it.value); if (id !== '#pick-kind' && id !== '#pick-item') this.on.changed(); };
      const label = el('label', {}, input);
      if (it.tint) label.style.setProperty('--tint', it.tint);
      if (it.colour) {
        const dot = el('span', { className: 'swatch' });
        dot.style.setProperty('--c', it.colour);
        label.append(dot);
      }
      label.append(it.price ? el('span', {}, it.label, el('small', { textContent: it.price })) : it.label);
      return label;
    }));
  }

  private draw(): void {
    const { save, room } = this;
    // Redrawing replaces the options, so put the keyboard focus back where it was.
    const focus = document.activeElement instanceof HTMLInputElement && document.activeElement.type === 'radio' ? document.activeElement : null;
    const online = !room && save.mode === 'online';
    const hosting = !!room && room.view.host === room.you;
    const open = room?.view.open === 'public';
    $('#menu').classList.toggle('dressing', this.dressing);
    show('#setup', !this.dressing);
    show('#wardrobe', this.dressing);
    this.drawPurse();
    this.drawGoals();
    this.drawRooms();
    if (this.dressing) this.drawWardrobe();
    show('#pick-mode', !room);
    show('#room', !!room);
    show('#private-room', !open);
    show('#public-room', open);
    show('#open-rooms', online && !this.invited);
    show('#friends', !this.invited);
    show('#pick-open', hosting && !open);
    show('#listed', !!room?.view.listed);
    show('#create', !this.invited);
    show('#leave', !!room);
    show('#online', online);
    show('#join', !this.invited);
    show('#new-room', !!this.invited);
    $<HTMLButtonElement>('#create').disabled = this.busy;
    if (room) this.invited = null;
    show('#pick-opponents', !room && !online);
    show('#pick-bots', hosting);
    show('#pick-level', hosting ? room.view.bots > 0 : !room && !online);

    this.tint(save.seat);
    this.group('#pick-mode', [{ value: 'solo', label: w().playBots }, { value: 'online', label: w().playOnline }], save.mode, (v) => { save.mode = v as Save['mode']; this.note(); this.draw(); });
    const taken = (s: Seat) => !!room?.view.players.some((p) => p.seat === s && s !== room.you);
    this.group('#pick-seat', SLOTS.map((_, i) => ({ value: i as Seat, label: nameOf(i as Seat), tint: COLOURS[i]!.tint, off: taken(i as Seat) })), save.seat, (v) => {
      save.seat = v;
      this.tint(v);
    });
    const levels = LEVELS.map((k) => ({ value: k, label: w().levels[k] }));
    if (room) {
      const { view } = room;
      this.group('#pick-bots', [0, 1, 2, 3].map((n) => ({ value: n, label: n ? String(n) : w().none, off: n > 4 - view.players.length })), view.bots, (n) => this.on.table(n, view.level));
      this.group('#pick-open', [{ value: 'closed', label: w().roomClosed }, { value: 'open', label: w().roomOpen }], view.listed ? 'open' : 'closed', (v) => this.on.list(v === 'open'));
      this.group('#pick-level', levels, view.level, (v) => this.on.table(view.bots, v));
      this.drawPeople(view, room.you);
    } else {
      this.group('#pick-opponents', ([1, 2, 3] as const).map((n) => ({ value: n, label: String(n) })), save.opponents, (v) => { save.opponents = v; });
      this.group('#pick-level', levels, save.level, (v) => { save.level = v; });
    }

    const start = $<HTMLButtonElement>('#start');
    const host = room?.view.players.find((p) => p.seat === room.view.host);
    const enough = !room || room.view.players.length + room.view.bots >= 2;
    start.textContent = !room ? (!online ? w().start : this.invited ? w().joinRoom(this.invited) : w().findGame)
      : room.view.phase === 'playing' ? w().joiningGame
        : open ? w().findingPlayers
        : !hosting ? w().waitingForHost(host ? nameIn(room.view, host.name) : null) : enough ? w().start : w().inviteOrBot;
    start.disabled = this.busy || (!!room && (!hosting || !enough || room.view.phase === 'playing'));
    if (focus) document.querySelector<HTMLInputElement>(`input[name="${focus.name}"][value="${focus.value}"]`)?.focus({ preventScroll: true });
  }

  /** Today's three quests and every achievement, with how far along they are. */
  private drawGoals(): void {
    const p = this.wallet?.progress;
    show('#goals', !!p);
    if (!p) return;
    const row = (g: Goal, have: number, name?: string) => {
      const n = Math.min(have, g.n), li = el('li', { className: n >= g.n ? 'done' : '' },
        el('span', {}, ...(name ? [el('b', { textContent: name })] : []), goalText(g)),
        el('small', { textContent: n >= g.n ? w().goalDone : g.n > 1 ? `${num(n)}/${num(g.n)}` : '' }), el('small', { className: 'buttons', textContent: num(g.pay) }));
      li.style.setProperty('--done', `${(100 * n) / g.n}%`);
      return li;
    };
    const quests = questsOn(p.day).map((id) => QUESTS[id]), badges = Object.keys(BADGES) as BadgeId[];
    const did = quests.filter((g) => (p.today[g.count] ?? 0) >= g.n).length, got = badges.filter((id) => (p.totals[BADGES[id].count] ?? 0) >= BADGES[id].n).length;
    $('#goals-now').textContent = `${did}/${quests.length}`;
    $('#badges-now').textContent = `${got}/${badges.length}`;
    $('#quests').replaceChildren(...quests.map((g) => row(g, p.today[g.count] ?? 0)));
    $('#badges').replaceChildren(...badges.map((id) => row(BADGES[id], p.totals[BADGES[id].count] ?? 0, w().badges[id])));
  }

  private drawRooms(): void {
    const { rooms } = this;
    const key = JSON.stringify([rooms, this.busy, this.save.lang]);
    if ($('#rooms').dataset.key === key) return; // keep the focus and any press in progress
    $('#rooms').dataset.key = key;
    $('#rooms').replaceChildren(...(rooms ?? []).map((r) => {
      const b = el('button', { textContent: w().join, disabled: this.busy }), host = givenName(r.host);
      b.setAttribute('aria-label', w().joinHost(host));
      b.onclick = () => { this.askAgain = 0; this.on.join(r.code); };
      return el('li', {}, el('span', {}, el('b', { textContent: host }), el('small', { textContent: w().roomInfo(r.players, r.bots, w().levels[r.level]) })), b);
    }));
    $('#no-rooms').textContent = rooms === null ? w().roomsOffline : rooms.length ? '' : w().noRooms;
    show('#no-rooms', !rooms?.length);
  }

  private drawPurse(): void {
    const { wallet } = this;
    $('#balance').textContent = wallet ? amount(wallet.buttons) : w().offline;
    $('#balance').title = wallet?.firstWinReady ? w().firstWinReady : '';
    $('#dress').textContent = this.dressing ? w().done : w().dressUp;
  }

  private drawWardrobe(): void {
    const { save, tab, trial, wallet } = this, worn = save.outfits[save.seat]!;
    this.group('#pick-kind', TABS.map((k) => ({ value: k, label: w().tabs[k] })), tab, (v) => {
      [this.tab, this.trial] = [v, null];
      this.shopNote();
      this.draw();
      this.on.trying();
    });
    const wearing = (id: ItemId) => { const [k, v] = id.split(':') as [Kind, string]; return (k === 'table' ? save.table : worn[k]) === v; };
    const items = tab === 'week' ? featured(Date.now()) : Object.keys(CATALOGUE[tab]).map((v): ItemId => `${tab}:${v}`);
    $('#pick-item legend').textContent = tab === 'week' ? w().thisWeek : tab === 'table' ? w().tableNote : w().forToy(nameOf(save.seat));
    this.group('#pick-item', items.map((id) => {
      const mine = owns(wallet?.owned ?? [], id) || wearing(id);
      return { value: id, label: tab === 'week' ? fullName(id) : nameOfItem(w(), id), colour: swatchOf(id), price: !priceOf(id) ? w().free : mine ? w().yours : isGift(id, Date.now()) ? w().gift : num(priceOf(id)!) };
    }), trial ?? items.find(wearing) ?? null, (id) => {
      this.shopNote();
      if (owns(wallet?.owned ?? [], id)) this.wear(id); else this.trial = id;
      this.draw();
      this.on.trying();
    });
    const price = trial ? costOf(trial, Date.now())! : 0, short = price - (wallet?.buttons ?? 0), buy = $<HTMLButtonElement>('#buy');
    show('#buy', !!trial);
    buy.disabled = !wallet || short > 0;
    buy.textContent = !trial ? '' : !wallet ? w().noShop : short > 0 ? w().toGo(amount(short)) : price ? w().buyFor(num(price)) : w().takeGift;
  }

  private drawPeople(view: RoomView, you: Seat): void {
    $('#room-code').textContent = view.code;
    const row = (colour: string, name: string, about: string) => {
      const dot = el('span', { className: 'swatch' });
      dot.style.setProperty('--c', colour);
      return el('li', {}, dot, el('b', { textContent: name }), el('small', { textContent: about }));
    };
    $('#people').replaceChildren(
      ...view.players.map((p) => row(COLOURS[p.seat]!.main, nameIn(view, p.name), [nameOf(p.seat), p.seat === you && w().youSmall, p.seat === view.host && w().host, !p.here && w().away].filter(Boolean).join(w().list))),
      ...(view.bots ? [row('#ddcfb8', w().bots(view.bots), w().levels[view.level])] : []),
    );
  }

  private tint(seat: Seat): void {
    for (const [k, v] of [['--seat', 'main'], ['--seat-deep', 'deep'], ['--seat-tint', 'tint']] as const) $('#menu').style.setProperty(k, COLOURS[seat]![v]);
  }
}

/** What a move would do, in a word or two. */
function outcome(state: GameState, plane: number): string {
  const { events } = applyMove(state, plane);
  const has = (t: GameEvent['type']) => events.some((e) => e.type === t);
  if (has('launched')) return w().launch;
  if (has('home')) return w().home;
  const parts = [has('flew') ? w().shortcut : has('jumped') ? w().jump : '', has('captured') ? w().bonk : ''].filter(Boolean);
  if (parts.length) return parts.join(' + ');
  return events.some((e) => e.type === 'moved' && e.path.includes(HOME)) ? w().bounce : w().move(state.die!);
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

  /** How much of their time the player being waited for has left, from 1 to 0. Called every frame. */
  clock(seat: Seat | null, left: number): void {
    const share = seat === null ? '' : String(Math.round(Math.min(1, Math.max(0, left)) * 200) / 200);
    document.querySelectorAll<HTMLElement>('.chip').forEach((c) => {
      const mine = c.dataset.seat === String(seat) ? share : '';
      if ((c.dataset.left ?? '') === mine) return;
      c.dataset.left = mine;
      c.style.setProperty('--left', mine || '0');
      c.classList.toggle('late', mine !== '' && left < 1 / 3);
    });
  }

  /** A bot plays for you until you press the button. */
  idle(back: (() => void) | null): void {
    show('#idle', back !== null);
    $('#back-in').onclick = back;
  }

  /** The button on your own card and the faces it offers; null takes them away. */
  emotes(send: ((e: Emote) => void) | null): void {
    document.querySelector('#say')?.remove();
    show('#emotes', false);
    const card = document.querySelector<HTMLElement>(`.chip[data-seat="${this.me}"]`);
    if (!send || !card) return;
    const panel = $('#emotes'), b = el('button', { id: 'say', className: 'icon', innerHTML: face('happy') });
    b.setAttribute('aria-label', w().emotes);
    b.setAttribute('aria-expanded', 'false');
    const open = (on: boolean) => { panel.hidden = !on; b.setAttribute('aria-expanded', String(on)); };
    b.onclick = () => {
      open(panel.hidden);
      if (panel.hidden) return;
      const c = card.getBoundingClientRect(), p = panel.getBoundingClientRect();
      panel.style.left = `${Math.max(8, Math.min(innerWidth - p.width - 8, c.left))}px`;
      panel.style.top = `${c.top < innerHeight / 2 ? c.bottom + 8 : c.top - p.height - 8}px`;
    };
    panel.replaceChildren(...EMOTES.map((e) => {
      const f = el('button', { className: 'icon', innerHTML: face(e), title: w().faces[e] });
      f.setAttribute('aria-label', w().faces[e]);
      f.onclick = () => { open(false); send(e); };
      return f;
    }));
    card.append(b);
  }

  emote(seat: Seat, e: Emote): void {
    const card = document.querySelector<HTMLElement>(`.chip[data-seat="${seat}"]`);
    if (!card) return;
    card.querySelector('.bubble')?.remove();
    const bubble = el('div', { className: 'bubble', innerHTML: face(e) });
    bubble.setAttribute('role', 'img');
    bubble.setAttribute('aria-label', w().faces[e]);
    card.append(bubble);
    setTimeout(() => bubble.remove(), 2600);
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
      bar.title = w().homeCount(steps.filter((p) => p === HOME).length);
      steps.forEach((p, i) => (bar.children[i] as HTMLElement).style.setProperty('--done', `${p < 0 ? 0 : 8 + (92 * p) / HOME}%`));
    }
  }

  status(text: string): void {
    $('#status').textContent = text;
  }

  say(e: GameEvent): void {
    const who = (seat: Seat): Who => ({ you: seat === this.me, name: nameOf(seat) }), l = w();
    switch (e.type) {
      case 'rolled': return this.status(l.rolled(who(e.seat), e.value));
      case 'noMove': return this.status(l.noMove(who(e.seat)));
      case 'forfeited': return this.status(l.forfeited(who(e.seat)));
      case 'launched': return this.status(l.launched(who(e.seat)));
      case 'jumped': return this.status(l.jumped(who(e.seat)));
      case 'flew': return this.status(l.flew(who(e.seat)));
      case 'captured': return this.status(l.captured(who(e.by.seat), who(e.victim.seat)));
      case 'home': return this.status(l.broughtHome(who(e.seat)));
      case 'finished': return this.status(l.allHome(who(e.seat)));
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
      const b = el('button', { className: 'primary', textContent: w().roll });
      b.onclick = roll;
      this.status(again ? w().rollAgain : w().yourTurn);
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
        this.status(w().youRolled(state.die!));
        done(plane);
      };
      const own = state.planes[state.turn]!;
      // Planes in the same spot are the same choice, so offer it once.
      const distinct = moves.filter((m, i) => moves.findIndex((o) => own[o] === own[m]) === i);
      this.status(w().pickPlane(state.die!));
      this.actions(...distinct.map((m) => {
        const b = el('button', {}, outcome(state, m), el('kbd', { textContent: String(m + 1) }));
        b.setAttribute('aria-label', w().plane(m + 1, outcome(state, m)));
        b.onclick = () => choose(m);
        b.onpointerenter = b.onfocus = () => hover(m);
        b.onpointerleave = b.onblur = () => hover(null);
        return b;
      }));
      trigger(choose);
    });
  }

  /** What the game paid; it can arrive after the results are up. */
  paid(text: string, reached: Reached[] = []): void {
    $('#news').replaceChildren(...reached.map((r) => el('li', { textContent: reachedText(r) })));
    show('#news', reached.length > 0);
    $('#paid').textContent = text;
    show('#paid', text !== '');
  }

  results(state: GameState, again: { label: string; go: () => void }, menu: { label: string; go: () => void }, escape: () => void): void {
    const d = $<HTMLDialogElement>('#results');
    const [first] = state.placements;
    d.querySelector('h2')!.textContent = first === this.me ? w().youWin : w().wins(nameOf(first!));
    d.querySelector('ol')!.replaceChildren(...state.placements.map((s, i) => {
      const li = el('li', {}, `${w().result(nameOf(s), s === this.me ? w().youSmall : this.labels[s]!)} `, el('small', { textContent: w().homeCount(state.planes[s]!.filter((p) => p === HOME).length) }));
      li.title = w().places[i]!;
      return li;
    }));
    const close = (then: () => void) => () => { d.close(); then(); };
    for (const [id, b] of [['#again', again], ['#back', menu]] as const) {
      $(id).textContent = b.label;
      $(id).onclick = close(b.go);
    }
    d.oncancel = escape;
    $<HTMLDialogElement>('#confirm').close(); // nothing left to leave
    d.showModal();
    d.scrollTop = 0; // the focused button may be below the fold
  }

  /** Something else is about to take over the screen. */
  closeDialogs(): void {
    document.querySelectorAll<HTMLDialogElement>('dialog[open]').forEach((d) => d.close());
  }

  /** Asks first: a bot takes over online, and a game against bots isn't kept. */
  confirmLeave(online: boolean, leave: () => void): void {
    const d = $<HTMLDialogElement>('#confirm');
    show('#leave-online', online);
    show('#leave-local', !online);
    $('#stay').onclick = () => d.close();
    $('#go').onclick = () => { d.close(); leave(); };
    d.showModal();
  }

  /** The speaker buttons, one in the menu and one at the table. */
  sound(volume: Volume, toggle: () => void): void {
    document.querySelectorAll<HTMLButtonElement>('button.sound').forEach((b) => {
      b.dataset.volume = volume;
      b.setAttribute('aria-label', w().volume[volume]);
      b.title = w().volume[volume];
      b.onclick = toggle;
    });
  }

  onQuit(fn: () => void): void {
    $('#quit').onclick = fn;
  }
}
