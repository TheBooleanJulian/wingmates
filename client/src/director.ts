// Runs a game: asks people or bots for decisions, steps the engine, and plays its events on the table.
import * as THREE from 'three';
import {
  HOME, applyMove, applyRoll, chooseMove, createGame, legalMoves, nextDie, seedRng, stepPoint,
  type Difficulty, type GameEvent, type GameState, type Seat,
} from '../../engine/index.ts';
import { inOut, linear, out, type Clock } from './clock.ts';
import type { Stage } from './stage.ts';
import { world } from './stage.ts';
import { TOY_SCALE, type Toy, type ToyBox } from './toys.ts';
import { CAMERA, T } from './timing.ts';
import type { Outfit } from './roster.ts';

export interface Setup { seats: Seat[]; humans: Seat[]; level: Difficulty; outfits: Outfit[]; seed: number }

/** What the director needs from the interface. */
export interface Table {
  turn(seat: Seat, human: boolean): void;
  say(event: GameEvent): void;
  progress(state: GameState): void;
  askRoll(seat: Seat): Promise<void>;
  askMove(seat: Seat, moves: number[]): Promise<number>;
}

interface Pose { at: THREE.Vector3; yaw: number; scale: number }

export class Director {
  state: GameState;
  readonly toys: Toy[][];
  private steps: number[][];
  private stopped = false;
  private lowUntil = 0;
  private readonly stage: Stage;
  private readonly clock: Clock;
  private readonly table: Table;
  private readonly setup: Setup;

  constructor(stage: Stage, clock: Clock, box: ToyBox, table: Table, setup: Setup) {
    [this.stage, this.clock, this.table, this.setup] = [stage, clock, table, setup];
    this.state = createGame(setup.seats, {}, setup.seats[setup.seed % setup.seats.length]);
    this.steps = this.state.planes.map((p) => [...p]);
    this.toys = ([0, 1, 2, 3] as Seat[]).map((seat) => (setup.seats.includes(seat) ? [0, 1, 2, 3].map(() => box.make(seat, setup.outfits[seat]!)) : []));
    this.toys.flat().forEach((t) => stage.scene.add(t.root));
    this.eachToy((toy, seat, plane) => {
      const p = this.pose(seat, plane);
      toy.root.position.copy(p.at);
      toy.root.rotation.y = p.yaw;
    });
  }

  stop(): void {
    this.stopped = true;
    this.toys.flat().forEach((t) => this.stage.scene.remove(t.root));
    this.stage.die.group.visible = false;
    this.stage.showRings([]);
  }

  /** Per-frame: drop back to the overhead view once the table has been still for a while. */
  tick(now: number): void {
    if (this.stage.view === 'low' && now > this.lowUntil) this.stage.view = 'over';
  }

  /** Plays to the end and returns the final state, or null if stopped early. */
  async run(): Promise<GameState | null> {
    let dice = seedRng(this.setup.seed);
    let mind = seedRng(this.setup.seed ^ 0x5bd1e995);
    this.stage.view = 'over';
    this.table.progress(this.state);
    while (this.state.phase !== 'over') {
      const seat = this.state.turn;
      const human = this.setup.humans.includes(seat);
      let result;
      if (this.state.phase === 'roll') {
        this.table.turn(seat, human);
        if (human) {
          this.stage.view = 'over';
          await this.table.askRoll(seat);
        } else {
          await this.clock.wait(T.botPause);
        }
        if (this.stopped) return null;
        let value: number;
        [value, dice] = nextDie(dice);
        result = applyRoll(this.state, value);
      } else {
        const moves = legalMoves(this.state, this.state.die!);
        let plane = moves[0]!;
        if (!human) {
          [plane, mind] = chooseMove(this.state, this.setup.level, mind);
          await this.clock.wait(T.botPause);
        } else if (moves.length > 1) {
          this.stage.view = 'over';
          plane = await this.table.askMove(seat, moves);
        } else {
          await this.clock.wait(T.onlyMovePause);
        }
        if (this.stopped) return null;
        result = applyMove(this.state, plane);
      }
      this.state = result.state;
      await this.play(result.events);
      if (this.stopped) return null;
      this.clock.rush = false;
      this.table.progress(this.state);
    }
    return this.state;
  }

  private async play(events: GameEvent[]): Promise<void> {
    for (let i = 0; i < events.length; i++) {
      const e = events[i]!;
      this.table.say(e);
      if (e.type === 'captured') { // everyone bonked at one stop flies home together
        const all = [e];
        while (events[i + 1]?.type === 'captured') all.push(events[++i] as typeof e);
        await Promise.all(all.map((c) => this.bonk(c.victim.seat, c.victim.plane)));
      } else {
        await this.playOne(e);
      }
      if (this.stopped) return;
    }
    await this.settle();
  }

  private async playOne(e: GameEvent): Promise<void> {
    const { clock, stage } = this;
    switch (e.type) {
      case 'rolled':
        await clock.tween(T.roll, stage.die.throwTo(e.seat, e.value));
        return;
      case 'noMove':
      case 'forfeited':
        await clock.wait(T.noMovePause);
        return;
      case 'launched':
        await this.arc(e.seat, e.plane, 0, T.launch, 0.9);
        return;
      case 'moved':
        this.toys[e.seat]![e.plane]!.spin = 22;
        for (const step of e.path) await this.hop(e.seat, e.plane, step);
        this.toys[e.seat]![e.plane]!.spin = 0;
        return;
      case 'jumped':
        await this.arc(e.seat, e.plane, e.to, T.jump, 0.95);
        return;
      case 'flew':
        await this.arc(e.seat, e.plane, e.to, T.fly, 1.7);
        return;
      case 'home': {
        const toy = this.toys[e.seat]![e.plane]!;
        await this.settle();
        const y = toy.root.position.y;
        await clock.tween(T.home, (t) => {
          toy.root.position.y = y + Math.abs(Math.sin(t * Math.PI * 2)) * 0.8 * (1 - t);
          toy.body.rotation.y = inOut(t) * Math.PI * 2;
        });
        toy.body.rotation.y = 0;
        return;
      }
      case 'finished':
        stage.celebrate(new THREE.Vector3());
        return;
      case 'over': {
        const winners = this.toys[e.placements[0]!]!;
        await clock.tween(1800, (t) => winners.forEach((toy, i) => {
          toy.root.position.y = Math.abs(Math.sin(t * Math.PI * 4 + i * 0.7)) * 0.7 * (1 - t);
        }));
      }
    }
  }

  private lookAt(at: THREE.Vector3, closeUp = CAMERA.closeUp): void {
    this.stage.view = 'low';
    this.stage.focus.copy(at);
    this.stage.closeUp = closeUp;
    this.lowUntil = performance.now() + CAMERA.overAfter;
  }

  private async hop(seat: Seat, plane: number, step: number): Promise<void> {
    const toy = this.toys[seat]![plane]!;
    const from = toy.root.position.clone(), to = world(stepPoint(seat, step)), size = toy.root.scale.x;
    this.steps[seat]![plane] = step;
    if (step === HOME) to.copy(this.pose(seat, plane).at);
    const yaw0 = toy.root.rotation.y, turn = shortTurn(yaw0, facing(from, to, yaw0));
    this.lookAt(to);
    await this.clock.tween(T.hop, (t) => {
      toy.root.position.lerpVectors(from, to, inOut(t));
      toy.root.position.y = 0.42 * 4 * t * (1 - t);
      toy.root.rotation.y = yaw0 + turn * Math.min(1, t * 1.6);
      toy.root.scale.setScalar(size + (TOY_SCALE - size) * t);
      toy.squash(1 + 0.16 * Math.sin(t * Math.PI) - 0.2 * Math.max(0, t - 0.8) * 5 * (1 - t) * 5);
    });
    toy.squash(1);
  }

  /** One flight through the air: launch, colour jump or shortcut. */
  private async arc(seat: Seat, plane: number, step: number, ms: number, height: number): Promise<void> {
    const toy = this.toys[seat]![plane]!;
    const from = toy.root.position.clone();
    this.steps[seat]![plane] = step;
    const to = world(stepPoint(seat, step));
    const yaw0 = toy.root.rotation.y, turn = shortTurn(yaw0, facing(from, to, yaw0));
    const end = this.pose(seat, plane).yaw;
    const land = shortTurn(yaw0 + turn, end);
    toy.spin = 34;
    await this.clock.tween(ms, (t) => {
      const k = inOut(t);
      toy.root.position.lerpVectors(from, to, k);
      toy.root.position.y = from.y * (1 - k) + height * 4 * k * (1 - k);
      toy.root.rotation.y = yaw0 + turn * Math.min(1, t * 3) + land * Math.max(0, t * 4 - 3);
      toy.body.rotation.x = -0.45 * Math.cos(k * Math.PI) * Math.sin(t * Math.PI); // nose up, then down
      toy.body.rotation.z = turn * 0.25 * Math.sin(t * Math.PI);
      this.lookAt(toy.root.position);
    });
    toy.body.rotation.set(0, 0, 0);
    toy.spin = 0;
    await this.clock.tween(110, (t) => toy.squash(1 - 0.2 * Math.sin(t * Math.PI)));
  }

  private async bonk(seat: Seat, plane: number): Promise<void> {
    const toy = this.toys[seat]![plane]!;
    const from = toy.root.position.clone();
    this.steps[seat]![plane] = -1;
    const home = this.pose(seat, plane);
    const yaw0 = toy.root.rotation.y, turn = shortTurn(yaw0, home.yaw), size = toy.root.scale.x;
    this.lookAt(from, CAMERA.bonkCloseUp);
    await this.clock.tween(T.bonk, (t) => {
      if (t < 0.16) { // squashed flat, then pinged away
        toy.squash(1 - 0.5 * Math.sin((t / 0.16) * Math.PI * 0.9));
        return;
      }
      const k = (t - 0.16) / 0.84;
      toy.squash(1);
      toy.root.position.lerpVectors(from, home.at, inOut(k));
      toy.root.position.y = 2.6 * 4 * k * (1 - k);
      toy.root.rotation.y = yaw0 + turn * k;
      toy.root.scale.setScalar(size + (home.scale - size) * k);
      toy.body.rotation.x = -out(k) * Math.PI * 4;
      this.lookAt(toy.root.position, CAMERA.closeUp);
    }, linear);
    toy.body.rotation.x = 0;
    toy.root.position.copy(home.at);
    void this.clock.tween(160, (t) => toy.squash(1 - 0.25 * Math.sin(t * Math.PI)));
  }

  /** Slide toys sharing a cell apart, and centre the ones that no longer share. */
  private async settle(): Promise<void> {
    const moves: { toy: Toy; from: Pose; to: Pose }[] = [];
    this.eachToy((toy, seat, plane) => {
      const to = this.pose(seat, plane);
      const from = { at: toy.root.position.clone(), yaw: toy.root.rotation.y, scale: toy.root.scale.x };
      const turn = shortTurn(from.yaw, to.yaw);
      if (from.at.distanceTo(to.at) + Math.abs(turn) + Math.abs(from.scale - to.scale) > 0.01) moves.push({ toy, from, to: { ...to, yaw: from.yaw + turn } });
    });
    if (!moves.length) return;
    await this.clock.tween(T.settle, (t) => {
      for (const { toy, from, to } of moves) {
        toy.root.position.lerpVectors(from.at, to.at, t);
        toy.root.rotation.y = from.yaw + (to.yaw - from.yaw) * t;
        toy.root.scale.setScalar(from.scale + (to.scale - from.scale) * t);
      }
    }, inOut);
  }

  /** Where a plane rests, given everyone else's place. */
  private pose(seat: Seat, plane: number): Pose {
    const step = this.steps[seat]![plane]!;
    const here = stepPoint(seat, step, plane), at = world(here);
    if (step < 0) return { at, yaw: 0.18 * (plane % 2 ? -1 : 1), scale: TOY_SCALE };
    if (step === HOME) { // a row of four on the seat's petal, facing the camera
      const across = new THREE.Vector3(-at.z, 0, at.x).normalize();
      return { at: at.multiplyScalar(1.12).addScaledVector(across, (plane - 1.5) * 0.52), yaw: 0, scale: TOY_SCALE * 0.6 };
    }
    const next = world(stepPoint(seat, step + 1));
    const yaw = facing(at, next, 0);
    const mates: string[] = [];
    this.steps.forEach((row, s) => {
      if (!this.setup.seats.includes(s as Seat)) return;
      row.forEach((other, i) => {
        if (other < 0 || other === HOME) return;
        const p = stepPoint(s as Seat, other);
        if (p.x === here.x && p.y === here.y) mates.push(`${s}${i}`);
      });
    });
    if (mates.length < 2) return { at, yaw, scale: TOY_SCALE };
    const a = (mates.indexOf(`${seat}${plane}`) / mates.length) * Math.PI * 2 + Math.PI / 4;
    return { at: at.add(new THREE.Vector3(Math.cos(a) * 0.36, 0, Math.sin(a) * 0.36)), yaw, scale: TOY_SCALE * 0.72 };
  }

  private eachToy(fn: (toy: Toy, seat: Seat, plane: number) => void): void {
    this.toys.forEach((row, seat) => row.forEach((toy, plane) => fn(toy, seat as Seat, plane)));
  }

  /** For tests: largest gap between where a toy is and where the engine says it should be. */
  drift(): number {
    let worst = 0;
    this.eachToy((toy, seat, plane) => {
      worst = Math.max(worst, toy.root.position.distanceTo(this.pose(seat, plane).at), this.steps[seat]![plane] === this.state.planes[seat]![plane] ? 0 : 99);
    });
    return worst;
  }
}

/** Yaw that points a toy's nose from a to b; keeps `otherwise` when they coincide. */
function facing(a: THREE.Vector3, b: THREE.Vector3, otherwise: number): number {
  const dx = b.x - a.x, dz = b.z - a.z;
  return Math.hypot(dx, dz) < 0.01 ? otherwise : Math.atan2(dx, dz);
}

function shortTurn(from: number, to: number): number {
  return THREE.MathUtils.euclideanModulo(to - from + Math.PI, Math.PI * 2) - Math.PI;
}
