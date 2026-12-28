import * as THREE from "three";
import { readOptionalJSON } from "../../data/reading.ts";
import type { TimeOfDay } from "../../rendering/times-of-day.ts";
import { type Frame, inFrame, type Origin, type V2 } from "../../shared/coordinates.ts";
import { inPolygon } from "../../shared/geometry.ts";
import type { Pace } from "../../shared/pacing.ts";
import { cutOut, lightAt } from "./materials.ts";
import { cornerOf, type Rebuilt, SIDE, Square } from "./square.ts";

/** How far one sees around the player, in meters: the haze hides the rest. */
const REACH = { computer: 500, phone: 400 };
/** A square is loaded this long before it can be seen, and forgotten when it is this far out of sight, in meters. */
const EARLY = 120;
const LATE = 350;
/** The haze draws back this fast when a new square arrives, in m/s: faster than anyone drives. */
const CLEARING = 90;
/** One looks around again after so many meters, or so many seconds. */
const STRIDE = 5;
const BLINK = 0.5;
const SIDES = ["x0", "z0", "x1", "z1"] as const;
/** Farther than this between two images, the player did not drive there, in meters. */
const JUMP = 60;
/** Around a district, trees up to this far are planted with real branches, in meters. */
const NEARBY = { computer: 55, phone: 14 };
/** Rails stop this far from the end of what is loaded, in meters. */
const SHY = 4;
/** Someone this close under a deck, in meters, walks on it. */
const ON_DECK = 1.8;
/** After a failure, seconds before trying again. */
const AGAIN = 20;

const gap = ([x, z]: V2, f: Frame) => Math.max(f.x0 - x, x - f.x1, f.z0 - z, z - f.z1);
const areaOf = (f: Frame) => Math.max(0, f.x1 - f.x0) * Math.max(0, f.z1 - f.z0);

export interface SurroundingsOptions {
  origin: Origin;
  /** Districts that are open or may open: a tree near one of them is planted by it. */
  districts: Frame[];
  lite: boolean;
}

/** What one sees around the districts: simplified squares of one kilometer that come and go with the player. */
export class Surroundings {
  readonly group = new THREE.Group();
  readonly squares: Square[] = [];
  /** What is shown: a rectangle around the player, without the squares that are missing. */
  seen: Frame;
  private open: Rebuilt[] = [];
  private streets: { pts: V2[]; width: number }[] = [];
  private readonly leaves: Promise<THREE.Texture>;
  private readonly reach: number;
  private busy = false;
  private rest = 0;
  private last: V2 = [Infinity, Infinity];
  private looked = Number.NEGATIVE_INFINITY;
  /** Where the haze is going, and the same object as `seen` once it is there. */
  private goal: Frame;
  /** Called when a square has come or gone. */
  changed = () => {};
  /** Lets the graphics card receive a new square little by little, before it is shown. */
  rehearse = async (_stage: THREE.Object3D) => {};

  private constructor(
    private readonly options: SurroundingsOptions,
    /** Every square that has been made, by its name. */
    private readonly made: { name: string; frame: Frame }[],
    first: Frame,
  ) {
    this.group.name = "surroundings";
    this.reach = options.lite ? REACH.phone : REACH.computer;
    this.leaves = new THREE.TextureLoader().loadAsync("materials/leaves.webp").then((t) => {
      t.colorSpace = THREE.SRGBColorSpace;
      return t;
    });
    this.seen = this.goal = first;
  }

  /** Loads the squares that a district lies in; nothing when none was made. */
  static async around(district: Frame, options: SurroundingsOptions, pace: Pace): Promise<Surroundings | null> {
    const names = (await readOptionalJSON<string[]>("surroundings/index.json")) ?? [];
    const made = names.map((name) => {
      const [x0, z0] = cornerOf(name, options.origin);
      return { name, frame: { x0, z0, x1: x0 + SIDE, z1: z0 + SIDE } };
    });
    const surroundings = new Surroundings(options, made, district);
    await surroundings.cover(district, pace);
    if (!surroundings.squares.length) return null;
    surroundings.seen = surroundings.goal = surroundings.sight([(district.x0 + district.x1) / 2, (district.z0 + district.z1) / 2]);
    surroundings.show();
    return surroundings;
  }

  /** Loads the squares that a rectangle lies in. */
  async cover(frame: Frame, pace: Pace) {
    const wanted = this.made.filter(
      ({ name, frame: f }) => f.x0 < frame.x1 && f.x1 > frame.x0 && f.z0 < frame.z1 && f.z1 > frame.z0 && !this.squares.some((s) => s.name === name),
    );
    await Promise.all(wanted.map(({ name }) => this.add(name, pace)));
  }

  private async add(name: string, pace: Pace) {
    const { origin, lite } = this.options;
    const square = await Square.load(name, origin, this.leaves, lite, pace);
    if (this.squares.some((s) => s.name === name)) return square.dispose();
    square.pave(this.streets);
    square.clear(this.open, this.planted);
    await this.rehearse(square.group);
    if (this.squares.some((s) => s.name === name)) return square.dispose();
    this.squares.push(square);
    this.group.add(square.group);
    this.changed();
  }

  /** Follows whoever looks: squares come before they are in sight, and leave long after. Returns true when the haze has moved. */
  watch(p: V2, dt: number, time: number, pace: Pace): boolean {
    const moved = Math.hypot(p[0] - this.last[0], p[1] - this.last[1]);
    if (moved > STRIDE || Math.abs(time - this.looked) > BLINK) this.look(p, time, pace);
    const { seen, goal } = this;
    if (seen === goal) return false;
    // Taken somewhere else at once, one sees everything at once too.
    const step = moved > JUMP ? Infinity : CLEARING * dt;
    let there = true;
    for (const side of SIDES) {
      const left = goal[side] - seen[side];
      if (Math.abs(left) <= step) seen[side] = goal[side];
      else {
        seen[side] += Math.sign(left) * step;
        there = false;
      }
    }
    if (there) this.seen = goal;
    this.show();
    return true;
  }

  private look(p: V2, time: number, pace: Pace) {
    this.last = p;
    this.looked = time;
    const far = this.squares.find(({ frame }) => gap(p, frame) > this.reach + LATE);
    if (far) this.remove(far);
    const next = this.busy || time < this.rest ? undefined : this.missing(p, this.reach + EARLY)[0];
    if (next) {
      this.busy = true;
      this.add(next, pace)
        .catch((e) => {
          console.warn("a part of the surroundings could not be loaded", e);
          this.rest = time + AGAIN;
        })
        .finally(() => {
          this.busy = false;
        });
    }
    const goal = this.sight(p);
    if (SIDES.every((side) => goal[side] === this.goal[side])) return;
    // What is shown moves by itself from here.
    if (this.seen === this.goal) this.seen = { ...this.seen };
    this.goal = goal;
  }

  private remove(square: Square) {
    this.squares.splice(this.squares.indexOf(square), 1);
    this.group.remove(square.group);
    square.dispose();
    this.changed();
  }

  /** Squares that exist, are not here yet, and come this close to a point: the closest first. */
  private missing(p: V2, reach: number) {
    return this.made
      .filter(({ name, frame }) => gap(p, frame) < reach && !this.squares.some((s) => s.name === name))
      .sort((a, b) => gap(p, a.frame) - gap(p, b.frame))
      .map(({ name }) => name);
  }

  /** The largest rectangle around a point that only holds squares that are here. */
  private sight([x, z]: V2): Frame {
    const { reach } = this;
    let seen: Frame = { x0: x - reach, z0: z - reach, x1: x + reach, z1: z + reach };
    const [first] = this.squares;
    if (!first) return seen;
    const { x0: west, z0: north } = first.frame;
    for (let i = Math.floor((seen.x0 - west) / SIDE); i <= (seen.x1 - west) / SIDE; i++)
      for (let j = Math.floor((seen.z0 - north) / SIDE); j <= (seen.z1 - north) / SIDE; j++) {
        const hole: Frame = { x0: west + i * SIDE, z0: north + j * SIDE, x1: west + (i + 1) * SIDE, z1: north + (j + 1) * SIDE };
        if (this.squares.some(({ frame }) => Math.abs(frame.x0 - hole.x0) < 1 && Math.abs(frame.z0 - hole.z0) < 1)) continue;
        if (hole.x1 <= seen.x0 || hole.x0 >= seen.x1 || hole.z1 <= seen.z0 || hole.z0 >= seen.z1) continue;
        const kept: Frame[] = [];
        if (hole.x1 <= x) kept.push({ ...seen, x0: hole.x1 });
        if (hole.x0 >= x) kept.push({ ...seen, x1: hole.x0 });
        if (hole.z1 <= z) kept.push({ ...seen, z0: hole.z1 });
        if (hole.z0 >= z) kept.push({ ...seen, z1: hole.z0 });
        if (kept.length) seen = kept.sort((a, b) => areaOf(b) - areaOf(a))[0];
      }
    return seen;
  }

  private show() {
    for (const square of this.squares) square.show(this.seen);
  }

  /** The districts that are open now: what they rebuild in detail leaves the squares. */
  clear(open: Rebuilt[]) {
    this.open = open;
    cutOut(open.map((o) => o.frame));
    for (const square of this.squares) square.clear(open, this.planted);
    this.show();
  }

  /** The district closest to a point, open or not. */
  private closest(p: V2) {
    let best = { frame: this.options.districts[0], d: Infinity };
    for (const frame of this.options.districts) {
      const d = gap(p, frame);
      if (d < best.d) best = { frame, d };
    }
    return best;
  }
  /** Out of the districts, what goes on from one of them, such as rails, is drawn by the closest one, and only once. */
  belongs(p: V2, district: Frame) {
    return inFrame(p, this.bounds, SHY) && same(this.closest(p).frame, district);
  }
  /** The district that plants a tree with real branches, if one is close enough. */
  private planter([x, , z]: number[]): Frame | null {
    const { frame, d } = this.closest([x, z]);
    return d < (this.options.lite ? NEARBY.phone : NEARBY.computer) ? frame : null;
  }
  private readonly planted = (tree: number[]) => {
    const planter = this.planter(tree);
    return planter !== null && this.open.some((o) => same(o.frame, planter));
  };
  /** Trees around a district that it plants with real branches: x, ground, z, height, radius, foot of the crown. */
  nearby(district: Frame) {
    return this.squares
      .flatMap((s) => s.trees)
      .filter((t) => {
        const planter = this.planter(t);
        return planter !== null && same(planter, district) && !inFrame([t[0], t[2]], district);
      })
      .map(([x, y, z, h, r]) => [x, y, z, h, r, h > 6 ? Math.min(2.9, h * 0.34) : h * 0.24]);
  }

  private at(x: number, z: number) {
    let best = this.squares[0];
    for (const s of this.squares) if (gap([x, z], s.frame) < gap([x, z], best.frame)) best = s;
    return best;
  }
  /** Altitude of the ground, or of a bridge for whoever is already up there, `y` being their altitude. */
  level(x: number, z: number, y: number) {
    const square = this.at(x, z);
    const low = square.ground(x, z);
    for (const { outline, height } of square.volumes.decks) {
      if (!inPolygon([x, z], [outline])) continue;
      const deck = height(x, z);
      if (y > deck - ON_DECK) return Math.max(low, deck);
    }
    return low;
  }

  /** Draws again the streets that leave a district. */
  pave(streets: { pts: V2[]; width: number }[]) {
    this.streets.push(...streets);
    for (const square of this.squares) square.pave(streets);
  }

  sky(timeOfDay: TimeOfDay) {
    lightAt(timeOfDay);
  }

  /** Everything that is loaded, as one rectangle. */
  get bounds(): Frame {
    const frames = this.squares.map((s) => s.frame);
    return {
      x0: Math.min(...frames.map((f) => f.x0)),
      z0: Math.min(...frames.map((f) => f.z0)),
      x1: Math.max(...frames.map((f) => f.x1)),
      z1: Math.max(...frames.map((f) => f.z1)),
    };
  }
  /** Seen from above, for the maps. */
  get footprints() {
    return this.squares.flatMap((s) => s.volumes.footprints);
  }
  get water() {
    return this.squares.flatMap((s) => s.water);
  }
  get walls() {
    return this.squares.map((s) => s.walls);
  }
}

const same = (a: Frame, b: Frame) => a.x0 === b.x0 && a.z0 === b.z0 && a.x1 === b.x1 && a.z1 === b.z1;
