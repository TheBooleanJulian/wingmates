// One room's rules: who sits where, whose turn it is, and when a bot or the timer steps in.
// No Cloudflare in here: time and chance come from `io`, messages go out through `io.send`.
import {
  applyMove, applyRoll, chooseMove, createGame, legalMoves,
  type Difficulty, type GameState, type Result, type Seat,
} from '../engine/index.ts';
import { ONLINE, T, playTime } from '../shared/timing.ts';
import {
  HAT_IDS, WING_IDS, checksum,
  type Act, type ClientMsg, type ErrorCode, type Outfit, type RoomView, type ServerMsg,
} from '../shared/protocol.ts';

export interface Player { id: number; token: string; seat: Seat; name: string; outfit: Outfit; awayAt: number | null }

/** Everything about a room, as stored. */
export interface RoomData {
  code: string;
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

export const newRoom = (code: string, now: number): RoomData => ({
  code, phase: 'lobby', players: [], nextId: 1, bots: 0, level: 'normal',
  games: 0, game: null, seq: 0, outfits: [], readyAt: 0, emptyAt: now,
});

const SEATS: Seat[] = [0, 1, 2, 3];

export class Room {
  readonly data: RoomData;
  private readonly io: RoomIO;

  constructor(data: RoomData, io: RoomIO) {
    this.data = data;
    this.io = io;
  }

  // ---- people ----

  /** Seats a newcomer, or puts someone holding a valid token back in theirs. */
  join(msg: Extract<ClientMsg, { t: 'join' }>): { id: number } | { error: ErrorCode } {
    const d = this.data;
    let p = msg.token ? d.players.find((q) => q.token === msg.token) : undefined;
    if (!p) {
      if (d.phase === 'playing') return { error: 'started' };
      const free = this.freeSeats();
      if (!free.length) return { error: 'full' };
      p = {
        id: d.nextId++, token: this.io.token(), name: msg.name, outfit: msg.outfit,
        seat: free.includes(msg.seat) ? msg.seat : free[0]!, awayAt: null,
      };
      d.players.push(p);
      this.fitBots();
    }
    if (d.emptyAt !== null) { // the game was paused, so whoever's turn it is gets a full turn
      d.emptyAt = null;
      d.readyAt = Math.max(d.readyAt, this.io.now());
    }
    p.awayAt = null;
    this.io.send(p.id, { t: 'joined', code: d.code, token: p.token });
    this.tellRoom();
    if (d.phase === 'playing') this.sendGame(p.id);
    return { id: p.id };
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

  handle(id: number, msg: ClientMsg): void {
    const d = this.data;
    const p = this.player(id);
    if (!p) return;
    const lobby = d.phase === 'lobby';
    switch (msg.t) {
      case 'me':
        if (!lobby) return;
        if (msg.seat === p.seat || this.freeSeats().includes(msg.seat)) p.seat = msg.seat;
        p.name = msg.name;
        p.outfit = msg.outfit;
        return this.tellRoom();
      case 'table':
        if (!lobby || this.host() !== p) return;
        d.bots = msg.bots;
        d.level = msg.level;
        this.fitBots();
        return this.tellRoom();
      case 'start':
        if (lobby && this.host() === p && d.players.length + d.bots >= 2) this.start();
        return;
      case 'roll':
        if (this.myTurn(p, msg.seq) && d.game!.phase === 'roll') this.step({ roll: this.die() });
        return;
      case 'move':
        if (this.myTurn(p, msg.seq) && d.game!.phase === 'move' && legalMoves(d.game!, d.game!.die!).includes(msg.plane)) this.step({ plane: msg.plane });
        return;
      case 'sync': return lobby ? this.tellRoom() : this.sendGame(id);
      case 'leave': return this.leave(p);
      case 'join': return; // already in
    }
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
      ?? { hat: this.pick(HAT_IDS), wings: this.pick(WING_IDS) });
    d.game = createGame(seats, {}, this.pick(seats));
    d.phase = 'playing';
    d.games++;
    d.seq = 0;
    d.readyAt = this.io.now();
    this.tellRoom();
    for (const p of d.players) this.sendGame(p.id);
  }

  private step(act: Act): void {
    const d = this.data;
    const { state, events }: Result = 'roll' in act ? applyRoll(d.game!, act.roll) : applyMove(d.game!, act.plane);
    d.game = state;
    d.seq++;
    d.readyAt = this.io.now() + playTime(events) * this.io.pace;
    if (state.phase === 'over') d.phase = 'lobby'; // the room is ready for another game
    const msg: ServerMsg = { t: 'step', seq: d.seq, act, check: checksum(state), left: this.left() };
    for (const p of d.players) this.io.send(p.id, msg);
    if (state.phase === 'over') this.tellRoom();
  }

  /** Who decides next, and by when. Worked out from the stored data alone, so a restart changes nothing. */
  private due(): { at: number; by: 'person' | 'bot' | 'only-move' } | null {
    const d = this.data, g = d.game, { pace } = this.io;
    if (d.phase !== 'playing' || !g || d.emptyAt !== null) return null;
    const p = d.players.find((q) => q.seat === g.turn);
    if (g.phase === 'move' && legalMoves(g, g.die!).length === 1) return { at: d.readyAt + T.onlyMovePause * pace, by: 'only-move' };
    if (!p) return { at: d.readyAt + T.botPause * pace, by: 'bot' };
    const timeout = d.readyAt + ONLINE.turn * pace;
    if (p.awayAt === null) return { at: timeout, by: 'person' };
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
    if (d.emptyAt !== null) return Math.ceil(d.emptyAt + ONLINE.emptyRoom);
    const times = d.phase === 'lobby' ? d.players.flatMap((p) => (p.awayAt === null ? [] : [p.awayAt + ONLINE.lobbyAway])) : [];
    const due = this.due();
    if (due) times.push(due.at);
    return times.length ? Math.ceil(Math.min(...times)) : null;
  }

  /** Does whatever has come due. Returns false once the room should be deleted. */
  tick(): boolean {
    const d = this.data, now = this.io.now();
    if (d.emptyAt !== null) return now < d.emptyAt + ONLINE.emptyRoom;
    if (d.phase === 'lobby') {
      const stay = d.players.filter((p) => p.awayAt === null || now < p.awayAt + ONLINE.lobbyAway);
      if (stay.length < d.players.length) {
        d.players = stay;
        this.tellRoom();
      }
      return true;
    }
    const due = this.due();
    if (!due || now < due.at) return true;
    const g = d.game!;
    if (g.phase === 'roll') this.step({ roll: this.die() });
    else if (due.by === 'bot') this.step({ plane: chooseMove(g, d.level, Math.floor(this.io.random() * 2 ** 32))[0] });
    else this.step({ plane: this.pick(legalMoves(g, g.die!)) });
    return true;
  }

  // ---- helpers ----

  private player(id: number): Player | undefined {
    return this.data.players.find((p) => p.id === id);
  }

  private host(): Player | undefined {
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

  private die(): number {
    return 1 + Math.floor(this.io.random() * 6);
  }

  private pick<V>(from: readonly V[]): V {
    return from[Math.floor(this.io.random() * from.length)]!;
  }

  private view(): RoomView {
    const d = this.data;
    return {
      code: d.code, phase: d.phase, bots: d.bots, level: d.level, host: this.host()?.seat ?? null,
      players: d.players.map(({ seat, name, outfit, awayAt }) => ({ seat, name, outfit, here: awayAt === null })),
    };
  }

  private tellRoom(): void {
    const room = this.view();
    for (const p of this.data.players) this.io.send(p.id, { t: 'room', room, you: p.seat });
  }

  private sendGame(id: number): void {
    const d = this.data;
    this.io.send(id, { t: 'game', id: d.games, seq: d.seq, state: d.game!, outfits: d.outfits, left: this.left() });
  }
}
