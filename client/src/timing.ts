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
};

export const CAMERA = {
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
