import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyMove, applyRoll, legalMoves, type GameEvent, type GameState, type Seat } from '../engine/index.ts';
import { checksum, cleanName, parseClient, parseCode, type ClientMsg, type ServerMsg } from '../shared/protocol.ts';
import type { Outfit, Table } from '../shared/shop.ts';
import { ONLINE, playTime } from '../shared/timing.ts';
import { Room, newRoom } from '../server/room.ts';

const outfit = { hat: 'none', scarf: 'none', wings: 'cream', plane: 'classic', die: 'ivory' } as const;
const birch = 'birch' as const;

/** A room with a clock we control, and everything it sent. */
function table(seed = 1, open: 'private' | 'public' = 'private') {
  let now = 1_000_000, x = seed, tokens = 0;
  const sent: { to: number; msg: ServerMsg }[] = [];
  const io = {
    now: () => now,
    random: () => (x = (x * 48271) % 2147483647) / 2147483647,
    token: () => `secret-${++tokens}`,
    send: (to: number, msg: ServerMsg) => { sent.push({ to, msg: structuredClone(msg) }); },
    pace: 1,
  };
  let room = new Room(newRoom('ABC234', now, open), io);
  return {
    sent,
    get d() { return room.data; },
    get now() { return now; },
    join(name: string, seat: Seat, token?: string, wallet?: { id: string; owned: string[] }, wear: Outfit = outfit, cloth: Table = birch) {
      const r = room.join({ t: 'join', name, seat, outfit: wear, table: cloth, ...(token ? { token } : {}) }, wallet);
      return 'id' in r ? r.id : r.error;
    },
    say: (id: number, msg: ClientMsg, owned?: string[]) => room.handle(id, msg, owned),
    joinable: () => room.joinable(),
    advert: () => room.advert(),
    gone: (id: number) => room.gone(id),
    /** Moves time on, running every alarm on the way. Returns false once the room is deleted. */
    pass(ms: number): boolean {
      const end = now + ms;
      for (let w = room.wake(); w !== null && w <= end; w = room.wake()) {
        now = Math.max(now, w);
        if (!room.tick()) return false;
      }
      now = end;
      return true;
    },
    alarm() { now = Math.max(now, room.wake()!); return room.tick(); },
    wake: () => room.wake(),
    /** What happens when Cloudflare puts the room to sleep: only the stored data survives. */
    restart() { room = new Room(structuredClone(room.data), io); },
    last: <K extends ServerMsg['t']>(to: number, t: K) => sent.filter((s) => s.to === to && s.msg.t === t).at(-1)?.msg as Extract<ServerMsg, { t: K }> | undefined,
  };
}

/** Two people, Ana at seat 0 and Ben at seat 2, in a started game. */
function duel(seed?: number) {
  const t = table(seed);
  const ana = t.join('Ana', 0) as number, ben = t.join('Ben', 2) as number;
  t.say(ana, { t: 'start' });
  const mover = () => (t.d.game!.turn === 0 ? ana : ben);
  return { t, ana, ben, mover, other: () => (mover() === ana ? ben : ana) };
}

test('seats: a taken character moves you to a free one, and a fifth player is refused', () => {
  const t = table();
  t.join('A', 1);
  const b = t.join('B', 1) as number;
  assert.equal(t.last(b, 'room')!.you, 0);
  t.join('C', 2); t.join('D', 3);
  assert.equal(t.join('E', 0), 'full');
});

test('only the host sets the table and starts, and it takes two', () => {
  const t = table();
  const ana = t.join('Ana', 0) as number;
  t.say(ana, { t: 'start' });
  assert.equal(t.d.phase, 'lobby');
  const ben = t.join('Ben', 2) as number;
  t.say(ben, { t: 'table', bots: 2, level: 'hard' });
  t.say(ben, { t: 'start' });
  assert.deepEqual([t.d.bots, t.d.phase], [0, 'lobby']);
  t.say(ana, { t: 'table', bots: 3, level: 'hard' });
  assert.equal(t.d.bots, 2, 'no more bots than free seats');
  t.say(ana, { t: 'start' });
  assert.deepEqual(t.d.game!.seats, [0, 1, 2, 3]);
  assert.equal(t.join('Late', 1), 'started');
});

test('one person against one bot sit opposite each other', () => {
  const t = table();
  const ana = t.join('Ana', 1) as number;
  t.say(ana, { t: 'table', bots: 1, level: 'easy' });
  t.say(ana, { t: 'start' });
  assert.deepEqual(t.d.game!.seats, [1, 3]);
});

test('you cannot take a seat, or change outfit, once the game is on', () => {
  const { t, ana } = duel();
  t.say(ana, { t: 'me', name: 'X', seat: 2, outfit, table: birch });
  t.say(ana, { t: 'me', name: 'X', seat: 1, outfit, table: birch });
  assert.deepEqual(t.d.players.map((p) => [p.name, p.seat]), [['Ana', 0], ['Ben', 2]]);
});

test('acting out of turn, twice, late, or illegally does nothing', () => {
  const { t, mover, other } = duel();
  const before = checksum(t.d.game!);
  t.say(other(), { t: 'roll', seq: 0 });
  t.say(mover(), { t: 'move', seq: 0, plane: 0 }); // nothing rolled yet
  t.say(mover(), { t: 'roll', seq: 5 });
  assert.deepEqual([t.d.seq, checksum(t.d.game!)], [0, before]);
  const me = mover();
  t.say(me, { t: 'roll', seq: 0 });
  t.say(me, { t: 'roll', seq: 0 }); // double click
  assert.equal(t.d.seq, 1);
  while (t.d.game!.phase !== 'move' || legalMoves(t.d.game!, t.d.game!.die!).length === 4) t.alarm();
  const illegal = [0, 1, 2, 3].find((p) => !legalMoves(t.d.game!, t.d.game!.die!).includes(p))!;
  const seq = t.d.seq;
  t.say(mover(), { t: 'move', seq, plane: illegal });
  assert.equal(t.d.seq, seq);
});

test('nobody is ever sent another player\'s token, or anything about future dice', () => {
  const { t, ana, ben } = duel();
  t.pass(120_000);
  t.gone(ben);
  t.join('Ben', 2, 'secret-2');
  for (const { to, msg } of t.sent) {
    const text = JSON.stringify(msg);
    if (msg.t === 'joined') assert.equal(msg.token, to === ana ? 'secret-1' : 'secret-2');
    else assert.ok(!text.includes('secret-') && !text.includes('wallet'), text);
    if (msg.t === 'step') assert.deepEqual(Object.keys(msg).sort(), ['act', 'check', 'left', 'seq', 't']);
  }
});

test('a client replaying the steps with its own engine always matches the server', () => {
  for (const seed of [3, 4, 5]) {
    const { t, ana } = duel(seed);
    for (let i = 0; i < 5000 && t.d.phase === 'playing'; i++) { if (i % 7 === 0) t.restart(); t.alarm(); }
    assert.equal(t.d.phase, 'lobby', 'the game finished');
    let s: GameState = t.last(ana, 'game')!.state;
    let seq = 0;
    for (const { to, msg } of t.sent) {
      if (to !== ana || msg.t !== 'step') continue;
      s = ('roll' in msg.act ? applyRoll(s, msg.act.roll) : applyMove(s, msg.act.plane)).state;
      assert.equal(msg.seq, ++seq);
      assert.equal(checksum(s), msg.check);
    }
    assert.equal(s.phase, 'over');
    t.say(ana, { t: 'start' });
    assert.deepEqual([t.d.phase, t.d.games, t.d.seq], ['playing', 2, 0], 'and the room can play again');
  }
});

test('the timer plays for a silent player after 30 seconds, not before', () => {
  const { t, mover } = duel();
  assert.equal(t.last(mover(), 'game')!.left, ONLINE.turn);
  t.pass(ONLINE.turn - 1);
  assert.equal(t.d.seq, 0);
  t.pass(1);
  assert.equal(t.d.seq, 1);
});

test('time spent watching the animation does not eat into the turn', () => {
  const { t, mover } = duel();
  t.say(mover(), { t: 'roll', seq: 0 });
  assert.equal(t.d.game!.phase, 'roll', 'seed 1 opens with a roll that passes the turn');
  assert.ok(t.last(mover(), 'step')!.left! > ONLINE.turn + 1000);
});

test('a dropped player gets a grace period, then a bot, then their seat back', () => {
  const { t, mover } = duel();
  const p = mover(), token = t.d.players.find((q) => q.id === p)!.token, seat = t.d.game!.turn;
  t.gone(p);
  t.pass(ONLINE.grace);
  assert.equal(t.d.seq, 0);
  t.pass(1000);
  assert.equal(t.d.seq, 1);
  assert.equal(t.join('whoever', 1, token), p);
  assert.equal(t.last(p, 'room')!.you, seat);
  assert.equal(t.last(p, 'game')!.seq, t.d.seq);
  assert.equal(t.d.players.length, 2);
});

test('a wrong token gets nobody\'s seat', () => {
  const { t, ben } = duel();
  t.gone(ben);
  assert.equal(t.join('Mallory', 2, 'secret-9'), 'started');
});

test('leaving gives the seat to a bot for good', () => {
  const { t, ben } = duel();
  t.say(ben, { t: 'leave' });
  assert.equal(t.join('Ben', 2, 'secret-2'), 'started');
  t.pass(60_000);
  assert.ok(t.d.seq > 0);
});

test('an empty room pauses, resumes with a full turn, and is deleted after 30 minutes', () => {
  const { t, ana, ben } = duel();
  t.gone(ana); t.gone(ben);
  assert.ok(t.pass(ONLINE.emptyRoom - 1));
  assert.equal(t.d.seq, 0);
  t.join('Ana', 0, 'secret-1');
  if (t.d.game!.turn === 0) assert.equal(t.last(ana, 'game')!.left, ONLINE.turn);
  t.gone(ana);
  assert.equal(t.pass(ONLINE.emptyRoom), false);
});

test('a room nobody enters is deleted too', () => assert.equal(table().pass(ONLINE.emptyRoom), false));

test('in the lobby you can go and paste the link: your place is kept for 10 minutes', () => {
  const t = table();
  const ana = t.join('Ana', 0) as number, ben = t.join('Ben', 2) as number;
  t.gone(ana);
  assert.equal(t.last(ben, 'room')!.room.host, 2, 'someone present hosts meanwhile');
  t.pass(ONLINE.lobbyAway - 1);
  t.join('Ana', 0, 'secret-1');
  assert.equal(t.last(ben, 'room')!.room.host, 0);
  t.gone(ana);
  t.pass(ONLINE.lobbyAway);
  assert.equal(t.d.players.length, 1);
});

test('messages: only well-formed ones get through', () => {
  const bad = [
    '', 'null', '[]', '{', '"join"', '{"t":"nope"}', '{"t":"move","seq":0,"plane":4}', '{"t":"move","seq":0,"plane":"0"}',
    '{"t":"roll"}', '{"t":"roll","seq":-1}', '{"t":"table","bots":4,"level":"easy"}', '{"t":"table","bots":1,"level":"god"}',
    '{"t":"me","name":"x","seat":4,"outfit":{"hat":"none","wings":"sky"}}', '{"t":"me","name":"x"}', `{"t":"start","pad":"${'x'.repeat(2000)}"}`,
  ];
  for (const b of bad) assert.equal(parseClient(b), null, b.slice(0, 80));
  assert.equal(parseClient(new ArrayBuffer(4)), null);
  assert.deepEqual(parseClient('{"t":"roll","seq":3,"value":6}'), { t: 'roll', seq: 3 }, 'a client cannot suggest its own roll');
  for (const t of ['start', 'sync', 'leave']) assert.deepEqual(parseClient(JSON.stringify({ t })), { t });
  assert.deepEqual(parseClient(JSON.stringify({ t: 'join', name: ' Ana ', seat: 1, outfit, token: 'k' })), { t: 'join', name: 'Ana', seat: 1, outfit, table: birch, token: 'k' });
});

test('names are trimmed, stripped of control characters and capped; codes forgive spacing and case', () => {
  assert.equal(cleanName('  A\u0000n\u202Ea  B '), 'Ana B');
  assert.equal(cleanName('🐸'.repeat(40)), '🐸'.repeat(16));
  assert.equal(cleanName('\n'), 'Guest');
  assert.equal(cleanName(7), 'Guest');
  assert.equal(parseCode(' abc-234 '), 'ABC234');
  for (const c of ['ABC23', 'ABC2345', 'ABC10O', '']) assert.equal(parseCode(c), null);
});

test('playTime covers every animated event', () => {
  const s = 0 as Seat, ref = { seat: s, plane: 0 }, base = playTime([]);
  const captured = { type: 'captured', by: ref, victim: ref, step: 1 } as const;
  const events: GameEvent[] = [
    { type: 'rolled', seat: s, value: 1 }, { type: 'noMove', seat: s }, { type: 'forfeited', seat: s }, { type: 'launched', seat: s, plane: 0 },
    { type: 'moved', seat: s, plane: 0, from: 0, path: [1] }, { type: 'jumped', seat: s, plane: 0, from: 2, to: 6 },
    { type: 'flew', seat: s, plane: 0, from: 18, to: 30 }, captured, { type: 'home', seat: s, plane: 0 },
  ];
  for (const e of events) assert.ok(playTime([e]) > base, e.type);
  assert.equal(playTime([captured, captured]), playTime([captured]));
});

/** Plays the running game out; `active` players answer at once, everyone else is left to the timer or bots. */
function finish(t: ReturnType<typeof table>, active: number[]) {
  for (let i = 0; i < 6000 && t.d.phase === 'playing'; i++) {
    const g = t.d.game!, p = t.d.players.find((q) => q.seat === g.turn && active.includes(q.id));
    if (!p) { t.alarm(); continue; }
    const moves = g.phase === 'move' ? legalMoves(g, g.die!) : [];
    t.say(p.id, g.phase === 'roll' ? { t: 'roll', seq: t.d.seq } : { t: 'move', seq: t.d.seq, plane: moves[0]! });
  }
  assert.equal(t.d.phase, 'lobby', 'the game finished');
}
const purse = (id: string, owned: string[] = []) => ({ id, owned });

test('clothes you do not own come off, and ones you just bought go on', () => {
  const t = table();
  const fancy: Outfit = { hat: 'crown', scarf: 'mint', wings: 'sky', plane: 'classic', die: 'gold' };
  const ana = t.join('Ana', 0, undefined, purse('w1', ['scarf:mint']), fancy) as number;
  assert.deepEqual(t.d.players[0]!.outfit, { hat: 'none', scarf: 'mint', wings: 'sky', plane: 'classic', die: 'ivory' });
  t.say(ana, { t: 'me', name: 'Ana', seat: 0, outfit: fancy, table: birch });
  assert.equal(t.d.players[0]!.outfit.hat, 'none');
  t.say(ana, { t: 'me', name: 'Ana', seat: 0, outfit: fancy, table: birch }, ['scarf:mint', 'hat:crown']);
  assert.equal(t.d.players[0]!.outfit.hat, 'crown');
  t.join('Ben', 1, undefined, undefined, fancy);
  assert.deepEqual(t.d.players[1]!.outfit, { hat: 'none', scarf: 'none', wings: 'sky', plane: 'classic', die: 'ivory' }, 'no wallet, only free things');
});

test('a public game starts by itself after 20 seconds, with bots in the empty seats', () => {
  const t = table(1, 'public');
  assert.ok(t.joinable());
  const a = t.join('rude words', 0) as number;
  assert.match(t.d.players[0]!.name, /^[A-Z][a-z]+ [A-Z][a-z]+$/);
  t.say(a, { t: 'me', name: 'rude words', seat: 1, outfit, table: birch });
  assert.doesNotMatch(t.d.players[0]!.name, /rude/);
  assert.equal(t.last(a, 'room')!.room.host, null);
  t.say(a, { t: 'start' }); t.say(a, { t: 'table', bots: 3, level: 'easy' });
  t.pass(ONLINE.queue - 1000);
  assert.equal(t.d.phase, 'lobby');
  assert.ok(!t.joinable(), 'too late to send anyone else');
  t.pass(1000);
  assert.deepEqual([t.d.phase, t.d.game!.seats.length], ['playing', 4]);
});

test('four people start a public game early; it is used once', () => {
  const t = table(1, 'public');
  const all = [0, 1, 2, 3].map((s) => t.join('x', s as Seat) as number);
  assert.equal(new Set(t.d.players.map((p) => p.name)).size, 4);
  assert.ok(!t.joinable());
  t.pass(ONLINE.fullTable);
  assert.equal(t.d.phase, 'playing');
  finish(t, all);
  assert.ok(!t.joinable());
  t.say(all[0]!, { t: 'leave' });
  assert.equal(t.join('y', 0), 'started');
  t.pass(120_000);
  assert.equal(t.d.games, 1);
});

test('a public lobby drops people who left after 15 seconds, and the queue avoids abandoned ones', () => {
  const t = table(1, 'public');
  const a = t.join('a', 0) as number; t.join('b', 1);
  t.gone(a);
  t.pass(ONLINE.publicAway);
  assert.equal(t.d.players.length, 1);
  t.gone(t.d.players[0]!.id);
  assert.ok(!t.joinable());
  const unused = table(1, 'public');
  unused.pass(10_000);
  assert.ok(!unused.joinable(), 'nobody ever came');
});

test('pay: full between people, half against bots, by place, once per game', () => {
  const t = table();
  const ana = t.join('Ana', 0, undefined, purse('w1')) as number, ben = t.join('Ben', 2, undefined, purse('w2')) as number;
  t.say(ana, { t: 'start' });
  finish(t, [ana, ben]);
  assert.deepEqual(t.d.owed.map((o) => [o.wallet, o.place, o.againstPeople]).sort(), [['w1', t.d.game!.placements.indexOf(0) + 1, true], ['w2', t.d.game!.placements.indexOf(2) + 1, true]]);
  assert.ok(t.wake()! > t.now, 'an alarm will retry until paid');
  const first = t.d.owed[0]!.receipt;
  t.d.owed = [];
  t.say(ana, { t: 'start' });
  finish(t, [ana, ben]);
  assert.notEqual(t.d.owed[0]!.receipt, first);

  const solo = table();
  const one = solo.join('Ana', 0, undefined, purse('w1')) as number;
  solo.say(one, { t: 'table', bots: 3, level: 'easy' }); solo.say(one, { t: 'start' });
  finish(solo, [one]);
  assert.deepEqual(solo.d.owed.map((o) => o.againstPeople), [false]);
});

test('letting the timer play, leaving, or playing yourself does not pay as a game against people', () => {
  const idle = duelWith('w1', 'w2');
  finish(idle.t, [idle.ana]);
  assert.deepEqual(idle.t.d.owed.map((o) => [o.wallet, o.againstPeople]), [['w1', false]]);
  const quit = duelWith('w1', 'w2');
  quit.t.say(quit.ben, { t: 'leave' });
  finish(quit.t, [quit.ana]);
  assert.deepEqual(quit.t.d.owed.map((o) => [o.wallet, o.againstPeople]), [['w1', false]]);
});
function duelWith(a: string, b: string) {
  const t = table();
  const ana = t.join('Ana', 0, undefined, purse(a)) as number, ben = t.join('Ben', 2, undefined, purse(b)) as number;
  t.say(ana, { t: 'start' });
  return { t, ana, ben };
}

test('the same wallet cannot take two seats: it gets its first one back', () => {
  const t = table();
  const a = t.join('Ana', 0, undefined, purse('w1'));
  assert.equal(t.join('Ana again', 1, undefined, purse('w1')), a);
  assert.equal(t.d.players.length, 1);
});

test('pay that could not be delivered keeps an empty room alive for days, trying now and then', () => {
  const t = duelWith('w1', 'w2');
  finish(t.t, [t.ana, t.ben]);
  t.t.say(t.ana, { t: 'leave' }); t.t.say(t.ben, { t: 'leave' });
  t.t.pass(ONLINE.emptyRoom * 4);
  assert.equal(t.t.d.owed.length, 2);
  const next = t.t.wake()! - t.t.now;
  assert.ok(next > 60_000 && next <= 10 * 60_000, `next try in ${next} ms`);
  t.t.d.owed = [];
  assert.ok(t.t.wake()! <= t.t.now, 'once paid it can go');
});

test("a private game is played on the host's table, if they own it; public games leave it to each player", () => {
  const t = table(), wallet = (id: string, owned: string[]) => ({ id, owned });
  const ana = t.join('Ana', 0, undefined, wallet('w1', ['table:sakura']), outfit, 'sakura') as number, ben = t.join('Ben', 2, undefined, wallet('w2', []), outfit, 'marble') as number;
  const seen = () => t.last(ben as number, 'room')!.room.table;
  assert.equal(seen(), 'sakura');
  t.say(ana, { t: 'me', name: 'Ana', seat: 0, outfit, table: 'stars' });
  assert.equal(seen(), 'birch', 'not owned');
  t.say(ana, { t: 'me', name: 'Ana', seat: 0, outfit, table: 'stars' }, ['table:stars']);
  assert.equal(seen(), 'stars', 'just bought');
  t.say(ana, { t: 'start' });
  assert.equal(t.last(ben as number, 'game')!.table, 'stars');
  t.say(ana, { t: 'leave' });
  assert.equal(seen(), 'stars', 'the game keeps its table when the host goes');
});

test('someone who keeps letting the timer run out is played by a bot at once, until they are back', () => {
  const { t, ana, ben, mover } = duel();
  const idleId = mover(), seat = t.d.game!.turn, viewer = idleId === ana ? ben : ana;
  const seen = () => t.last(viewer, 'room')!.room.players.find((p) => p.seat === seat)!.idle;
  /** Their own turns pass by; the other one plays. */
  const until = (done: () => boolean) => {
    for (let i = 0; i < 400 && !done() && t.d.phase === 'playing'; i++) {
      const g = t.d.game!;
      if (g.turn !== seat && g.phase === 'roll') t.say(viewer, { t: 'roll', seq: t.d.seq });
      else if (g.turn !== seat && legalMoves(g, g.die!).length > 1) t.say(viewer, { t: 'move', seq: t.d.seq, plane: legalMoves(g, g.die!)[0]! });
      else t.alarm();
    }
    assert.ok(done());
  };
  assert.ok(!seen());
  until(seen);
  assert.equal(t.d.players.find((p) => p.seat === seat)!.idle, ONLINE.idleAfter);
  until(() => t.d.game!.turn === seat && t.d.game!.phase === 'roll');
  assert.ok(t.wake()! - Math.max(t.now, t.d.readyAt) < 1000, 'no more waiting for them');
  assert.equal(t.last(viewer, 'step')!.left, null);
  t.say(idleId, { t: 'back' });
  assert.ok(!seen());
  assert.ok(t.last(viewer, 'room')!.room.left! >= ONLINE.turn, 'a full turn again');
  t.restart();
  assert.ok(t.wake()! - t.now >= ONLINE.turn - 1);
});

test('playing in time keeps the count at zero', () => {
  const { t, mover } = duel();
  const id = mover(), p = t.d.players.find((q) => q.id === id)!;
  t.pass(ONLINE.turn + 1);
  assert.equal(p.idle, 1);
  p.idle = 1;
  while (t.d.phase === 'playing' && !(mover() === id && t.d.game!.phase === 'roll')) t.alarm();
  t.say(id, { t: 'roll', seq: t.d.seq });
  assert.equal(p.idle, 0);
});

test('emotes reach everyone, one at a time, and only known ones', () => {
  const { t, ana, ben } = duel();
  const got = (id: number) => t.sent.filter((s) => s.to === id && s.msg.t === 'emote').length;
  for (let i = 0; i < 5; i++) t.say(ana, { t: 'emote', emote: 'laugh' });
  assert.deepEqual([got(ana), got(ben)], [1, 1]);
  assert.deepEqual(t.last(ben, 'emote'), { t: 'emote', seat: 0, emote: 'laugh' });
  t.say(ben, { t: 'emote', emote: 'cry' });
  assert.equal(got(ana), 2, "one player's pause is not another's");
  t.pass(ONLINE.emoteGap);
  t.say(ana, { t: 'emote', emote: 'love' });
  assert.equal(got(ben), 3);
  assert.deepEqual(parseClient('{"t":"emote","emote":"wow","text":"hi"}'), { t: 'emote', emote: 'wow' });
  for (const bad of ['"hello"', '7', 'null', '["wow"]', '"toString"']) assert.equal(parseClient(`{"t":"emote","emote":${bad}}`), null, bad);
  assert.deepEqual(parseClient('{"t":"back"}'), { t: 'back' });
});

test('the host can open a room to anyone; it is on the list only while there is a seat to take', () => {
  const t = table(3), ana = t.join('Ana Tan', 0) as number;
  assert.equal(t.advert(), null);
  t.say(ana, { t: 'list', on: true });
  const ad = t.advert()!;
  assert.equal(ad.players, 1);
  assert.notEqual(ad.host, 'Ana Tan');
  const ben = t.join('Rude Words', 1) as number;
  t.say(ben, { t: 'list', on: false });
  assert.equal(t.advert()!.players, 2, "a guest can't take it off");
  const last = JSON.stringify(t.last(ben, 'room'));
  assert.ok(!last.includes('Ana Tan') && !JSON.stringify(t.last(ana, 'room')).includes('Rude'), 'strangers see given names');
  t.say(ben, { t: 'me', name: 'Ruder', seat: 1, outfit, table: birch });
  assert.ok(!JSON.stringify(t.last(ana, 'room')).includes('Ruder'));
  t.say(ana, { t: 'list', on: false });
  assert.equal(t.advert(), null);
  assert.ok(!JSON.stringify(t.last(ben, 'room')).includes('Ana Tan'), 'closing it again reveals nothing');
  t.say(ana, { t: 'list', on: true });
  t.gone(ana); t.gone(ben);
  assert.equal(t.advert(), null, 'nobody home');
  t.join('Ana Tan', 0, 'secret-1');
  assert.ok(t.advert());
  t.join('C', 2); t.join('D', 3);
  assert.equal(t.advert(), null, 'full');
  t.say(ana, { t: 'start' });
  assert.equal(t.d.phase, 'playing');
  t.say(ana, { t: 'list', on: false });
  assert.ok(t.d.listed, 'not during a game');
});

test('a finished game says what each player did, without what a bot did for them', () => {
  const { t, ana, ben } = duel(5);
  const count = { 0: 0, 2: 0 } as Record<number, number>;
  t.d.players[0]!.wallet = 'w1'; t.d.players[1]!.wallet = 'w2';
  while (t.d.phase === 'playing') {
    const g = t.d.game!, id = g.turn === 0 ? ana : ben, before = g;
    if (g.phase === 'roll') t.say(id, { t: 'roll', seq: t.d.seq });
    else if (legalMoves(g, g.die!).length > 1) t.say(id, { t: 'move', seq: t.d.seq, plane: legalMoves(g, g.die!)[0]! });
    else t.alarm();
    if (before.phase === 'move') count[before.turn]! += t.d.game!.planes[before.turn]!.filter((s, i) => s >= 0 && before.planes[before.turn]![i]! < 0).length;
  }
  for (const o of t.d.owed) assert.equal(o.tally!.launches, count[o.wallet === 'w1' ? 0 : 2]);
  assert.equal(Math.max(...t.d.owed.map((o) => o.tally!.homes)), 4);
});
