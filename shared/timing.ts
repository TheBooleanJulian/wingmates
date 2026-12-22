import type { GameEvent } from '../engine/index.ts';

// Every duration and camera number worth tuning in a playtest. Milliseconds unless noted.
export const T = {
  roll: 800,
  hop: 170, // per cell, so a 6 takes about a second
  jump: 420,
  fly: 950,
  launch: 600,
  bonk: 1000,
  home: 700,
  settle: 160, // toys shuffling over to share a cell
  botPause: 350, // before a bot rolls, and again before it moves
  onlyMovePause: 250, // before your move plays itself when just one plane can go
  noMovePause: 550,
  hurry: 5, // a tap plays the rest of the move this many times faster
  noHurry: 450, // but not a tap this soon after the move began or after another tap: that's just an eager finger
};

/** Toys at rest float a little. Height and sway are in toy sizes, speed in radians a second, tilt and turn in radians. The sway and turn are what shows from above. */
export const IDLE = { height: 0.075, sway: 0.045, speed: 1.9, tilt: 0.05, turn: 0.11, prop: 5 };

export const CAMERA = {
  /** How far the menu camera drifts to each side and up, in degrees, and the seconds one drift takes. */
  drift: 3.2,
  driftUp: 1,
  driftTime: 26,
  low: 35, // degrees above the table while a plane is moving
  over: 84, // near-overhead while nothing moves
  /** Stay low this long after a move, so back-to-back bot moves don't bob the camera. Your turn ignores it. */
  overAfter: 1500,
  /** Time constant of the swing between the two views, in seconds. */
  swing: 0.28,
  /** How far the low camera leans towards the action (0 to 1), and how much closer it gets. */
  lean: 0.55,
  closeUp: 0.72,
  bonkCloseUp: 0.55,
};

/** Online only. The server uses these, and playTime() below, to pace rooms. */
export const ONLINE = {
  turn: 30_000, // then the server plays a random legal move for you
  idleAfter: 2, // let the timer run out this many times in a row and a bot plays for you until you're back
  emoteGap: 1_500, // one emote per player in this time
  grace: 8_000, // a dropped player gets this long to come back before a bot plays their turns
  lobbyAway: 10 * 60_000, // time to go and paste the invite somewhere without losing your place
  queue: 20_000, // a public game starts this long after the first player, with bots in the empty seats
  fullTable: 3_000, // or this soon once four people are in
  publicAway: 15_000, // a public lobby doesn't wait long for someone who dropped
  emptyRoom: 30 * 60_000, // an empty room is kept (and paused) this long
};

/** How long the table takes to show these events, so the server doesn't run ahead of the animation. */
export function playTime(events: readonly GameEvent[]): number {
  let ms = T.settle;
  events.forEach((e, i) => {
    switch (e.type) {
      case 'rolled': ms += T.roll; break;
      case 'noMove': case 'forfeited': ms += T.noMovePause; break;
      case 'launched': ms += T.launch + 110; break;
      case 'moved': ms += T.hop * e.path.length; break;
      case 'jumped': ms += T.jump + 110; break;
      case 'flew': ms += T.fly + 110; break;
      case 'captured': if (events[i - 1]?.type !== 'captured') ms += T.bonk; break; // bonked together, fly together
      case 'home': ms += T.home + T.settle; break;
    }
  });
  return ms;
}
