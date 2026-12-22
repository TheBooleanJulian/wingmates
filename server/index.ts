// Cloudflare side: rooms and the public queue, each a Durable Object. Wallets are in Postgres, see store.ts.
//   GET  /api/play             open a private room       (WebSocket)
//   GET  /api/play?room=CODE   enter an existing room    (WebSocket)
//   GET  /api/play?queue       enter the next public game (WebSocket)
//   GET  /api/rooms            the open rooms
//   GET  /api/wallet           your Buttons and items    (this and the rest need "Authorization: Bearer <wallet key>")
//   POST /api/buy              { item }
//   POST /api/redeem           { code }    a bonus code
//   POST /api/solo/start       a game against bots begins
//   POST /api/solo/finish      { place, tally }
import { DurableObject } from 'cloudflare:workers';
import {
  CODE_ALPHABET, CODE_LENGTH, isWalletKey, parseClient, parseCode, type ErrorCode, type OpenRoom, type ServerMsg,
} from '../shared/protocol.ts';
import { cleanTally } from '../shared/goals.ts';
import { dress, owns } from '../shared/shop.ts';
import { Room, newRoom, type RoomData, type RoomIO } from './room.ts';
import { Store, withDb, type OldWallet } from './store.ts';
import { newWallet } from './wallet.ts';

interface Env {
  ROOMS: DurableObjectNamespace<RoomObject>;
  DOORS: DurableObjectNamespace<DoorObject>;
  QUEUE: DurableObjectNamespace<QueueObject>;
  WALLETS: DurableObjectNamespace<WalletObject>;
  HYPERDRIVE: Hyperdrive;
  /** Local tests only: below 1 runs rooms faster than real time. */
  PACE?: string;
}

/** Four players, plus a little room for reconnects that overlap. */
const MAX_SOCKETS = 12;
const MAX_PER_SECOND = 20;
/** Per visitor address and minute. */
const CONNECTIONS = 30, WALLET_CALLS = 60, CODES = 8, LISTS = 30;

/** Uniform in [0, 1), from the secure generator: nobody can work out the next roll from the last ones. */
const random = () => crypto.getRandomValues(new Uint32Array(1))[0]! / 2 ** 32;
const toHex = (bytes: Uint8Array) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');

/** Wallets are filed under a hash of their key, so nothing stored or logged can open one. */
async function walletId(key: string): Promise<string> {
  return toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key))));
}

function wallets<V>(env: Env, ctx: { waitUntil(p: Promise<unknown>): void }, work: (store: Store) => Promise<V>): Promise<V> {
  return withDb(env.HYPERDRIVE.connectionString, (p) => ctx.waitUntil(p), (sql) => work(new Store(sql, (id) => env.WALLETS.getByName(id).old())));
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
  /** One stub, so updates arrive in the order they were sent. */
  private readonly list: DurableObjectStub<QueueObject>;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.list = env.QUEUE.getByName('rooms');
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
        if (p?.wallet && (JSON.stringify(dress(msg.outfit, p.owned)) !== JSON.stringify(msg.outfit) || !owns(p.owned, `table:${msg.table}`))) {
          owned = await this.ownedBy(p.wallet) ?? p.owned;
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
        const paid = await wallets(this.env, this.ctx, (s) => s.award(o.wallet, o.receipt, o.place, o.againstPeople, o.tally));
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
    return { id, owned: await this.ownedBy(id) ?? [] };
  }

  /** Null if the database can't be reached: people can still play, in plain clothes, and are paid later. */
  private async ownedBy(id: string): Promise<string[] | null> {
    try {
      return (await wallets(this.env, this.ctx, (s) => s.view(id))).owned;
    } catch (e) {
      console.error('Looking up a wallet failed', e);
      return null;
    }
  }

  private async save(): Promise<void> {
    if (!this.room) return;
    const wake = this.room.wake(), advert = this.room.advert(), text = JSON.stringify(advert), { data } = this.room;
    if (text !== data.advert) {
      data.advert = text;
      this.ctx.waitUntil(this.list.list(data.code, advert).catch((e: unknown) => {
        console.error('Updating the list of open rooms failed; the next change tries again', e);
        data.advert = '';
      }));
    }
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

type Listed = Omit<OpenRoom, 'code'> & { at: number };
/** Rooms take themselves off the list; this is for one that somehow didn't. */
const LIST_FOR = 6 * 3600_000, LIST_MOST = 200, LIST_SHOWN = 20;

/** There are two: `main` remembers which public room is filling up (the room does the waiting and starting), `rooms` keeps the list of open rooms. */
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

  async list(code: string, room: Omit<OpenRoom, 'code'> | null): Promise<void> {
    const all = await this.listed();
    if (room) all.set(code, { ...room, at: all.get(code)?.at ?? Date.now() }); else all.delete(code);
    await this.ctx.storage.put('rooms', [...all].slice(-LIST_MOST));
  }

  /** The fullest rooms first, then the newest. */
  async rooms(): Promise<OpenRoom[]> {
    return [...await this.listed()].sort(([, a], [, b]) => b.players - a.players || b.at - a.at).slice(0, LIST_SHOWN)
      .map(([code, { host, players, bots, level }]) => ({ code, host, players, bots, level }));
  }

  private async listed(): Promise<Map<string, Listed>> {
    return new Map((await this.ctx.storage.get<[string, Listed][]>('rooms') ?? []).filter(([, r]) => Date.now() - r.at < LIST_FOR));
  }
}

/** Where wallets lived before Postgres. Only read, to move each one over the first time it's used. */
export class WalletObject extends DurableObject<Env> {
  async old(): Promise<OldWallet | null> {
    const w = await this.ctx.storage.get<OldWallet>('wallet');
    return w && (w.buttons || w.owned.length || w.winDay >= 0) ? { ...newWallet(), ...w } : null;
  }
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

async function openRooms(env: Env, ip: string): Promise<Response> {
  if (!(await env.DOORS.getByName(`rooms ${ip}`).knock(LISTS))) return say('Too many requests, wait a minute', 429);
  return Response.json(await env.QUEUE.getByName('rooms').rooms(), { headers: { 'Cache-Control': 'no-store' } });
}

async function wallet(request: Request, env: Env, ctx: ExecutionContext, path: string, ip: string): Promise<Response> {
  const key = request.headers.get('Authorization')?.replace(/^Bearer /, '');
  if (!isWalletKey(key)) return say('No wallet key', 401);
  if (!(await env.DOORS.getByName(`wallet ${ip}`).knock(WALLET_CALLS))) return say('Too many requests, wait a minute', 429);
  const id = await walletId(key), use = <V>(work: (s: Store) => Promise<V>) => wallets(env, ctx, work);
  if (path === '/api/wallet') return request.method === 'GET' ? Response.json(await use((s) => s.view(id)), { headers: { 'Cache-Control': 'no-store' } }) : say('Use GET', 405);
  if (request.method !== 'POST') return say('Use POST', 405);
  if (path === '/api/solo/start') {
    await use((s) => s.soloStart(id));
    return new Response(null, { status: 204 });
  }
  const text = await request.text();
  let body = null as { item?: unknown; place?: unknown; code?: unknown; tally?: unknown } | null;
  try { if (text.length < 300) body = JSON.parse(text) as typeof body; } catch { /* handled below */ }
  if (path === '/api/buy' && typeof body?.item === 'string') return Response.json(await use((s) => s.buy(id, body!.item as string)));
  if (path === '/api/redeem' && typeof body?.code === 'string') {
    if (!(await env.DOORS.getByName(`code ${ip}`).knock(CODES))) return say('Too many codes, wait a minute', 429);
    const code = body.code.toUpperCase().replace(/\s/g, '');
    return Response.json(/^[A-Z0-9-]{6,32}$/.test(code) ? await use((s) => s.redeem(id, code)) : { result: 'unknown' });
  }
  if (path === '/api/solo/finish' && [1, 2, 3, 4].includes(body?.place as number)) return Response.json({ result: await use((s) => s.soloFinish(id, body!.place as number, cleanTally(body!.tally))) });
  return say('Not understood', 400);
}

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const url = new URL(request.url), ip = request.headers.get('CF-Connecting-IP') ?? 'local';
    if (url.pathname === '/api/play') return play(request, env, url, ip);
    if (url.pathname === '/api/rooms') return request.method === 'GET' ? openRooms(env, ip) : say('Use GET', 405);
    if (['/api/wallet', '/api/buy', '/api/redeem', '/api/solo/start', '/api/solo/finish'].includes(url.pathname)) {
      return wallet(request, env, ctx, url.pathname, ip).catch((e: unknown) => {
        console.error('Wallet call failed', e);
        return say('The shop is closed for a moment', 503);
      });
    }
    return say('Not found', 404);
  },
} satisfies ExportedHandler<Env>;
