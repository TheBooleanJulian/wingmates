// Cloudflare side of online play: one Durable Object per room, spoken to over a WebSocket.
//   GET /api/play            open a new room
//   GET /api/play?room=CODE  enter an existing one
import { DurableObject } from 'cloudflare:workers';
import { CODE_ALPHABET, CODE_LENGTH, parseClient, parseCode, type ServerMsg } from '../shared/protocol.ts';
import { Room, newRoom, type RoomData, type RoomIO } from './room.ts';

interface Env {
  ROOMS: DurableObjectNamespace<RoomObject>;
  DOORS: DurableObjectNamespace<DoorObject>;
  /** Local tests only: below 1 runs rooms faster than real time. */
  PACE?: string;
}

/** Four players, plus a little room for reconnects that overlap. */
const MAX_SOCKETS = 12;
const MAX_PER_SECOND = 20;
const KNOCKS_PER_MINUTE = 30;

/** Uniform in [0, 1), from the secure generator: nobody can work out the next roll from the last ones. */
const random = () => crypto.getRandomValues(new Uint32Array(1))[0]! / 2 ** 32;
const hex = (bytes: number) => [...crypto.getRandomValues(new Uint8Array(bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');

export class RoomObject extends DurableObject<Env> {
  private room: Room | null = null;
  private readonly heard = new WeakMap<WebSocket, { second: number; count: number }>();
  private readonly io: RoomIO;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.io = { now: Date.now, random, token: () => hex(16), pace: Number(env.PACE) || 1, send: (id, msg) => this.send(id, msg) };
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong')); // answered without waking the room
    void ctx.blockConcurrencyWhile(async () => {
      const data = await ctx.storage.get<RoomData>('room');
      if (data) this.room = new Room(data, this.io);
    });
  }

  /** Claims this code for a new room; false if it's in use. */
  async open(code: string): Promise<boolean> {
    if (this.room) return false;
    this.room = new Room(newRoom(code, Date.now()), this.io);
    await this.save();
    return true;
  }

  override async fetch(): Promise<Response> {
    const { 0: client, 1: server } = new WebSocketPair();
    const refuse = !this.room ? 'not-found' : this.ctx.getWebSockets().length >= MAX_SOCKETS ? 'busy' : null;
    if (refuse) {
      server.accept();
      server.send(JSON.stringify({ t: 'error', code: refuse } satisfies ServerMsg));
      server.close(1000, refuse);
    } else {
      this.ctx.acceptWebSocket(server);
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    const second = Math.floor(Date.now() / 1000), heard = this.heard.get(ws);
    const count = heard?.second === second ? heard.count + 1 : 1;
    this.heard.set(ws, { second, count });
    if (count > MAX_PER_SECOND) return ws.close(1008, 'too many messages');
    const msg = parseClient(raw);
    if (!msg || !this.room) return ws.close(1008, 'not understood');

    const id = this.playerOf(ws);
    if (id !== null) {
      this.room.handle(id, msg);
      if (msg.t === 'leave') {
        ws.serializeAttachment(null);
        ws.close(1000, 'left');
      }
    } else if (msg.t === 'join') {
      // The socket must be tied to the player before join() sends to them, so look the token up first.
      const before = this.room.data.players.find((p) => p.token === msg.token);
      const seat = before?.id ?? this.room.data.nextId;
      for (const old of this.ctx.getWebSockets()) {
        if (before && this.playerOf(old) === before.id) { // the same seat opened in a second tab
          old.serializeAttachment(null);
          try {
            old.send(JSON.stringify({ t: 'replaced' } satisfies ServerMsg));
            old.close(1000, 'replaced');
          } catch { /* that connection is already gone */ }
        }
      }
      ws.serializeAttachment(seat);
      const joined = this.room.join(msg);
      if ('error' in joined) {
        ws.serializeAttachment(null);
        ws.send(JSON.stringify({ t: 'error', code: joined.error } satisfies ServerMsg));
        return ws.close(1000, joined.error);
      }
    } else {
      return ws.close(1008, 'join first');
    }
    await this.save();
  }

  override async webSocketClose(ws: WebSocket): Promise<void> {
    const id = this.playerOf(ws);
    ws.serializeAttachment(null);
    if (id === null || !this.room) return;
    this.room.gone(id);
    await this.save();
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    await this.webSocketClose(ws);
  }

  override async alarm(): Promise<void> {
    if (!this.room) return;
    if (this.room.tick()) return this.save();
    this.room = null;
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }

  private async save(): Promise<void> {
    if (!this.room) return;
    const wake = this.room.wake();
    await Promise.all([
      this.ctx.storage.put('room', this.room.data),
      wake === null ? this.ctx.storage.deleteAlarm() : this.ctx.storage.setAlarm(wake),
    ]);
  }

  private playerOf(ws: WebSocket): number | null {
    return ws.deserializeAttachment() as number | null;
  }

  private send(id: number, msg: ServerMsg): void {
    for (const ws of this.ctx.getWebSockets()) {
      if (this.playerOf(ws) !== id) continue;
      try { ws.send(JSON.stringify(msg)); } catch { /* closing: webSocketClose will follow */ }
    }
  }
}

/**
 * One per visitor address: caps how fast anyone can guess room codes or open rooms. Cloudflare's own rate
 * limiter was tried first and let 159 of 160 quick attempts through. Kept in memory only: nothing is stored.
 */
export class DoorObject extends DurableObject<Env> {
  private minute = 0;
  private count = 0;

  knock(): boolean {
    const now = Math.floor(Date.now() / 60_000);
    if (now !== this.minute) [this.minute, this.count] = [now, 0];
    return ++this.count <= KNOCKS_PER_MINUTE;
  }
}

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname !== '/api/play') return new Response('Not found', { status: 404 });
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
    if (!(await env.DOORS.getByName(request.headers.get('CF-Connecting-IP') ?? 'local').knock())) return new Response('Too many attempts, wait a minute', { status: 429 });

    const asked = url.searchParams.get('room');
    if (asked !== null) {
      const code = parseCode(asked);
      return code ? env.ROOMS.getByName(code).fetch(request) : new Response('Bad room code', { status: 400 });
    }
    for (let i = 0; i < 5; i++) {
      const code = Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[Math.floor(random() * CODE_ALPHABET.length)]).join('');
      const room = env.ROOMS.getByName(code);
      if (await room.open(code)) return room.fetch(request);
    }
    return new Response('No free room, try again', { status: 503 });
  },
} satisfies ExportedHandler<Env>;
