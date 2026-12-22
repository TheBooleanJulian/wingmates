import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyMove, applyRoll, legalMoves, type GameEvent, type GameState, type Seat } from '../engine/index.ts';
import { checksum, cleanName, parseClient, parseCode, type ClientMsg, type ServerMsg } from '../shared/protocol.ts';
import { ONLINE, playTime } from '../shared/timing.ts';
import { Room, newRoom } from '../server/room.ts';

const outfit = { hat: 'none', wings: 'cream' } as const;

/** A room with a clock we control, and everything it sent. */
function table(seed = 1) {
  let now = 1_000_000, x = seed, tokens = 0;
  const sent: { to: number; msg: ServerMsg }[] = [];
  const io = {
    now: () => now,
    random: () => (x = (x * 48271) % 2147483647) / 2147483647,
    token: () => `secret-${++tokens}`,
    send: (to: number, msg: ServerMsg) => { sent.push({ to, msg: structuredClone(msg) }); },
    pace: 1,
  };
  let room = new Room(newRoom('ABC234', now), io);
  return {
    sent,
    get d() { return room.data; },
    get now() { return now; },
    join(name: string, seat: Seat, token?: string) {
      const r = room.join({ t: 'join', name, seat, outfit, ...(token ? { token } : {}) });
      return 'id' in r ? r.id : r.error;
    },
    say: (id: number, msg: ClientMsg) => room.handle(id, msg),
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
  t.say(ana, { t: 'me', name: 'X', seat: 2, outfit });
  t.say(ana, { t: 'me', name: 'X', seat: 1, outfit });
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
    else assert.ok(!text.includes('secret-'), text);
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
    '{"t":"me","name":"x","seat":4,"outfit":{"hat":"none","wings":"sky"}}', '{"t":"me","name":"x","seat":1,"outfit":{"hat":"__proto__","wings":"sky"}}',
    '{"t":"me","name":"x","seat":1}', `{"t":"start","pad":"${'x'.repeat(2000)}"}`,
  ];
  for (const b of bad) assert.equal(parseClient(b), null, b.slice(0, 80));
  assert.equal(parseClient(new ArrayBuffer(4)), null);
  assert.deepEqual(parseClient('{"t":"roll","seq":3,"value":6}'), { t: 'roll', seq: 3 }, 'a client cannot suggest its own roll');
  for (const t of ['start', 'sync', 'leave']) assert.deepEqual(parseClient(JSON.stringify({ t })), { t });
  assert.deepEqual(parseClient(JSON.stringify({ t: 'join', name: ' Ana ', seat: 1, outfit, token: 'k' })), { t: 'join', name: 'Ana', seat: 1, outfit, token: 'k' });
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
