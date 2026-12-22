// The background tune: a slow music box over soft chords, written for the game and played note by note, so there's no file.
// Sixteen bars of 4/4 in C. Every other time round the tune rests and only the chords play, so it doesn't wear thin.
const BPM = 84;
export const BEAT = 60 / BPM;
export const BARS = 16;

const CHORDS: readonly (readonly [bass: number, ...rest: number[]])[] = [
  [48, 55, 60, 64], [45, 52, 60, 64], [41, 53, 57, 60], [43, 50, 59, 62], [48, 55, 60, 64], [40, 52, 59, 67], [41, 53, 57, 60], [43, 55, 59, 65],
  [45, 52, 60, 64], [41, 53, 60, 69], [48, 55, 60, 67], [43, 50, 59, 67], [50, 53, 57, 65], [40, 52, 59, 64], [41, 53, 57, 60], [43, 55, 59, 62],
];
/** One line per bar: [beat, MIDI note]. */
const TUNE: readonly (readonly (readonly [number, number])[])[] = [
  [[0, 76], [1, 79], [2, 84], [3, 79]], [[0, 81], [1.5, 79], [2, 76]], [[0, 77], [1, 76], [2, 74], [3, 72]], [[0, 74], [2, 67]],
  [[0, 76], [1, 79], [2, 84], [3, 86]], [[0, 88], [1.5, 86], [2, 83]], [[0, 84], [1, 81], [2, 77], [3, 81]], [[0, 79], [2, 74]],
  [[0, 72], [0.5, 76], [1, 81], [3, 79]], [[0, 77], [0.5, 81], [1, 84], [3, 81]], [[0, 79], [1, 76], [2, 72], [3, 76]], [[0, 74], [1, 79], [2, 83]],
  [[0, 81], [1, 77], [2, 74], [3, 77]], [[0, 79], [1, 76], [2, 71]], [[0, 72], [1, 74], [2, 77], [3, 81]], [[0, 79], [1, 77], [2, 74], [3, 71]],
];

export interface Note { beat: number; midi: number; part: 'bass' | 'chord' | 'tune' }

/** What bar `n` plays, counting from the start of the music. */
export function bar(n: number): Note[] {
  const at = n % BARS, [bass, ...rest] = CHORDS[at]!, round = Math.floor(n / BARS);
  return [
    { beat: 0, midi: bass, part: 'bass' },
    ...rest.map((midi, i): Note => ({ beat: 1 + i * 0.5, midi, part: 'chord' })),
    { beat: 3, midi: rest[1]!, part: 'chord' },
    ...(round % 2 ? [] : TUNE[at]!.map(([beat, midi]): Note => ({ beat, midi, part: 'tune' }))),
  ];
}

const VOLUME = { bass: 0.2, chord: 0.075, tune: 0.11 }, RING = { bass: 2.4, chord: 1.6, tune: 1.9 };

export class Music {
  private readonly ctx: BaseAudioContext;
  private readonly outlet: GainNode;
  private timer = 0;
  private next = 0;
  private startsAt = 0;

  constructor(ctx: BaseAudioContext, to: AudioNode) {
    this.ctx = ctx;
    this.outlet = ctx.createGain();
    this.outlet.gain.value = 0;
    this.outlet.connect(to);
  }

  start(): void {
    if (this.timer) return;
    this.startsAt = this.ctx.currentTime + 0.3 - this.next * 4 * BEAT; // carries on from the bar it stopped at
    this.fade(1, 1.5);
    this.fill();
    this.timer = window.setInterval(() => this.fill(), 500);
  }

  stop(): void {
    clearInterval(this.timer);
    this.timer = 0;
    this.fade(0, 0.25);
  }

  private fade(to: number, seconds: number): void {
    const { gain } = this.outlet, t = this.ctx.currentTime;
    gain.cancelScheduledValues(t);
    gain.setValueAtTime(gain.value, t);
    gain.linearRampToValueAtTime(to, t + seconds);
  }

  /** Hands over whole bars a little ahead of time; a slow page then can't make the tune stumble. */
  fill(ahead = 2): void {
    while (this.startsAt + this.next * 4 * BEAT < this.ctx.currentTime + ahead) {
      const at = this.startsAt + this.next * 4 * BEAT;
      if (at < this.ctx.currentTime - 1) { this.startsAt = this.ctx.currentTime + 0.1 - this.next * 4 * BEAT; continue; } // the page was asleep
      for (const n of bar(this.next)) this.note(at + n.beat * BEAT, n);
      this.next++;
    }
  }

  private note(at: number, { midi, part }: Note): void {
    const c = this.ctx, t = Math.max(at, c.currentTime), pitch = 440 * 2 ** ((midi - 69) / 12), g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(VOLUME[part], t + (part === 'tune' ? 0.006 : 0.03));
    g.gain.exponentialRampToValueAtTime(0.0001, t + RING[part]);
    g.connect(this.outlet);
    for (const [times, share] of part === 'tune' ? [[1, 1], [4, 0.12]] as const : [[1, 1]] as const) {
      const o = c.createOscillator(), s = c.createGain();
      o.type = part === 'chord' ? 'triangle' : 'sine';
      o.frequency.value = pitch * times;
      s.gain.value = share;
      o.connect(s).connect(g);
      o.start(t);
      o.stop(t + RING[part] + 0.05);
    }
  }
}
