import type { Zone } from "../data/zone.ts";
import { type Frame, inFrame, type V2 } from "../shared/coordinates.ts";

/** Round obstacle: x, z, radius, and the speed at which it gives way when a car hits it, in m/s; without it, it holds. */
export type Disc = [number, number, number, number?];

/** Whom a wall stops: everybody, only those who pass above its bar, only those below, or nobody once it has been knocked down. */
const EVERYBODY = 0;
const ABOVE = 1;
const BELOW = -1;
const LYING = 9;
/** Nobody falls into the canal by accident; whoever jumps clears its edge. */
const QUAY = 0.4;
/** One wall: both ends, whom it stops, its height, its bar, and whom it stops when it stands. */
type Segment = [number, number, number, number, number, number, number, number];
/** A building at least this high hides what is behind it from the street, in meters. */
const TALL = 3.6;

/** Share of the way from (x, z), along (dx, dz), before it meets a wall: Infinity if it does not. */
function meeting(x: number, z: number, dx: number, dz: number, [a, b, c, d]: Segment) {
  const ex = c - a;
  const ez = d - b;
  const k = dx * ez - dz * ex;
  if (Math.abs(k) < 1e-9) return Infinity;
  const t = ((a - x) * ez - (b - z) * ex) / k;
  const u = ((a - x) * dz - (b - z) * dx) / k;
  return t > 0 && u >= 0 && u <= 1 ? t : Infinity;
}

/** Up to this radius, in meters, a trunk or a post digs into bodywork instead of flattening it. */
const NARROW = 0.6;
/** How far something must move to leave the walls it touches. `narrow`: a trunk or a post is among them. */
export interface Push {
  x: number;
  z: number;
  hit: boolean;
  narrow?: boolean;
}

/** A room under the street: whoever is down there, below the `bar`, only meets its own walls. */
export interface Cellar {
  bar: number;
  holds: (x: number, z: number) => boolean;
  walls: Obstacles;
}

/** A wall that only starts above a passage: the last number of its panel is the height of its foot, in centimeters. */
export const isRaised = (panel: number[]) => (panel[12] ?? 0) > 0;

/** Walls and banks as segments, stored in 8 m cells. */
export class Obstacles {
  private cells = new Map<string, number[]>();
  private s: Segment[] = [];
  /** Altitude of whoever moves: on a bridge, its guard rails stop them; below, they pass underneath. */
  y = 99;
  /** The first walls are those of the buildings: here, whether each one hides the street behind it. */
  private readonly tall: boolean[];
  constructor(panels: number[][], zone: Pick<Zone, "water">, quays: number[][] | null = null) {
    // One walks under the floors that pass above a street: see `isRaised`.
    for (const p of panels) this.add([p[1] / 100, p[2] / 100], [p[3] / 100, p[4] / 100], isRaised(p) ? LYING : EVERYBODY);
    this.tall = panels.map((p) => !isRaised(p) && Math.min(p[6], p[7]) > TALL * 100);
    if (quays) for (const q of quays) this.add([q[0], q[1]], [q[2], q[3]], EVERYBODY, QUAY);
    else for (const poly of zone.water.flat()) for (const an of poly) for (let i = 1; i < an.length; i++) this.add(an[i - 1], an[i], EVERYBODY, QUAY);
  }
  /** Walls and fences added afterwards, in scene coordinates. `top`: height of each one, in meters; without it, nobody gets over. */
  addWalls(l: [V2, V2][], top: (i: number) => number = () => Infinity) {
    l.forEach(([a, b], i) => {
      this.add(a, b, EVERYBODY, top(i));
    });
  }
  /** One fence panel that can fall, or one gate; with a `bar`, it only stops those below. Returns its number, for `lift`. */
  addPanel(a: V2, b: V2, top: number, bar?: number) {
    this.add(a, b, bar === undefined ? EVERYBODY : BELOW, top, bar);
    return this.s.length - 1;
  }
  /** Number of the wall between two points, if it stands there as it was built. */
  between(a: V2, b: V2) {
    const cell = this.cells.get(`${Math.floor(a[0] / 8)},${Math.floor(a[1] / 8)}`) ?? [];
    return cell.find((k) => this.s[k][4] === EVERYBODY && [...a, ...b].every((v, i) => v === this.s[k][i])) ?? null;
  }
  /** Lays a panel on the ground, or stands it up again. */
  lift(panel: number, standing: boolean) {
    this.s[panel][4] = standing ? this.s[panel][7] : LYING;
  }
  /** Opens a passage for those above the `bar`: every wall but the facades is cut inside a convex quad (deck of a footbridge), and rails hold them on it. */
  open(poly: V2[], bar: number, rails: [V2, V2][]) {
    this.cut(poly, bar, BELOW);
    for (const [a, b] of rails) this.add(a, b, ABOVE, Infinity, bar);
  }
  private readonly cellars: Cellar[] = [];
  /** Adds a room under the street, and opens its door, a convex quad, to those who are down there. */
  addCellar(cellar: Cellar, door: V2[]) {
    this.cellars.push(cellar);
    this.cut(door, cellar.bar, ABOVE);
  }
  /** The room under the street where the player is, if this point is inside. */
  cellar(x: number, z: number) {
    return this.cellars.find((c) => this.y < c.bar && c.holds(x, z)) ?? null;
  }
  /** Inside a convex quad, walls only stop those who are still on the wrong side of the `bar`. */
  private cut(poly: V2[], bar: number, still: number) {
    const direction =
      poly.reduce((t, p, i) => {
        const q = poly[(i + 1) % poly.length];
        return t + p[0] * q[1] - q[0] * p[1];
      }, 0) > 0
        ? 1
        : -1;
    const n = this.s.length;
    for (let k = 0; k < n; k++) {
      const [a, b, c, d, whom, top] = this.s[k];
      // A ramp that runs along a building does not open its facade.
      if (whom !== EVERYBODY || (still === BELOW && this.tall[k])) continue;
      let t0 = 0;
      let t1 = 1;
      for (let i = 0; i < poly.length && t0 < t1; i++) {
        const p = poly[i];
        const q = poly[(i + 1) % poly.length];
        const f = (x: number, y: number) => ((q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0])) * direction;
        const u = f(a, b);
        const v = f(c, d);
        if (u < 0 && v < 0) t1 = -1;
        else if (u < 0) t0 = Math.max(t0, u / (u - v));
        else if (v < 0) t1 = Math.min(t1, u / (u - v));
      }
      if (t1 <= t0) continue;
      const P = (t: number): V2 => [a + (c - a) * t, b + (d - b) * t];
      this.s[k][4] = this.s[k][7] = LYING;
      if (t0 > 0.001) this.add([a, b], P(t0), EVERYBODY, top);
      if (t1 < 0.999) this.add(P(t1), [c, d], EVERYBODY, top);
      this.add(P(t0), P(t1), still, top, bar);
    }
  }
  private discs = new Map<string, Disc[]>();
  /** What stops nobody, and that people still walk around: bushes. */
  private leaves = new Map<string, Disc[]>();
  /** Trunks, posts, parked cars. `soft`: one can go through. */
  addDiscs(l: Disc[], soft = false) {
    const discs = soft ? this.leaves : this.discs;
    for (const q of l)
      for (let x = Math.floor((q[0] - q[2] - 1) / 8); x <= Math.floor((q[0] + q[2] + 1) / 8); x++)
        for (let y = Math.floor((q[1] - q[2] - 1) / 8); y <= Math.floor((q[1] + q[2] + 1) / 8); y++) {
          const k = `${x},${y}`;
          (discs.get(k) ?? discs.set(k, []).get(k)!).push(q);
        }
  }
  /** Round obstacles that replace all the previous ones. */
  setDiscs(l: Disc[]) {
    this.discs.clear();
    this.addDiscs(l);
  }
  /** Takes away a round obstacle that has just been knocked down. */
  removeDisc(disc: Disc) {
    for (const list of this.discs.values()) {
      const i = list.indexOf(disc);
      if (i >= 0) list.splice(i, 1);
    }
  }
  private add([a, b]: V2 | number[], [c, d]: V2 | number[], whom = EVERYBODY, top = Infinity, bar = -99) {
    const k = this.s.push([a, b, c, d, whom, top, bar, whom]) - 1;
    for (let x = Math.floor(Math.min(a, c) / 8); x <= Math.floor(Math.max(a, c) / 8); x++)
      for (let y = Math.floor(Math.min(b, d) / 8); y <= Math.floor(Math.max(b, d) / 8); y++) {
        const q = `${x},${y}`;
        (this.cells.get(q) ?? this.cells.set(q, []).get(q)!).push(k);
      }
  }
  private *near(x0: number, y0: number, x1: number, y1: number) {
    const seen = new Set<number>();
    for (let x = Math.floor(x0 / 8); x <= Math.floor(x1 / 8); x++)
      for (let y = Math.floor(y0 / 8); y <= Math.floor(y1 / 8); y++)
        for (const k of this.cells.get(`${x},${y}`) ?? [])
          if (!seen.has(k)) {
            seen.add(k);
            const [, , , , whom, , bar] = this.s[k];
            if (whom === LYING || (whom && whom > 0 !== this.y > bar)) continue;
            yield this.s[k];
          }
  }
  /** Pushes a disc out of walls. Returns the applied correction. `through`: leaves do not stop it. `over`: height of its foot, which clears low walls. */
  pushOut(p: { x: number; z: number }, r: number, through = false, over = 0): Push {
    const cellar = this.cellar(p.x, p.z);
    if (cellar) return cellar.walls.pushOut(p, r, through, over);
    let dx = 0;
    let dz = 0;
    let hit = false;
    let narrow = false;
    for (let t = 0; t < 3; t++)
      for (const [a, b, c, d, , top] of this.near(p.x + dx - r, p.z + dz - r, p.x + dx + r, p.z + dz + r)) {
        if (over > top) continue;
        const ex = c - a;
        const ey = d - b;
        const l2 = ex * ex + ey * ey || 1;
        const u = Math.max(0, Math.min(1, ((p.x + dx - a) * ex + (p.z + dz - b) * ey) / l2));
        const nx = p.x + dx - a - u * ex;
        const ny = p.z + dz - b - u * ey;
        const l = Math.hypot(nx, ny);
        if (l < r) {
          const f = l > 1e-4 ? (r - l) / l : 0;
          dx += nx * f;
          dz += ny * f;
          hit = true;
        }
      }
    const cell = `${Math.floor(p.x / 8)},${Math.floor(p.z / 8)}`;
    const round = [this.discs.get(cell) ?? [], through ? [] : (this.leaves.get(cell) ?? [])];
    for (const [a, b, c] of round.flat()) {
      const nx = p.x + dx - a;
      const ny = p.z + dz - b;
      const l = Math.hypot(nx, ny);
      if (l < c + r && l > 1e-4) {
        dx += (nx / l) * (c + r - l);
        dz += (ny / l) * (c + r - l);
        hit = true;
        narrow ||= c < NARROW;
      }
    }
    return { x: dx, z: dz, hit, narrow };
  }
  /** First wall on the way from a to b: the share of the way before it, 1 if there is none, and its height. */
  first(a: V2, b: V2): { share: number; height: number } {
    const [from, to] = [this.cellar(...a), this.cellar(...b)];
    const cellar = from ?? to;
    if (!cellar) return this.among(a, b);
    const inside = cellar.walls.first(a, b);
    if (from && to) return inside;
    // Through its door: part of the way in the open, part of it down there.
    const at = (t: number): V2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    let [near, far] = [0, 1];
    for (let i = 0; i < 10; i++) {
      const t = (near + far) / 2;
      if (cellar.holds(...at(t)) === Boolean(from)) near = t;
      else far = t;
    }
    const open = from ? this.among(at(far), b) : this.among(a, at(near));
    const share = from ? far + (1 - far) * open.share : open.share < 1 ? near * open.share : 1;
    return share < inside.share ? { share, height: open.height } : inside;
  }
  private among(a: V2, b: V2) {
    let share = 1;
    let height = 0;
    const rx = b[0] - a[0];
    const ry = b[1] - a[1];
    for (const wall of this.near(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1]))) {
      const t = meeting(a[0], a[1], rx, ry, wall);
      if (t < share) [share, height] = [t, wall[5]];
    }
    return { share, height };
  }
  /** A building stands between two points of the street. */
  hides(a: V2, b: V2) {
    const [rx, ry] = [b[0] - a[0], b[1] - a[1]];
    const steps = Math.ceil(Math.hypot(rx, ry) / 4);
    let cell = "";
    for (let i = 0; i <= steps; i++) {
      const next = `${Math.floor((a[0] + (rx * i) / steps) / 8)},${Math.floor((a[1] + (ry * i) / steps) / 8)}`;
      if (next === cell) continue;
      cell = next;
      if (this.cells.get(cell)?.some((k) => this.tall[k] && meeting(a[0], a[1], rx, ry, this.s[k]) < 1)) return true;
    }
    return false;
  }
  /** Fraction of the path a -> b covered before the first wall (1 if none). */
  distance(a: V2, b: V2) {
    return this.first(a, b).share;
  }
  isFree(a: V2, b: V2) {
    return this.distance(a, b) === 1;
  }
}

/** Walls of districts that touch, as one. Each one only holds what stands on its own ground; `outside` holds the rest: the simple shapes around them. */
export class JoinedObstacles extends Obstacles {
  /** Those of the surroundings: they only count out of every district. */
  outside: Obstacles[] = [];
  private readonly parts: { frame: Frame; walls: Obstacles }[] = [];

  constructor() {
    super([], { water: [] });
  }
  join(frame: Frame, walls: Obstacles) {
    this.parts.push({ frame, walls });
  }
  leave(walls: Obstacles) {
    this.parts.splice(
      this.parts.findIndex((p) => p.walls === walls),
      1,
    );
  }

  /** Everything that a move inside this rectangle can meet. */
  private concerned(x0: number, z0: number, x1: number, z1: number) {
    const met: Obstacles[] = [];
    for (const { frame, walls } of this.parts) {
      if (x1 < frame.x0 || x0 > frame.x1 || z1 < frame.z0 || z0 > frame.z1) continue;
      met.push(walls);
      // Well inside a district, nothing else counts.
      if (x0 > frame.x0 && x1 < frame.x1 && z0 > frame.z0 && z1 < frame.z1) return met;
    }
    return met.concat(this.outside);
  }
  private at(x: number, z: number) {
    return (this.parts.find(({ frame }) => inFrame([x, z], frame)) ?? this.parts[0])?.walls;
  }

  override cellar(x: number, z: number) {
    return this.at(x, z)?.cellar(x, z) ?? null;
  }
  override addDiscs(l: Disc[], soft = false) {
    for (const q of l) this.at(q[0], q[1])?.addDiscs([q], soft);
  }
  override removeDisc(disc: Disc) {
    for (const { walls } of this.parts) walls.removeDisc(disc);
  }
  override pushOut(p: { x: number; z: number }, r: number, through = false, over = 0) {
    const met = this.concerned(p.x - r, p.z - r, p.x + r, p.z + r);
    if (met.length === 1) return met[0].pushOut(p, r, through, over);
    const total = { x: 0, z: 0, hit: false, narrow: false };
    for (const walls of met) {
      const { x, z, hit, narrow } = walls.pushOut({ x: p.x + total.x, z: p.z + total.z }, r, through, over);
      total.x += x;
      total.z += z;
      total.hit ||= hit;
      total.narrow ||= narrow === true;
    }
    return total;
  }
  private around(a: V2, b: V2) {
    return this.concerned(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1]));
  }
  override first(a: V2, b: V2) {
    let best = { share: 1, height: 0 };
    for (const walls of this.around(a, b)) {
      const found = walls.first(a, b);
      if (found.share < best.share) best = found;
    }
    return best;
  }
  override hides(a: V2, b: V2) {
    return this.around(a, b).some((walls) => walls.hides(a, b));
  }
}
