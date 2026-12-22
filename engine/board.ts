// Board topology and layout for the standard Aeroplane Chess board. Pure data and maths.
//
// A plane's position is its own `step` along its seat's route:
//   -1       in the hangar
//    0       on the launch pad (off the main track)
//    1..50   on the shared 52-cell track
//   51..55   in its home column
//   56       home (centre)

export type Seat = 0 | 1 | 2 | 3;
export const SEATS: readonly Seat[] = [0, 1, 2, 3];

export const TRACK = 52;
export const HANGAR = -1;
export const PAD = 0;
export const LAST_TRACK = 50;
export const HOME = 56;
export const FLIGHT_FROM = 18;
export const FLIGHT_TO = 30;
/** Step (on the opposite seat's route) of the home-column cell a shortcut flies over. */
export const FLIGHT_CROSSES = 53;

/** Shared track cell (0..51) for a seat's step, or null when the plane isn't on the track. */
export function trackCell(seat: Seat, step: number): number | null {
  if (step < 1 || step > LAST_TRACK) return null;
  return (13 * seat + step - 1) % TRACK;
}

/** Which seat's colour a track cell is painted. */
export function cellColour(cell: number): Seat {
  return ((cell + 3) % 4) as Seat;
}

export function isOwnColour(seat: Seat, step: number): boolean {
  const cell = trackCell(seat, step);
  return cell !== null && cellColour(cell) === seat;
}

export function oppositeSeat(seat: Seat): Seat {
  return ((seat + 2) % 4) as Seat;
}

export interface Point { x: number; y: number }

// Layout in cell units, centre at the origin, y up. Play runs clockwise. Seat 0 sits at the bottom.
// One quarter of the track, starting at seat 0's entry cell; the others are rotations of it.
const QUARTER: readonly Point[] = [
  { x: -3, y: -7 }, { x: -3, y: -6 }, { x: -3, y: -5 }, { x: -3, y: -4 },
  { x: -4, y: -3 }, { x: -5, y: -3 }, { x: -6, y: -3 }, { x: -7, y: -3 },
  { x: -7, y: -2 }, { x: -7, y: -1 }, { x: -7, y: 0 }, { x: -7, y: 1 }, { x: -7, y: 2 },
];

/** Rotate a seat-0 point clockwise by 90 degrees per seat. */
function rotate(p: Point, turns: number): Point {
  let { x, y } = p;
  for (let i = 0; i < turns; i++) [x, y] = [y, -x];
  return { x: x + 0, y: y + 0 }; // + 0 turns -0 into 0
}

export function cellPoint(cell: number): Point {
  return rotate(QUARTER[cell % 13]!, Math.floor(cell / 13));
}

/** Where a plane stands. `plane` (0..3) picks its hangar bay. */
export function stepPoint(seat: Seat, step: number, plane = 0): Point {
  if (step === HANGAR) {
    return rotate({ x: -5.96 + (plane % 2 ? 0.68 : -0.68), y: -5.96 + (plane > 1 ? 0.68 : -0.68) }, seat);
  }
  if (step === PAD) return rotate({ x: -3.98, y: -7 }, seat);
  const cell = trackCell(seat, step);
  if (cell !== null) return cellPoint(cell);
  return rotate({ x: 0, y: step - 57 }, seat); // 51 -> -6 ... 56 -> -1
}
