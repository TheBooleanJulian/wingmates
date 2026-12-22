// Cloudflare side: rooms, the public queue and wallets, each a Durable Object.
//   GET  /api/play             open a private room       (WebSocket)
//   GET  /api/play?room=CODE   enter an existing room    (WebSocket)
//   GET  /api/play?queue       enter the next public game (WebSocket)
//   GET  /api/wallet           your Buttons and items    (these four need "Authorization: Bearer <wallet key>")
//   POST /api/buy              { item }
//   POST /api/solo/start       a game against bots begins
//   POST /api/solo/finish      { place }
import { DurableObject } from 'cloudflare:workers';
import {
  CODE_ALPHABET, CODE_LENGTH, isWalletKey, parseClient, parseCode, type ErrorCode, type ServerMsg,
} from '../shared/protocol.ts';
import { dress, type Paid, type WalletView } from '../shared/shop.ts';
import { Room, newRoom, type RoomData, type RoomIO } from './room.ts';
import { award, buy, newWallet, soloFinish, soloStart, viewOf, type Wallet } from './wallet.ts';

interface Env {
  ROOMS: DurableObjectNamespace<RoomObject>;
  DOORS: DurableObjectNamespace<DoorObject>;
  QUEUE: DurableObjectNamespace<QueueObject>;
  WALLETS: DurableObjectNamespace<WalletObject>;
  /** Local tests only: below 1 runs rooms faster than real time. */
  PACE?: string;
}

/** Four players, plus a little room for reconnects that overlap. */
const MAX_SOCKETS = 12;
const MAX_PER_SECOND = 20;
/** Per visitor address and minute. */
const CONNECTIONS = 30, WALLET_CALLS = 60;

/** Uniform in [0, 1), from the secure generator: nobody can work out the next roll from the last ones. */
const random = () => crypto.getRandomValues(new Uint32Array(1))[0]! / 2 ** 32;
const toHex = (bytes: Uint8Array) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');

/** Wallets are filed under a hash of their key, so nothing stored or logged can open one. */
async function walletId(key: string): Promise<string> {
  return toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key))));
}

async function openRoom(env: Env, open: RoomData['open']): Promise<string | null> {
  for (let i = 0; i < 5; i++) {
    const code = Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[Math.floor(random() * CODE_ALPHABET.length)]).join('');
    if (await env.ROOMS.getByName(code).open(code, open)) return code;
  }
  return null;
}

export class RoomObject extends DurableObject<Env> {
  private room: Room | null = null;
  private readonly heard = new WeakMap<WebSocket, { second: number; count: number }>();
  /** Latest change of clothes per player, so a slow wallet lookup can't bring back an older one. */
  private readonly changes = new Map<number, number>();
  private readonly io: RoomIO;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.io = {
      now: Date.now, random, token: () => toHex(crypto.getRandomValues(new Uint8Array(16))),
      pace: Number(env.PACE) || 1, send: (id, msg) => this.send(id, msg),
    };
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong')); // answered without waking the room
    void ctx.blockConcurrencyWhile(async () => {
      const data = await ctx.storage.get<RoomData>('room');
      if (data) this.room = new Room({ ...newRoom(data.code, Date.now()), ...data }, this.io); // fills in anything an older version didn't store
    });
  }

  /** Claims this code for a new room; false if it's in use. */
  async open(code: string, open: RoomData['open']): Promise<boolean> {
    if (this.room) return false;
    this.room = new Room(newRoom(code, Date.now(), open), this.io);
    await this.save();
    return true;
  }

  joinable(): boolean {
    return this.room?.joinable() ?? false;
  }

  override async fetch(): Promise<Response> {
    const { 0: client, 1: server } = new WebSocketPair();
    const refuse: ErrorCode | null = !this.room ? 'not-found' : this.ctx.getWebSockets().length >= MAX_SOCKETS ? 'busy' : null;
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
      let owned: string[] | undefined;
      if (msg.t === 'me') {
        const change = (this.changes.get(id) ?? 0) + 1;
        this.changes.set(id, change);
        // Wearing something this room hasn't seen them own: perhaps they just bought it.
        const p = this.room.data.players.find((q) => q.id === id);
        if (p?.wallet && JSON.stringify(dress(msg.outfit, p.owned)) !== JSON.stringify(msg.outfit)) {
          owned = (await this.env.WALLETS.getByName(p.wallet).view()).owned;
          if (this.changes.get(id) !== change) return;
        }
      }
      this.room.handle(id, msg, owned);
      if (msg.t === 'leave') {
        ws.serializeAttachment(null);
        ws.close(1000, 'left');
      }
    } else if (msg.t === 'join') {
      const wallet = msg.wallet ? await this.walletOf(msg.wallet) : null;
      if (this.playerOf(ws) !== null) return; // joined twice while we looked
      // The socket must be tied to the player before join() sends to them.
      const before = this.room.returning(msg.token, wallet?.id);
      for (const old of this.ctx.getWebSockets()) {
        if (before && this.playerOf(old) === before.id) { // the same seat opened in a second tab
          old.serializeAttachment(null);
          try {
            old.send(JSON.stringify({ t: 'replaced' } satisfies ServerMsg));
            old.close(1000, 'replaced');
          } catch { /* that connection is already gone */ }
        }
      }
      ws.serializeAttachment(before?.id ?? this.room.data.nextId);
      const joined = this.room.join(msg, wallet);
      if ('error' in joined) {
        ws.serializeAttachment(null);
        ws.send(JSON.stringify({ t: 'error', code: joined.error } satisfies ServerMsg));
        return ws.close(1000, joined.error);
      }
    } else {
      return ws.close(1008, 'join first');
    }
    await this.save();
    await this.payOut();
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
    if (this.room.tick()) {
      await this.save();
      return this.payOut();
    }
    this.room = null;
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }

  /** Pays what finished games owe. The list is stored first and wallets ignore repeats, so nothing is lost or paid twice. */
  private async payOut(): Promise<void> {
    if (!this.room?.data.owed.length) return;
    for (const o of [...this.room.data.owed]) {
      try {
        const paid = await this.env.WALLETS.getByName(o.wallet).award(o.receipt, o.place, o.againstPeople);
        if (!this.room) return;
        this.room.data.owed = this.room.data.owed.filter((q) => q.wallet !== o.wallet || q.receipt !== o.receipt);
        if (paid) this.send(o.player, { t: 'paid', paid });
      } catch (e) {
        console.error('Paying a wallet failed; the alarm will retry', e);
      }
    }
    await this.save();
  }

  private async walletOf(key: string): Promise<{ id: string; owned: string[] }> {
    const id = await walletId(key);
    return { id, owned: (await this.env.WALLETS.getByName(id).view()).owned };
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

/** There is one: it remembers which public room is filling up. The room does the waiting and starting. */
export class QueueObject extends DurableObject<Env> {
  private turn: Promise<unknown> = Promise.resolve();

  /** One caller at a time, or two people arriving together would each open a room. */
  assign(): Promise<string | null> {
    const next = this.turn.then(() => this.pick());
    this.turn = next.catch(() => null);
    return next;
  }

  private async pick(): Promise<string | null> {
    const filling = await this.ctx.storage.get<string>('filling');
    if (filling && await this.env.ROOMS.getByName(filling).joinable()) return filling;
    const code = await openRoom(this.env, 'public');
    if (code) await this.ctx.storage.put('filling', code);
    return code;
  }
}

/** One per player. Nothing is stored until there's something to keep. */
export class WalletObject extends DurableObject<Env> {
  private async use<V>(fn: (w: Wallet, now: number) => V, save = true): Promise<V> {
    // Storage reads and writes hold back other calls, so two purchases can't spend the same Buttons.
    const w = { ...newWallet(), ...await this.ctx.storage.get<Wallet>('wallet') };
    const result = fn(w, Date.now());
    if (save) await this.ctx.storage.put('wallet', w);
    return result;
  }

  view(): Promise<WalletView> { return this.use(viewOf, false); }
  award(receipt: string, place: number, againstPeople: boolean): Promise<Paid | null> { return this.use((w, now) => award(w, receipt, place, againstPeople, now)); }
  buy(item: string) { return this.use((w, now) => ({ result: buy(w, item), wallet: viewOf(w, now) })); }
  soloStart(): Promise<void> { return this.use(soloStart); }
  soloFinish(place: number) { return this.use((w, now) => soloFinish(w, place, now)); }
}

/**
 * One per visitor address: caps how fast anyone can guess room codes, open rooms or call wallets. Cloudflare's own
 * rate limiter was tried first and let 159 of 160 quick attempts through. Kept in memory only: nothing is stored.
 */
export class DoorObject extends DurableObject<Env> {
  private minute = 0;
  private count = 0;

  knock(limit: number): boolean {
    const now = Math.floor(Date.now() / 60_000);
    if (now !== this.minute) [this.minute, this.count] = [now, 0];
    return ++this.count <= limit;
  }
}

const say = (text: string, status: number) => new Response(text, { status });

async function play(request: Request, env: Env, url: URL, ip: string): Promise<Response> {
  if (request.headers.get('Upgrade') !== 'websocket') return say('Expected a WebSocket', 426);
  if (!(await env.DOORS.getByName(ip).knock(CONNECTIONS))) return say('Too many attempts, wait a minute', 429);
  const asked = url.searchParams.get('room');
  if (asked !== null && !parseCode(asked)) return say('Bad room code', 400);
  const code = asked !== null ? parseCode(asked)
    : url.searchParams.has('queue') ? await env.QUEUE.getByName('main').assign() : await openRoom(env, 'private');
  return code ? env.ROOMS.getByName(code).fetch(request) : say('No free room, try again', 503);
}

async function wallet(request: Request, env: Env, path: string, ip: string): Promise<Response> {
  const key = request.headers.get('Authorization')?.replace(/^Bearer /, '');
  if (!isWalletKey(key)) return say('No wallet key', 401);
  if (!(await env.DOORS.getByName(`wallet ${ip}`).knock(WALLET_CALLS))) return say('Too many requests, wait a minute', 429);
  const w = env.WALLETS.getByName(await walletId(key));
  if (path === '/api/wallet') return request.method === 'GET' ? Response.json(await w.view(), { headers: { 'Cache-Control': 'no-store' } }) : say('Use GET', 405);
  if (request.method !== 'POST') return say('Use POST', 405);
  if (path === '/api/solo/start') {
    await w.soloStart();
    return new Response(null, { status: 204 });
  }
  const text = await request.text();
  let body = null as { item?: unknown; place?: unknown } | null;
  try { if (text.length < 200) body = JSON.parse(text) as typeof body; } catch { /* handled below */ }
  if (path === '/api/buy' && typeof body?.item === 'string') return Response.json(await w.buy(body.item));
  if (path === '/api/solo/finish' && [1, 2, 3, 4].includes(body?.place as number)) return Response.json({ result: await w.soloFinish(body!.place as number) });
  return say('Not understood', 400);
}

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url), ip = request.headers.get('CF-Connecting-IP') ?? 'local';
    if (url.pathname === '/api/play') return play(request, env, url, ip);
    if (['/api/wallet', '/api/buy', '/api/solo/start', '/api/solo/finish'].includes(url.pathname)) return wallet(request, env, url.pathname, ip);
    return say('Not found', 404);
  },
} satisfies ExportedHandler<Env>;
