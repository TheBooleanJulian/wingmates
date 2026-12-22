// npm run sim [seed]         -> one game, logged move by move
// npm run sim -- stats [n]   -> results over n games
import type { Difficulty, GameEvent, Seat } from '../engine/index.ts';
import { simulate } from './simulate.ts';

const NAMES = ['char_a', 'char_b', 'char_c', 'char_d'];
const where = (step: number) => (step === -1 ? 'hangar' : step === 0 ? 'pad' : step === 56 ? 'HOME' : step > 50 ? `home column ${step - 50}` : `step ${step}`);

function line(e: GameEvent): string {
  switch (e.type) {
    case 'rolled': return `${NAMES[e.seat]} rolls ${e.value}`;
    case 'forfeited': return '    third 6 in a row: turn lost';
    case 'noMove': return '    no legal move';
    case 'launched': return `    plane ${e.plane} launches`;
    case 'moved': return `    plane ${e.plane}: ${where(e.from)} -> ${where(e.path.at(-1)!)}${e.path.slice(0, -1).includes(56) ? ' (bounced)' : ''}`;
    case 'jumped': return `    plane ${e.plane} jumps to ${where(e.to)}`;
    case 'flew': return `    plane ${e.plane} takes the shortcut to ${where(e.to)}`;
    case 'captured': return `    BONK: ${NAMES[e.victim.seat]} plane ${e.victim.plane} goes back to its hangar`;
    case 'home': return `    plane ${e.plane} is home`;
    case 'finished': return `*** ${NAMES[e.seat]} finishes, place ${e.place}`;
    case 'turn': return e.extra ? '    rolls again' : '';
    case 'over': return `Final order: ${e.placements.map((s) => NAMES[s]).join(', ')}`;
  }
}

const seats: Seat[] = [0, 1, 2, 3];
const [mode, count] = process.argv.slice(2);
if (mode === 'stats') {
  const n = Number(count ?? 500);
  const levels: Difficulty[] = ['easy', 'normal', 'hard'];
  const wins = [0, 0, 0], played = [0, 0, 0];
  const turns: number[] = [];
  let captures = 0, flights = 0;
  for (let seed = 0; seed < n; seed++) {
    const lv = seats.map((s) => levels[(s + seed) % 3]!); // rotate levels round the seats
    const g = simulate({ seed, seats, levels: lv });
    lv.forEach((l) => played[levels.indexOf(l)]!++);
    wins[levels.indexOf(lv[g.state.placements[0]!]!)]!++;
    turns.push(g.rolls);
    captures += g.events.filter((e) => e.type === 'captured').length;
    flights += g.events.filter((e) => e.type === 'flew').length;
  }
  turns.sort((a, b) => a - b);
  console.log(`${n} four-player games`);
  levels.forEach((l, i) => console.log(`  ${l}: wins ${((100 * wins[i]!) / played[i]!).toFixed(1)}% of seats played (even = 25%)`));
  console.log(`  rolls per game: median ${turns[n >> 1]}, shortest ${turns[0]}, longest ${turns[n - 1]}`);
  console.log(`  per game: ${(captures / n).toFixed(1)} captures, ${(flights / n).toFixed(1)} shortcut flights`);
} else {
  const seed = Number(mode ?? 39);
  console.log(`Seed ${seed}; char_a hard, char_b normal, char_c normal, char_d easy\n`);
  const g = simulate({ seed, seats, levels: ['hard', 'normal', 'normal', 'easy'] });
  console.log(g.events.map(line).filter(Boolean).join('\n'));
  console.log(`\n${g.rolls} rolls`);
}
