// One room's rules: who sits where, whose turn it is, and when a bot or the timer steps in.
// No Cloudflare in here: time and chance come from `io`, messages go out through `io.send`.
import {
  applyMove, applyRoll, chooseMove, createGame, legalMoves,
  type Difficulty, type GameState, type Result, type Seat,
} from '../engine/index.ts';
import { ONLINE, T, playTime } from '../shared/timing.ts';
import { newTally, tallies, tallyUp, type Tally } from '../shared/goals.ts';
import { CATALOGUE, dress, tableFor, type Outfit, type Table } from '../shared/shop.ts';
import { GIVEN, checksum, type Act, type ClientMsg, type ErrorCode, type OpenRoom, type RoomView, type ServerMsg } from '../shared/protocol.ts';

export interface Player {
  id: number;
  token: string;
  seat: Seat;
  name: string;
  /** What strangers see instead of the name, once a room has been open to them. */
  given?: string;
  outfit: Outfit;
  /** What they'd lay out as the host. */
  table: Table;
  awayAt: number | null;
  /** Where their Buttons go: the wallet's id, never its key. Null for someone without one. */
  wallet: string | null;
  owned: string[];
  /** Turns they played, and turns the timer or a bot played for them, this game. */
  acts: number;
  covered: number;
  /** Times in a row the timer ran out on them. */
  idle: number;
}

/** A finished game still to be paid into a wallet. */
export interface Owed { player: number; wallet: string; receipt: string; place: number; againstPeople: boolean; tally?: Tally }

/** Everything about a room, as stored. */
export interface RoomData {
  code: string;
  open: 'private' | 'public';
  /** Tells this room from a later one with the same code. */
  born: number;
  /** When a public game starts. */
  startAt: number | null;
  /** A public room is used once. */
  spent: boolean;
  /** On the list of open rooms, by the host's choice. */
  listed: boolean;
  /** Was ever on it. Names people typed stay hidden from then on. */
  masked: boolean;
  /** What the list was last told about this room. */
  advert: string;
  /** What each seat did this game. */
  tallies: Tally[];
  owed: Owed[];
  phase: 'lobby' | 'playing';
  /** In order of arrival; the first one present is the host. */
  players: Player[];
  nextId: number;
  bots: number;
  level: Difficulty;
  games: number;
  game: GameState | null;
  seq: number;
  outfits: Outfit[];
  /** The table this game is played on: the host's when it started. */
  table: Table | null;
  /** When the table has finished showing the last step. */
  readyAt: number;
  /** Since when nobody has been here. */
  emptyAt: number | null;
}

export interface RoomIO {
  now(): number;
  /** Uniform in [0, 1). */
  random(): number;
  token(): string;
  send(player: number, msg: ServerMsg): void;
  /** 1 is real time. Tests shorten every wait with it. */
  pace: number;
}

export const newRoom = (code: string, now: number, open: RoomData['open'] = 'private'): RoomData => ({
  code, open, born: now, startAt: null, spent: false, listed: false, masked: false, advert: 'null', tallies: tallies(), owed: [], phase: 'lobby', players: [], nextId: 1, bots: 0, level: 'normal',
  games: 0, game: null, seq: 0, outfits: [], table: null, readyAt: 0, emptyAt: now,
});

const SEATS: Seat[] = [0, 1, 2, 3];
/** Paying failed (the database is away): try again this often, less often once everyone has left, and give up after days. */
const RETRY_PAY = 15_000, RETRY_EMPTY = 10 * 60_000, KEEP_OWED = 3 * 24 * 3600_000;

export class Room {
  readonly data: RoomData;
  private readonly io: RoomIO;
  /** When each player last sent an emote. Not worth storing. */
  private readonly waved = new Map<number, number>();

  constructor(data: RoomData, io: RoomIO) {
    this.data = data;
    this.io = io;
  }

  // ---- people ----

  /** Seats a newcomer, or puts someone holding a valid token back in theirs. */
  join(msg: Extract<ClientMsg, { t: 'join' }>, wallet: { id: string; owned: string[] } | null = null): { id: number } | { error: ErrorCode } {
    const d = this.data;
    let p = this.returning(msg.token, wallet?.id);
    if (p && wallet) p.owned = wallet.owned;
    if (!p) {
      if (d.phase === 'playing' || d.spent) return { error: 'started' };
      const free = this.freeSeats();
      if (!free.length) return { error: 'full' };
      p = {
        id: d.nextId++, token: this.io.token(), name: d.open === 'public' ? this.givenName() : msg.name,
        outfit: dress(msg.outfit, wallet?.owned ?? []), table: tableFor(msg.table, wallet?.owned ?? []), seat: free.includes(msg.seat) ? msg.seat : free[0]!, awayAt: null,
        wallet: wallet?.id ?? null, owned: wallet?.owned ?? [], acts: 0, covered: 0, idle: 0,
      };
      d.players.push(p);
      this.mask();
      this.fitBots();
      if (d.open === 'public') {
        d.startAt ??= this.io.now() + ONLINE.queue * this.io.pace;
        if (d.players.length === 4) d.startAt = Math.min(d.startAt, this.io.now() + ONLINE.fullTable * this.io.pace);
      }
    }
    if (d.emptyAt !== null) { // the game was paused, so whoever's turn it is gets a full turn
      d.emptyAt = null;
      d.readyAt = Math.max(d.readyAt, this.io.now());
    }
    p.awayAt = null;
    p.idle = 0;
    this.io.send(p.id, { t: 'joined', code: d.code, token: p.token });
    this.tellRoom();
    if (d.phase === 'playing') this.sendGame(p.id);
    return { id: p.id };
  }

  /** Someone who already has a seat here: by token, or by wallet if their browser lost the token. */
  returning(token: string | undefined, wallet: string | undefined): Player | undefined {
    return (token ? this.data.players.find((q) => q.token === token) : undefined)
      ?? (wallet ? this.data.players.find((q) => q.wallet === wallet) : undefined);
  }

  /** May the queue still send people here? */
  joinable(): boolean {
    const d = this.data, now = this.io.now();
    return d.open === 'public' && !d.spent && d.phase === 'lobby' && d.players.length < 4
      && (d.startAt === null ? now - d.born < 10_000 : d.emptyAt === null && d.startAt - now > 1500 * this.io.pace);
  }

  /** Their connection dropped. They keep the seat for now. */
  gone(id: number): void {
    const p = this.player(id);
    if (!p || p.awayAt !== null) return;
    p.awayAt = this.io.now();
    this.afterExit();
  }

  /** They chose to go, so the seat is given up. */
  private leave(p: Player): void {
    this.data.players = this.data.players.filter((q) => q !== p);
    this.afterExit();
  }

  private afterExit(): void {
    if (!this.data.players.some((p) => p.awayAt === null)) this.data.emptyAt ??= this.io.now();
    this.tellRoom();
  }

  /** `owned` is their wallet's current list, if it had to be looked up again. */
  handle(id: number, msg: ClientMsg, owned?: string[]): void {
    const d = this.data;
    const p = this.player(id);
    if (!p) return;
    const lobby = d.phase === 'lobby' && !d.spent;
    if (owned) p.owned = owned;
    if (msg.t === 'roll' || msg.t === 'move' || msg.t === 'emote' || msg.t === 'back') this.back(p);
    switch (msg.t) {
      case 'me':
        if (!lobby) return;
        if (msg.seat === p.seat || this.freeSeats().includes(msg.seat)) p.seat = msg.seat;
        if (d.open === 'private') p.name = msg.name;
        p.outfit = dress(msg.outfit, p.owned);
        p.table = tableFor(msg.table, p.owned);
        return this.tellRoom();
      case 'table':
        if (!lobby || this.host() !== p) return;
        d.bots = msg.bots;
        d.level = msg.level;
        this.fitBots();
        return this.tellRoom();
      case 'list':
        if (!lobby || this.host() !== p) return;
        d.listed = msg.on;
        d.masked ||= msg.on;
        this.mask();
        return this.tellRoom();
      case 'start':
        if (lobby && this.host() === p && d.players.length + d.bots >= 2) this.start();
        return;
      case 'roll':
        if (this.myTurn(p, msg.seq) && d.game!.phase === 'roll') {
          p.acts++;
          this.step({ roll: this.die() });
        }
        return;
      case 'move':
        if (this.myTurn(p, msg.seq) && d.game!.phase === 'move' && legalMoves(d.game!, d.game!.die!).includes(msg.plane)) {
          p.acts++;
          this.step({ plane: msg.plane });
        }
        return;
      case 'emote': {
        const now = this.io.now();
        if (now - (this.waved.get(id) ?? -Infinity) < ONLINE.emoteGap) return;
        this.waved.set(id, now);
        for (const q of d.players) this.io.send(q.id, { t: 'emote', seat: p.seat, emote: msg.emote });
        return;
      }
      case 'back': return; // done above
      case 'sync': return d.phase === 'lobby' ? this.tellRoom() : this.sendGame(id);
      case 'leave': return this.leave(p);
      case 'join': return; // already in
    }
  }

  /** They're playing again. */
  private back(p: Player): void {
    const was = this.isIdle(p);
    p.idle = 0;
    if (was) this.tellRoom();
  }

  /** `idle` is missing in rooms stored before it existed. */
  private isIdle(p: Player): boolean {
    return (p.idle ?? 0) >= ONLINE.idleAfter;
  }

  // ---- the game ----

  private start(): void {
    const d = this.data;
    const free = this.freeSeats();
    const taken = d.players.map((p) => p.seat);
    // One person against one bot sit opposite each other, as in a local game.
    if (taken.length === 1) free.sort((a, b) => Number((b - taken[0]! + 4) % 4 === 2) - Number((a - taken[0]! + 4) % 4 === 2));
    const seats = [...taken, ...free.slice(0, d.bots)].sort();
    d.outfits = SEATS.map((s) => d.players.find((p) => p.seat === s)?.outfit
      ?? { hat: this.any('hat'), scarf: this.any('scarf'), wings: this.any('wings'), plane: this.any('plane'), die: this.any('die') });
    d.table = this.host()?.table ?? null;
    for (const p of d.players) [p.acts, p.covered, p.idle] = [0, 0, 0];
    d.game = createGame(seats, {}, this.pick(seats));
    d.phase = 'playing';
    d.tallies = tallies();
    d.games++;
    d.seq = 0;
    d.readyAt = this.io.now();
    this.tellRoom();
    for (const p of d.players) this.sendGame(p.id);
  }

  /** `own` is false when a bot or the timer decided. */
  private step(act: Act, own = true): void {
    const d = this.data;
    const { state, events }: Result = 'roll' in act ? applyRoll(d.game!, act.roll) : applyMove(d.game!, act.plane);
    d.game = state;
    tallyUp(d.tallies, events, own);
    d.seq++;
    d.readyAt = this.io.now() + playTime(events) * this.io.pace;
    if (state.phase === 'over') {
      d.phase = 'lobby'; // ready for another game
      d.spent = d.open === 'public';
      this.settle(state.placements);
    }
    const msg: ServerMsg = { t: 'step', seq: d.seq, act, check: checksum(state), left: this.left() };
    for (const p of d.players) this.io.send(p.id, msg);
    if (state.phase === 'over') this.tellRoom();
  }

  /** Work out who earned what. Only for people who played at least half of their own turns. */
  private settle(placements: Seat[]): void {
    const d = this.data;
    const played = d.players.filter((p) => p.acts > 0 && p.acts >= p.covered);
    for (const p of played) {
      if (!p.wallet) continue;
      d.owed.push({
        player: p.id, wallet: p.wallet, receipt: `${d.code}-${d.born}-${d.games}`, place: placements.indexOf(p.seat) + 1,
        againstPeople: played.some((q) => q !== p && q.wallet !== p.wallet),
        tally: d.tallies[p.seat] ?? newTally(),
      });
    }
  }

  /** Who decides next, and by when. Worked out from the stored data alone, so a restart changes nothing. */
  private due(): { at: number; by: 'person' | 'bot' | 'only-move' } | null {
    const d = this.data, g = d.game, { pace } = this.io;
    if (d.phase !== 'playing' || !g || d.emptyAt !== null) return null;
    const p = d.players.find((q) => q.seat === g.turn);
    if (g.phase === 'move' && legalMoves(g, g.die!).length === 1) return { at: d.readyAt + T.onlyMovePause * pace, by: 'only-move' };
    if (!p) return { at: d.readyAt + T.botPause * pace, by: 'bot' };
    const timeout = d.readyAt + ONLINE.turn * pace;
    if (p.awayAt === null) return this.isIdle(p) ? { at: d.readyAt + T.botPause * pace, by: 'bot' } : { at: timeout, by: 'person' };
    return { at: Math.min(timeout, Math.max(d.readyAt, p.awayAt + ONLINE.grace * pace) + T.botPause * pace), by: 'bot' };
  }

  /** Milliseconds the next player has to decide, or null when nobody is being waited for. */
  private left(): number | null {
    const due = this.due();
    return due?.by === 'person' ? Math.max(0, due.at - this.io.now()) : null;
  }

  // ---- time ----

  /** When tick() next has something to do. Whole milliseconds, rounded up: alarms drop fractions and would fire early. */
  wake(): number | null {
    const d = this.data;
    const times = d.owed.length ? [Math.max(this.io.now(), d.readyAt) + (d.emptyAt === null ? RETRY_PAY : RETRY_EMPTY)] : [];
    if (d.emptyAt !== null) times.push(d.owed.length ? Infinity : d.emptyAt + ONLINE.emptyRoom);
    else if (d.phase === 'lobby') {
      for (const p of d.players) if (p.awayAt !== null) times.push(p.awayAt + this.patience());
      if (d.startAt !== null && !d.spent) times.push(d.startAt);
    }
    const due = this.due();
    if (due) times.push(due.at);
    return times.length ? Math.ceil(Math.min(...times)) : null;
  }

  /** Does whatever has come due. Returns false once the room should be deleted. */
  tick(): boolean {
    const d = this.data, now = this.io.now();
    if (d.emptyAt !== null) return now < d.emptyAt + (d.owed.length ? KEEP_OWED : ONLINE.emptyRoom);
    if (d.phase === 'lobby') {
      const stay = d.players.filter((p) => p.awayAt === null || now < p.awayAt + this.patience());
      if (stay.length < d.players.length) {
        d.players = stay;
        this.tellRoom();
      }
      if (d.startAt !== null && !d.spent && now >= d.startAt) {
        d.bots = 4 - d.players.length;
        this.start();
      }
      return true;
    }
    const due = this.due();
    if (!due || now < due.at) return true;
    const g = d.game!;
    const p = d.players.find((q) => q.seat === g.turn);
    if (p && due.by !== 'only-move') p.covered++;
    if (p && due.by === 'person') p.idle = (p.idle ?? 0) + 1;
    const gaveUp = !!p && due.by === 'person' && this.isIdle(p);
    if (g.phase === 'roll') this.step({ roll: this.die() }, false);
    else if (due.by === 'bot') this.step({ plane: chooseMove(g, d.level, Math.floor(this.io.random() * 2 ** 32))[0] }, false);
    else this.step({ plane: this.pick(legalMoves(g, g.die!)) }, due.by === 'only-move');
    if (gaveUp && this.data.phase === 'playing') this.tellRoom();
    return true;
  }

  // ---- helpers ----

  private player(id: number): Player | undefined {
    return this.data.players.find((p) => p.id === id);
  }

  private host(): Player | undefined {
    if (this.data.open === 'public') return undefined;
    return this.data.players.find((p) => p.awayAt === null) ?? this.data.players[0];
  }

  private myTurn(p: Player, seq: number): boolean {
    const d = this.data;
    return d.phase === 'playing' && d.game!.turn === p.seat && seq === d.seq;
  }

  private freeSeats(): Seat[] {
    return SEATS.filter((s) => !this.data.players.some((p) => p.seat === s));
  }

  private fitBots(): void {
    this.data.bots = Math.min(this.data.bots, 4 - this.data.players.length);
  }

  /** How long a lobby keeps a place for someone who dropped. */
  private patience(): number {
    return this.data.open === 'public' ? ONLINE.publicAway : ONLINE.lobbyAway;
  }

  private givenName(): string {
    for (;;) {
      const name = `${this.pick(GIVEN.first)} ${this.pick(GIVEN.second)}`;
      if (!this.data.players.some((p) => p.name === name || p.given === name)) return name;
    }
  }

  private mask(): void {
    if (this.data.masked) for (const p of this.data.players) p.given ??= this.givenName();
  }

  /** What the list of open rooms should say about this one; null takes it off. */
  advert(): Omit<OpenRoom, 'code'> | null {
    const d = this.data, host = this.host();
    if (!d.listed || d.open !== 'private' || d.phase !== 'lobby' || d.emptyAt !== null || d.players.length > 3 || !host) return null;
    return { host: host.given!, players: d.players.length, bots: d.bots, level: d.level };
  }

  private any<K extends keyof Outfit>(kind: K): Outfit[K] {
    return this.pick(Object.keys(CATALOGUE[kind])) as Outfit[K];
  }

  private die(): number {
    return 1 + Math.floor(this.io.random() * 6);
  }

  private pick<V>(from: readonly V[]): V {
    return from[Math.floor(this.io.random() * from.length)]!;
  }

  private view(): RoomView {
    const d = this.data;
    return {
      code: d.code, open: d.open, listed: d.listed, given: d.open === 'public' || d.masked, startsIn: d.startAt === null || d.spent || d.phase === 'playing' ? null : Math.max(0, d.startAt - this.io.now()), phase: d.phase, bots: d.bots, level: d.level, host: this.host()?.seat ?? null,
      table: (d.phase === 'playing' ? d.table : this.host()?.table) ?? null,
      left: this.left(),
      players: d.players.map((p) => ({ seat: p.seat, name: d.masked ? p.given! : p.name, outfit: p.outfit, here: p.awayAt === null, idle: d.phase === 'playing' && this.isIdle(p) })),
    };
  }

  private tellRoom(): void {
    const room = this.view();
    for (const p of this.data.players) this.io.send(p.id, { t: 'room', room, you: p.seat });
  }

  private sendGame(id: number): void {
    const d = this.data;
    this.io.send(id, { t: 'game', id: d.games, seq: d.seq, state: d.game!, outfits: d.outfits, table: d.table ?? null, left: this.left() });
  }
}
