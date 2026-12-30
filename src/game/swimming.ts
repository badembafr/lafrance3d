import type { V2 } from "../shared/coordinates.ts";
import { clamp, d2, wrapAngle } from "../shared/geometry.ts";
import type { Grip } from "../world/life/human.ts";
import type { Ladder } from "../world/nature/ladders.ts";
import type { Waterway } from "../world/nature/waterway.ts";
import type { Command, Terrain } from "./riding.ts";
import type { Mobile } from "./state.ts";

/** Meters per second: at ease, then in a hurry. */
const PACE = { calm: 1.15, fast: 2 };
/** Bank that one climbs alone, over the water, and how far it can be; how far a ladder can be caught; in meters. */
const BANK = { high: 1.15, near: 1.25 };
const CATCH = 1.7;
/** Seconds spent pushing against a bank before getting out by oneself. */
const INSISTS = 0.35;
/** By the arms, onto a bank: seconds it takes, the share spent pulling, how far ahead the edge is, and how deep the feet hang while one swims; in meters. */
const HOISTS = { lasts: 1.25, share: 0.45, edge: 0.45, deep: 1.25 };
/** Rungs climbed per second, one every 30 cm. */
const RUNGS = 3.6;

/** The way out of the water: a point of the bank, or a ladder. */
export interface Exit {
  to: V2;
  y: number;
  ladder: Ladder | null;
}
interface Climb extends Exit {
  from: V2;
  y0: number;
  done: number;
  lasts: number;
}

/** What the player does in the water: falls in, floats, swims, and gets out by a low bank or a ladder. */
export class Swimmer {
  /** In the water, or falling into it. */
  wet = false;
  /** Strokes since the beginning, and how fast it goes, from 0 to 1. */
  strokes = 0;
  goes = 0;
  private climbing: Climb | null = null;
  private pushes = 0;
  private due = false;

  constructor(
    private readonly water: Waterway,
    private readonly ladders: Ladder[],
    private readonly ground: Terrain["ground"],
    /** Something that carries walkers over the water, such as a closed lock gate. */
    private readonly deck: (x: number, z: number) => number,
    /** The body meets the water: how hard, from 0 to 1. */
    private readonly splash: (p: Mobile, strength: number) => void,
  ) {}

  /** Climbing a ladder, by rungs; otherwise nothing. */
  get rung() {
    if (!this.climbing?.ladder) return null;
    return this.climbing.done * this.climbing.lasts * RUNGS;
  }
  get climbs() {
    return this.climbing !== null;
  }
  /** Pulling oneself up onto a bank: where the hands hold, and how high the feet are. */
  hoist({ x, z }: Mobile): { grip: Grip; feet: number } | null {
    const c = this.climbing;
    if (!c || c.ladder) return null;
    const pull = Math.min(1, c.done / HOISTS.share);
    const over = Math.max(0, (c.done - HOISTS.share) / (1 - HOISTS.share));
    const [deep, low, crest] = [c.y0 - HOISTS.deep, c.y - 1, c.y - 0.25];
    const feet = over
      ? low + (crest - low) * Math.sin(Math.min(1, over * 2) * (Math.PI / 2)) + 0.25 * Math.max(0, over * 2 - 1)
      : deep + (low - deep) * (1 - (1 - pull) ** 1.6);
    return { grip: { ahead: HOISTS.edge - d2(c.from, [x, z]), up: c.y - feet, pull, over }, feet };
  }

  stop() {
    this.wet = false;
    this.climbing = null;
    this.goes = 0;
  }

  /** Closest way out from a point near the water at height `y`: `reach` around it, and what can be climbed without a ladder. */
  exit(p: V2, y: number, walls: Terrain["walls"], reach = BANK.near, high = BANK.high, grab = CATCH): Exit | null {
    let best: Exit | null = null;
    let cost = Infinity;
    const surface = this.water.levelAt(p) ?? -Infinity;
    for (let r = 0.55; r <= reach + 0.7; r += 0.35)
      for (let k = 0; k < 24; k++) {
        const q: V2 = [p[0] + Math.cos((k * Math.PI) / 12) * r, p[1] + Math.sin((k * Math.PI) / 12) * r];
        if (this.water.levelAt(q) !== null) continue;
        const up = this.ground(...q);
        // Under a building of the lock there is no water either: lower than the surface, it is a hole, not a bank.
        if (up - y > high || up - y < -1.5 || up < surface - 0.15) continue;
        const free = walls.pushOut({ x: q[0], z: q[1] }, 0.3, true);
        const to: V2 = [q[0] + free.x, q[1] + free.z];
        if (Math.hypot(free.x, free.z) > 0.6 || this.water.levelAt(to) !== null) continue;
        if (r < cost) [best, cost] = [{ to, y: this.ground(...to), ladder: null }, r];
      }
    if (best) return best;
    for (const ladder of this.ladders) {
      const d = d2(p, ladder.at);
      if (d > grab || d > cost || ladder.top < y) continue;
      const to: V2 = [ladder.at[0] + ladder.land[0] * 0.95, ladder.at[1] + ladder.land[1] * 0.95];
      [best, cost] = [{ to, y: ladder.top, ladder }, d];
    }
    return best;
  }

  /** Gets out of the water, or off a boat, by this way. */
  leave(p: Mobile, by: Exit) {
    const { ladder, to } = by;
    // On a ladder, the body hangs in front of the wall.
    const from: V2 = ladder ? [ladder.at[0] - ladder.land[0] * 0.46, ladder.at[1] - ladder.land[1] * 0.46] : [p.x, p.z];
    const y0 = p.y;
    this.climbing = { ...by, from, y0, done: 0, lasts: ladder ? Math.max(0.6, (by.y - y0) / 0.3 / RUNGS) + 0.5 : HOISTS.lasts };
    p.heading = Math.atan2(to[1] - from[1], to[0] - from[0]);
    p.v = p.h = p.vh = 0;
    p.over = null;
    this.pushes = 0;
  }

  /** Returns true as long as the water, or a ladder, moves the player. */
  advance(p: Mobile, k: Command, dt: number, { walls, limits }: Terrain, yaw: number) {
    if (this.climbing) return this.goUp(p, dt);
    const level = this.water.levelAt([p.x, p.z]);
    const carried = level === null || !Number.isNaN(this.deck(p.x, p.z));
    if (carried) {
      if (this.wet) this.stop();
      return false;
    }
    if (p.over) return false;
    if (!this.wet) {
      // Nothing under the feet any more: the fall starts from the edge.
      this.wet = this.due = true;
      p.h += Math.max(0, p.y - level);
    }
    p.y = level;
    if (p.h > 0) {
      // In the air, only the momentum is left.
      this.slide(p, dt, walls, limits);
      return true;
    }
    if (this.due) {
      this.due = false;
      this.splash(p, 1);
      p.v *= 0.35;
    }
    const ahead = k.advance - k.brake;
    const force = Math.min(1, Math.hypot(ahead, k.turn));
    const moves = force > 0.1;
    const aim = moves ? (k.fast ? PACE.fast : PACE.calm) * force : 0;
    // Each stroke pulls, then glides.
    const pull = 0.75 + 0.5 * Math.max(0, Math.sin((this.strokes - 0.25) * Math.PI * 2));
    p.v += clamp(aim * pull - p.v, -1.5 * dt, 2.4 * dt);
    if (moves) p.heading += wrapAngle(yaw + Math.atan2(k.turn, ahead) - p.heading) * Math.min(1, dt * 3.4);
    this.goes += (clamp(p.v / PACE.calm, 0, 1) - this.goes) * Math.min(1, dt * 3);
    const before = Math.floor(this.strokes + 0.4);
    this.strokes += dt * (moves ? (k.fast ? 1.05 : 0.7) : 0.35);
    if (moves && Math.floor(this.strokes + 0.4) !== before) this.splash(p, 0.12);
    const hit = this.slide(p, dt, walls, limits);
    this.pushes = hit && moves ? this.pushes + dt : 0;
    if (this.pushes > INSISTS) {
      const way = this.exit([p.x, p.z], p.y, walls);
      if (way) this.leave(p, way);
    }
    return true;
  }

  private slide(p: Mobile, dt: number, walls: Terrain["walls"], limits: Terrain["limits"]) {
    [p.x, p.z] = limits.hold(p.x + Math.cos(p.heading) * p.v * dt, p.z + Math.sin(p.heading) * p.v * dt);
    const push = walls.pushOut(p, 0.36, true);
    p.x += push.x;
    p.z += push.z;
    return push.hit;
  }

  private goUp(p: Mobile, dt: number) {
    const c = this.climbing!;
    c.done = Math.min(1, c.done + dt / c.lasts);
    // Up along the ladder first, then onto the quay; the arms do the same on a low bank.
    const steps = c.ladder ? clamp((c.done - 0.82) / 0.18, 0, 1) : clamp((c.done - HOISTS.share) / (1 - HOISTS.share), 0, 1);
    const rises = c.ladder ? clamp(c.done / 0.88, 0, 1) : Math.sin(Math.min(1, c.done * 1.35) * Math.PI * 0.5);
    [p.x, p.z] = [c.from[0] + (c.to[0] - c.from[0]) * steps, c.from[1] + (c.to[1] - c.from[1]) * steps];
    p.y = c.y0 + (c.y - c.y0) * rises;
    p.h = p.vh = p.v = 0;
    if (c.done === 1) this.stop();
    return true;
  }
}
