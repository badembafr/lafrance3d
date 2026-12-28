import type * as THREE from "three";
import type { V2 } from "../shared/coordinates.ts";
import { clamp } from "../shared/geometry.ts";
import { BARGE, type BoatModel, barge, SKIFF, skiff } from "../world/life/boats.ts";
import type { Vessel } from "../world/nature/lock.ts";
import type { Waterway } from "../world/nature/waterway.ts";
import type { Layout } from "./combustion-engine.ts";
import type { Circle, Command, Terrain } from "./riding.ts";

/** How a boat moves. Lengths in meters, speeds in m/s, thrusts in m/s². */
export interface Kind {
  id: "skiff" | "barge";
  /** Said to the player. */
  name: string;
  length: number;
  half: number;
  /** Weight compared to the small boat: who pushes whom. */
  weight: number;
  pull: number;
  back: number;
  /** Quadratic drag, then the one that stops the boat in the end. */
  drag: number;
  calm: number;
  /** Turning: rate at rest with the engine, more with speed, never more than this; and how long it takes to obey, per second. */
  turn: { rest: number; perSpeed: number; most: number; obeys: number };
  /** Sideways, the hull resists: per second. */
  holds: number;
  /** Where the pilot is, along the hull from its middle, and how high over the water. */
  helm: { along: number; high: number; aside: number };
  motor: Layout;
}

export const KINDS: Record<Kind["id"], Kind> = {
  // Around 26 km/h, as light as it looks.
  skiff: {
    id: "skiff",
    name: "la barque",
    length: SKIFF.length,
    half: SKIFF.half,
    weight: 1,
    pull: 1.9,
    back: 1.1,
    drag: 0.036,
    calm: 0.12,
    turn: { rest: 0.25, perSpeed: 0.16, most: 0.85, obeys: 2.2 },
    holds: 1.7,
    helm: { along: SKIFF.seat[0], high: SKIFF.floor, aside: SKIFF.seat[1] },
    motor: "outboard",
  },
  // 800 tons of sand: it takes a long time to leave, and longer to stop.
  barge: {
    id: "barge",
    name: "la péniche",
    length: 54.4,
    half: 3.55,
    weight: 400,
    pull: 0.2,
    back: 0.15,
    drag: 0.018,
    calm: 0.01,
    turn: { rest: 0.018, perSpeed: 0.013, most: 0.05, obeys: 0.5 },
    holds: 0.5,
    helm: { along: BARGE.pilot - 54.4 / 2, high: BARGE.floor, aside: 0 },
    motor: "diesel",
  },
};

/** A boat that anybody can take: it floats at the level of its water, slides, turns slowly, and leans on what it touches. */
export class Boat implements Vessel {
  readonly model: BoatModel;
  /** Speed over the water: a boat keeps sliding where it was going. */
  readonly velocity: V2 = [0, 0];
  spin = 0;
  level: number;
  manned = false;
  readonly wish: V2 = [0, 0];
  /** Engine and helm as they answer: from -1 to 1. */
  throttle = 0;
  helm = 0;
  private roll = 0;
  private readonly offsets: [number, number][];

  constructor(
    readonly kind: Kind,
    private readonly at: V2,
    public heading: number,
    private readonly water: Waterway,
  ) {
    this.level = water.levelAt(at) ?? 0;
    this.model = kind.id === "skiff" ? skiff() : barge(kind.length, kind.half * 2);
    this.model.group.name = "boat";
    this.model.group.rotation.order = "YZX";
    // Discs along the hull: as wide as it is, narrower at the bow.
    const { length, half } = kind;
    const n = Math.max(3, Math.ceil(length / (half * 1.1)));
    this.offsets = Array.from({ length: n }, (_, i) => {
      const t = i / (n - 1);
      const r = half * (t > 0.86 ? 0.62 : t > 0.72 ? 0.9 : 1);
      return [-length / 2 + half + t * (length - half - half * 0.62), r];
    });
    this.place(0, 0);
  }

  get position(): V2 {
    return this.at;
  }
  get speed() {
    return Math.hypot(...this.velocity);
  }
  /** Speed along the hull, negative when going back. */
  get along() {
    return this.velocity[0] * Math.cos(this.heading) + this.velocity[1] * Math.sin(this.heading);
  }
  get circles(): Circle[] {
    const [c, s] = [Math.cos(this.heading), Math.sin(this.heading)];
    return this.offsets.map(([d, r]) => [this.at[0] + c * d, this.at[1] + s * d, r]);
  }
  /** Meters between a point and the hull; negative inside. */
  gap([x, z]: V2) {
    return Math.min(...this.circles.map(([cx, cz, r]) => Math.hypot(x - cx, z - cz) - r));
  }

  /** The pilot steers, or nobody does and the boat drifts to a halt. Returns how hard it has just hit something, in m/s. */
  steer(k: Command | null, dt: number, { walls, limits }: Terrain, others: Boat[]) {
    const { kind, velocity } = this;
    const wanted = k ? k.advance - k.brake : 0;
    this.manned = k !== null;
    // An engine takes a moment to obey, a heavy one longer.
    this.throttle += (wanted - this.throttle) * Math.min(1, dt * (kind.id === "barge" ? 1.1 : 3.5));
    this.helm += ((k?.turn ?? 0) - this.helm) * Math.min(1, dt * 3.2);
    if (!k && !this.adrift()) {
      this.wish[0] = this.wish[1] = 0;
      return this.meet(dt, walls, limits, others);
    }
    const [c, s] = [Math.cos(this.heading), Math.sin(this.heading)];
    let along = this.along;
    let across = velocity[1] * c - velocity[0] * s;
    const thrust = this.throttle > 0 ? this.throttle * kind.pull * (k?.fast ? 1.25 : 1) : this.throttle * kind.back;
    along += thrust * dt;
    along -= clamp((Math.sign(along) * kind.calm + along * Math.abs(along) * kind.drag) * dt, -Math.abs(along), Math.abs(along));
    // The hull barely holds sideways: in a bend, the boat skids outward.
    across *= Math.exp(-dt * kind.holds);
    const { rest, perSpeed, most, obeys } = kind.turn;
    // The stream of the propeller on the rudder turns the boat even at rest.
    const bites = rest * Math.min(1, Math.abs(this.throttle) * 2.5 + (kind.id === "barge" ? 0.7 : 0)) + Math.abs(along) * perSpeed;
    const goes = along < -0.3 ? -1 : 1;
    this.spin += (this.helm * clamp(bites, 0, most) * goes - this.spin) * Math.min(1, dt * obeys);
    velocity[0] = c * along - s * across;
    velocity[1] = s * along + c * across;
    this.wish[0] = c * wanted;
    this.wish[1] = s * wanted;
    return this.meet(dt, walls, limits, others);
  }

  private adrift() {
    return this.speed > 0.004 || Math.abs(this.spin) > 0.0008;
  }

  /** Moves the hull, then pushes it out of banks, gates and other boats as a solid body: it slides and turns along them, without a bounce. */
  private meet(dt: number, walls: Terrain["walls"], limits: Terrain["limits"], others: Boat[]) {
    const { at, velocity } = this;
    const before: V2 = [at[0], at[1]];
    const turned = this.heading;
    at[0] += velocity[0] * dt;
    at[1] += velocity[1] * dt;
    this.heading += this.spin * dt;
    let hit = 0;
    for (let round = 0; round < 2; round++)
      for (const [x, z, r] of this.circles) {
        const wall = walls.pushOut({ x, z }, r, true);
        const push: V2 = wall.hit ? [wall.x, wall.z] : [0, 0];
        // The edge of the district is one more bank.
        push[0] += Math.max(0, limits.x0 + r - x) + Math.min(0, limits.x1 - r - x);
        push[1] += Math.max(0, limits.z0 + r - z) + Math.min(0, limits.z1 - r - z);
        hit = Math.max(hit, this.pushed([x - at[0], z - at[1]], push, 1));
      }
    for (const other of others) {
      if (other === this || Math.hypot(other.at[0] - at[0], other.at[1] - at[1]) > (other.kind.length + this.kind.length) / 2 + 1) continue;
      const total = this.kind.weight + other.kind.weight;
      for (const [x, z, r] of this.circles)
        for (const [ox, oz, or] of other.circles) {
          const [dx, dz] = [x - ox, z - oz];
          const l = Math.hypot(dx, dz) || 1;
          const deep = r + or - l;
          if (deep <= 0) continue;
          const mine = other.kind.weight / total;
          hit = Math.max(hit, this.pushed([x - at[0], z - at[1]], [(dx / l) * deep * mine, (dz / l) * deep * mine], mine));
          other.pushed([ox - other.at[0], oz - other.at[1]], [(-dx / l) * deep * (1 - mine), (-dz / l) * deep * (1 - mine)], 1 - mine);
        }
    }
    const level = this.water.levelAt(at);
    if (level === null) {
      [at[0], at[1]] = before;
      this.heading = turned;
      velocity[0] = velocity[1] = this.spin = 0;
    } else this.level = level;
    return hit;
  }

  /** One contact: `arm` from the middle of the hull, `push` that frees it, share of the shock that this boat takes. */
  pushed(arm: V2, push: V2, share: number) {
    const deep = Math.hypot(...push);
    if (deep < 1e-5) return 0;
    const n: V2 = [push[0] / deep, push[1] / deep];
    const { length, half } = this.kind;
    /** Square of the radius of gyration of a plank this long. */
    const k2 = (length * length + 4 * half * half) / 12;
    const lever = arm[0] * n[1] - arm[1] * n[0];
    const heavy = 1 + (lever * lever) / k2;
    const lambda = deep / heavy;
    this.at[0] += n[0] * lambda;
    this.at[1] += n[1] * lambda;
    this.heading += (lever * lambda) / k2;
    const into = this.velocity[0] * n[0] + this.velocity[1] * n[1] + this.spin * lever;
    if (into >= 0) return 0;
    const impulse = (-into * share) / heavy;
    this.velocity[0] += n[0] * impulse;
    this.velocity[1] += n[1] * impulse;
    this.spin += (lever * impulse) / k2;
    return -into;
  }

  /** Rocks on the water, leans in the bends, lifts its bow: a heavy boat hardly does. */
  place(time: number, dt: number) {
    const { group, foam, animate } = this.model;
    const v = this.along;
    const light = this.kind.id === "skiff" ? 1 : 0.12;
    this.roll += (this.spin * v * 0.035 * light - this.roll) * Math.min(1, dt * 3);
    group.position.set(this.at[0], this.level + 0.02 + Math.sin(time * 1.1) * 0.018 * light, this.at[1]);
    group.rotation.set(
      this.roll + Math.sin(time * 0.9) * 0.014 * light,
      -this.heading,
      (clamp(v * 0.009, -0.02, 0.06) + this.throttle * 0.012 + Math.sin(time * 1.3) * 0.007) * light,
    );
    foam.position.set(this.at[0], this.level, this.at[1]);
    foam.rotation.y = -this.heading;
    animate(this.helm, this.throttle, v, time);
  }

  /** Where the pilot is: carried by the hull, with its roll and its pitch. */
  helmsman(into: THREE.Vector3) {
    const { along, high, aside } = this.kind.helm;
    const { group } = this.model;
    group.updateMatrix();
    return into.set(along, high, aside).applyMatrix4(group.matrix);
  }
}
