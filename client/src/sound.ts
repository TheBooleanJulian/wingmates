// Every sound is made here from tones and noise: no files to load or license. Soft and short, like felt on wood.
import { Music } from './music.ts';

/** How loud the music and the game's own sounds are; 0 is off. */
export interface Levels { music: number; effects: number }
/** Everything, only the game's own sounds, or nothing. */
export type Volume = 'all' | 'effects' | 'off';
export const VOLUMES: readonly Volume[] = ['off', 'all', 'effects'];
export type Sound = 'emote' | 'roll' | 'hop' | 'fly' | 'land' | 'bonk' | 'home' | 'win' | 'turn' | 'tap' | 'buttons';

export class Sounds {
  /** Chosen by the player, each from 0 to 1. */
  levels: Levels;
  music: Music | null = null;
  /** How often each sound was asked for while on. For tests. */
  readonly played: Partial<Record<Sound, number>> = {};
  private ctx: AudioContext | null = null;
  private outlet!: GainNode;
  private tune!: GainNode;
  private noise!: AudioBuffer;
  private last = new Map<Sound, number>();

  constructor(levels: Levels) {
    this.levels = levels;
    // Browsers only allow sound after a tap or a key.
    for (const e of ['pointerup', 'keydown'] as const) addEventListener(e, () => this.wake());
    document.addEventListener('visibilitychange', () => { if (document.hidden) void this.ctx?.suspend(); else this.wake(); });
  }

  get on(): boolean { return this.levels.music > 0 || this.levels.effects > 0; }
  get volume(): Volume { return this.levels.music > 0 ? 'all' : this.on ? 'effects' : 'off'; }

  set(levels: Levels): void {
    this.levels = levels;
    this.balance();
    if (this.on) this.wake(); else { this.music?.stop(); void this.ctx?.suspend(); }
  }

  private balance(): void {
    if (!this.ctx) return;
    this.outlet.gain.setTargetAtTime(this.levels.effects, this.ctx.currentTime, 0.02);
    this.tune.gain.setTargetAtTime(this.levels.music, this.ctx.currentTime, 0.02);
  }

  private wake(): void {
    if (!this.on || document.hidden) return;
    if (!this.ctx) {
      const c = this.ctx = new AudioContext(), volume = c.createGain(), limit = c.createDynamicsCompressor();
      volume.gain.value = 0.55;
      volume.connect(limit).connect(c.destination);
      this.outlet = c.createGain();
      this.tune = c.createGain();
      this.outlet.gain.value = this.levels.effects;
      this.tune.gain.value = this.levels.music;
      for (const g of [this.outlet, this.tune]) g.connect(volume);
      this.noise = c.createBuffer(1, c.sampleRate, c.sampleRate);
      this.music = new Music(c, this.tune);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state !== 'running') void this.ctx.resume();
    if (this.volume === 'all') this.music!.start(); else this.music!.stop();
  }

  /** `ms` is how long the animation takes, for sounds that follow one. */
  play(name: Sound, ms = 0): void {
    if (!this.levels.effects || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if (now - (this.last.get(name) ?? -1) < 0.05) return; // skipped animations would pile up
    this.last.set(name, now);
    this.played[name] = (this.played[name] ?? 0) + 1;
    const s = ms / 1000, r = 0.94 + Math.random() * 0.12;
    switch (name) {
      case 'roll': // the die's bounces, see Die.throwTo
        for (const [t, v] of [[0.44, 0.5], [0.72, 0.28], [0.97, 0.14]] as const) {
          this.hiss(t * s, 0.035, 1900 * r, v, 'bandpass');
          this.tone(t * s, 0.05, 430 * r, 260, v * 0.5);
        }
        return;
      case 'hop': this.tone(0, 0.09, 190 * r, 95, 0.34); return this.hiss(0, 0.05, 620, 0.16);
      case 'land': this.tone(0, 0.14, 140 * r, 60, 0.45); return this.hiss(0, 0.11, 480, 0.26);
      case 'fly': return this.propeller(s);
      case 'bonk':
        this.tone(0, 0.1, 230, 80, 0.6);
        this.hiss(0, 0.06, 900, 0.3);
        return this.tone(0.07, 0.42, 300, 780, 0.16, 'triangle');
      case 'home': return [659, 880].forEach((f, i) => this.chime(i * 0.11, f, 0.3));
      case 'win': return [523, 659, 784, 1047, 784, 1047].forEach((f, i) => this.chime(i * 0.13, f, 0.32));
      case 'turn': return this.chime(0, 587, 0.2);
      case 'emote': this.tone(0, 0.08, 420, 720, 0.22); return this.tone(0.07, 0.1, 640, 980, 0.14);
      case 'tap': return this.tone(0, 0.045, 620 * r, 380, 0.14);
      case 'buttons': return [0, 0.07, 0.15].forEach((t, i) => { this.chime(t, 1319 + i * 180, 0.1); this.hiss(t, 0.02, 3000, 0.1, 'bandpass'); });
    }
  }

  private fade(at: number, length: number, volume: number): GainNode {
    const g = this.ctx!.createGain(), t = this.ctx!.currentTime + at;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(volume, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + length);
    g.connect(this.outlet);
    return g;
  }

  private tone(at: number, length: number, from: number, to: number, volume: number, type: OscillatorType = 'sine'): void {
    const o = this.ctx!.createOscillator(), t = this.ctx!.currentTime + at;
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(to, t + length);
    o.connect(this.fade(at, length, volume));
    o.start(t);
    o.stop(t + length + 0.02);
  }

  private hiss(at: number, length: number, cutoff: number, volume: number, type: BiquadFilterType = 'lowpass'): void {
    const c = this.ctx!, n = c.createBufferSource(), f = c.createBiquadFilter(), t = c.currentTime + at;
    n.buffer = this.noise;
    f.type = type;
    f.frequency.value = cutoff;
    n.connect(f).connect(this.fade(at, length, volume));
    n.start(t, Math.random() * 0.8, length + 0.02);
  }

  /** A small wooden bar, struck softly. */
  private chime(at: number, pitch: number, volume: number): void {
    this.tone(at, 0.5, pitch, pitch, volume);
    this.tone(at, 0.09, pitch * 4, pitch * 4, volume * 0.25);
  }

  /** A toy motor that swells and fades with the flight. */
  private propeller(length: number): void {
    const c = this.ctx!, t = c.currentTime, end = t + Math.max(0.12, length);
    const motor = c.createOscillator(), flutter = c.createOscillator(), depth = c.createGain(), chop = c.createGain(), soft = c.createBiquadFilter(), swell = c.createGain();
    motor.type = 'sawtooth';
    motor.frequency.setValueAtTime(74, t);
    motor.frequency.linearRampToValueAtTime(112, t + (end - t) * 0.45);
    motor.frequency.linearRampToValueAtTime(70, end);
    flutter.frequency.value = 27;
    depth.gain.value = 0.45;
    chop.gain.value = 0.55;
    soft.type = 'lowpass';
    soft.frequency.value = 520;
    swell.gain.setValueAtTime(0.0001, t);
    swell.gain.linearRampToValueAtTime(0.2, t + (end - t) * 0.35);
    swell.gain.linearRampToValueAtTime(0.0001, end);
    flutter.connect(depth).connect(chop.gain);
    motor.connect(soft).connect(chop).connect(swell).connect(this.outlet);
    for (const o of [motor, flutter]) { o.start(t); o.stop(end); }
  }
}
