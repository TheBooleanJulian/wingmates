// The connection to an online room: joins, keeps the seat across drops, and mirrors the game with the
// same engine the server runs, so any disagreement is noticed at once and repaired.
import { applyMove, applyRoll, type GameState } from '../../engine/index.ts';
import { checksum, type ClientMsg, type Emote, type ErrorCode, type RoomView, type ServerMsg } from '../../shared/protocol.ts';
import type { Seat } from '../../engine/index.ts';
import { ONLINE } from '../../shared/timing.ts';
import type { Paid, Table } from '../../shared/shop.ts';
import type { Decision } from './director.ts';
import { SERVER } from './purse.ts';

const KEY = 'wingmates.room';
const PING_EVERY = 5000, DEAD_AFTER = 12_000;
/** Longer than any turn plus its animation. If a game is this quiet the room missed its alarm; asking for a sync sets it again. */
const STALLED_AFTER = ONLINE.turn + 15_000;

export type Lost = ErrorCode | 'unreachable' | 'replaced';
type Me = Omit<Extract<ClientMsg, { t: 'join' }>, 't' | 'token'>;

export interface NetEvents {
  room(room: RoomView, you: Seat): void;
  /** A new game, not a catch-up on the current one. */
  game(state: GameState, outfits: Extract<ServerMsg, { t: 'game' }>['outfits'], table: Table | null): void;
  link(up: boolean): void;
  paid(paid: Paid): void;
  emote(seat: Seat, emote: Emote): void;
  lost(why: Lost): void;
}

export function savedRoom(): { code: string; token: string } | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { code?: unknown; token?: unknown } | null;
    return typeof v?.code === 'string' && typeof v.token === 'string' ? { code: v.code, token: v.token } : null;
  } catch { return null; }
}
function saveRoom(v: { code: string; token: string } | null): void {
  try { if (v) localStorage.setItem(KEY, JSON.stringify(v)); else localStorage.removeItem(KEY); } catch { /* blocked storage: no rejoining after a refresh */ }
}

const deadlineIn = (left: number | null) => (left === null ? null : performance.now() + left);

export class Net {
  you: Seat = 0;
  /** What the server last said, which can be ahead of what's on the table. */
  state: GameState | null = null;
  seq = 0;
  /** When the server plays for whoever it is waiting for (performance.now() time). */
  deadline: number | null = null;
  /** For the latency and desync log. */
  readonly stats = { rtt: [] as number[], act: [] as number[], steps: 0, desyncs: 0, reconnects: 0, stalls: 0 };

  private readonly on: NetEvents;
  private readonly me: Me;
  private code: string | null;
  private readonly queueing: boolean;
  private ws: WebSocket | null = null;
  private token: string | undefined;
  private closed = false;
  private tries = 0;
  private everJoined = false;
  private gameId = 0;
  private queue: Decision[] = [];
  private arrived: () => void = () => {};
  private pinger = 0;
  private pingAt = 0;
  private heardAt = 0;
  private actAt = 0;
  private movedAt = 0;

  /** A room code, null for a new private room, or the public queue. */
  constructor(to: string | null | { queue: true }, me: Me, on: NetEvents) {
    const code = typeof to === 'string' ? to : null;
    [this.code, this.me, this.on, this.queueing] = [code, me, on, !!to && !code];
    const saved = savedRoom();
    if (saved && saved.code === code) this.token = saved.token;
    this.connect();
    document.addEventListener('visibilitychange', this.woke);
  }

  send(msg: ClientMsg): void {
    if (msg.t === 'me') Object.assign(this.me, { name: msg.name, seat: msg.seat, outfit: msg.outfit, table: msg.table });
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  /** Your roll or move, for the step on screen now. */
  act(msg: { t: 'roll' } | { t: 'move'; plane: number }): void {
    this.actAt = performance.now();
    this.send({ ...msg, seq: this.seq });
  }

  /** Give up the seat. */
  leave(): void {
    this.send({ t: 'leave' });
    this.shut();
    saveRoom(null);
  }

  // ---- what the director plays ----

  get waiting(): number { return this.queue.length; }

  /** The next decision; `idle` runs if there isn't one yet. */
  async next(idle: () => void): Promise<Decision> {
    if (!this.queue.length) {
      const wait = new Promise<void>((r) => { this.arrived = r; });
      idle();
      await wait;
    }
    return this.queue.shift()!;
  }

  private push(d: Decision): void {
    this.queue.push(d);
    // Far behind (a tab in the background, say): go straight to where the game is now.
    if (this.queue.length > 6) this.queue = [{ sync: this.state! }];
    this.arrived();
  }

  // ---- the wire ----

  private connect(): void {
    const url = new URL('/api/play', SERVER);
    url.protocol = url.protocol === 'http:' ? 'ws:' : 'wss:';
    if (this.code) url.searchParams.set('room', this.code); else if (this.queueing) url.searchParams.set('queue', '');
    let ws: WebSocket;
    try { ws = new WebSocket(url); } catch { return this.end('unreachable'); } // blocked by an embedding page
    this.ws = ws;
    ws.onopen = () => {
      this.heardAt = performance.now();
      this.send({ t: 'join', ...this.me, ...(this.token ? { token: this.token } : {}) });
      this.pinger = window.setInterval(() => this.ping(), PING_EVERY);
      this.ping();
    };
    ws.onmessage = (e) => {
      this.heardAt = performance.now();
      if (e.data === 'pong') this.stats.rtt.push(Math.round(this.heardAt - this.pingAt));
      else this.receive(JSON.parse(e.data as string) as ServerMsg);
    };
    ws.onclose = () => { if (this.ws === ws) this.dropped(); };
  }

  private ping(): void {
    if (performance.now() - this.heardAt > DEAD_AFTER) return this.redial();
    if (this.ws?.readyState !== WebSocket.OPEN) return;
    this.pingAt = performance.now();
    this.ws.send('ping');
    if (this.state && this.state.phase !== 'over' && this.pingAt - this.movedAt > STALLED_AFTER) {
      this.stats.stalls++;
      this.send({ t: 'sync' });
    }
  }

  /** Phones freeze the page while you're in another app; check the line as soon as you're back. */
  private readonly woke = () => {
    if (document.hidden || this.closed) return;
    if (this.queue.length > 2) this.queue = [{ sync: this.state! }];
    if (this.ws?.readyState === WebSocket.OPEN) {
      const asked = performance.now();
      this.ping();
      window.setTimeout(() => { if (!this.closed && this.heardAt < asked) this.redial(); }, 2500);
    }
  };

  private redial(): void {
    const old = this.ws;
    this.ws = null;
    old?.close();
    this.dropped();
  }

  private dropped(): void {
    clearInterval(this.pinger);
    if (this.closed) return;
    if (!this.everJoined && ++this.tries > 2) return this.end('unreachable');
    if (this.everJoined) {
      this.on.link(false);
      this.tries++;
      if (this.tries > 40) return this.end('unreachable');
    }
    this.stats.reconnects++;
    window.setTimeout(() => { if (!this.closed) this.connect(); }, Math.min(5000, 300 * 2 ** Math.min(this.tries, 5)));
  }

  private receive(m: ServerMsg): void {
    switch (m.t) {
      case 'joined':
        [this.code, this.token, this.everJoined, this.tries] = [m.code, m.token, true, 0];
        saveRoom({ code: m.code, token: m.token });
        return this.on.link(true);
      case 'room':
        this.you = m.you;
        if (m.room.phase === 'playing') this.deadline = deadlineIn(m.room.left);
        return this.on.room(m.room, m.you);
      case 'game': {
        [this.state, this.seq] = [m.state, m.seq];
        this.setLeft(m.left);
        if (m.id === this.gameId) {
          this.queue = [];
          return this.push({ sync: m.state });
        }
        this.gameId = m.id;
        this.queue = [];
        this.arrived = () => {};
        return this.on.game(m.state, m.outfits, m.table);
      }
      case 'step': {
        if (!this.state || m.seq <= this.seq) return;
        try {
          if (m.seq !== this.seq + 1) throw new Error(`step ${m.seq} after ${this.seq}`);
          const next = ('roll' in m.act ? applyRoll(this.state, m.act.roll) : applyMove(this.state, m.act.plane)).state;
          if (checksum(next) !== m.check) throw new Error(`checksum differs at step ${m.seq}`);
          this.state = next;
        } catch (e) {
          this.stats.desyncs++;
          console.warn('Out of step with the server, asking again:', e);
          return this.send({ t: 'sync' });
        }
        this.seq = m.seq;
        this.stats.steps++;
        if (this.actAt) this.stats.act.push(Math.round(performance.now() - this.actAt));
        this.actAt = 0;
        this.setLeft(m.left);
        return this.push(m.act);
      }
      case 'paid': return this.on.paid(m.paid);
      case 'emote': return this.on.emote(m.seat, m.emote);
      case 'error':
        saveRoom(null);
        return this.end(m.code);
      case 'replaced': return this.end('replaced');
    }
  }

  private setLeft(left: number | null): void {
    this.movedAt = performance.now();
    this.deadline = deadlineIn(left);
  }

  private shut(): void {
    this.closed = true;
    clearInterval(this.pinger);
    document.removeEventListener('visibilitychange', this.woke);
    this.ws?.close();
  }

  private end(why: Lost): void {
    this.shut();
    this.on.lost(why);
  }
}
