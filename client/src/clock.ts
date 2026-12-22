// Tweens on one game clock, so animation can be sped up or skipped as a whole.
export type Ease = (t: number) => number;
export const linear: Ease = (t) => t;
export const inOut: Ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2);
export const out: Ease = (t) => 1 - (1 - t) ** 3;

interface Tween { age: number; ms: number; step: (t: number) => void; done: () => void }

export class Clock {
  speed = 1;
  /** While true, every tween finishes at once. The director clears it when a move ends. */
  rush = false;
  private tweens = new Set<Tween>();

  tween(ms: number, step: (t: number) => void, ease: Ease = linear): Promise<void> {
    return new Promise((done) => this.tweens.add({ age: 0, ms, step: (t) => step(ease(t)), done }));
  }

  wait(ms: number): Promise<void> {
    return this.tween(ms, () => {});
  }

  clear(): void {
    this.tweens.clear();
  }

  update(ms: number): void {
    for (const tw of [...this.tweens]) {
      tw.age += ms * this.speed;
      const t = this.rush || tw.age >= tw.ms ? 1 : tw.age / tw.ms;
      tw.step(t);
      if (t === 1) {
        this.tweens.delete(tw);
        tw.done();
      }
    }
  }
}
