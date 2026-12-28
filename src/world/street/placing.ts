import type { Disc, Obstacles } from "../../game/obstacles.ts";
import { type Frame, inFrame, type V2 } from "../../shared/coordinates.ts";
import { d2 } from "../../shared/geometry.ts";
import { closest, type Line, type Street } from "./network.ts";

/** The drawn carriageway is worth 1, a sidewalk 0. */
const CURB = 0.55;
/** Nothing stands closer to the curb than this. */
const MARGIN = 0.25;
const AROUND = Array.from({ length: 8 }, (_, k): V2 => [Math.cos((k * Math.PI) / 4), Math.sin((k * Math.PI) / 4)]);

/**
 * Where an object may stand. Public data is right within one or two meters: a bin or a bike dock can land in the middle of the street.
 * Everything that is placed by the game goes through here. What finds no room is left out: missing is better than in the way.
 */
export class Placing {
  /** Space already taken: [x, z, radius]. */
  readonly discs: Disc[] = [];

  constructor(
    private readonly frame: Frame,
    private readonly walls: Obstacles,
    private readonly road: (x: number, z: number) => number,
    private readonly trams: Line[],
    private readonly carriageways: Street[],
    readonly height: (p: V2) => number = () => 0,
  ) {}

  /** Exactly on the drawn carriageway. */
  isStreet = (p: V2) => this.road(...p) > CURB;
  /** Well inside the district. */
  inside = (p: V2) => inFrame(p, this.frame, 3);

  /** On the carriageway as it is drawn, or too close to it for an object of this radius. */
  onRoad(p: V2, r = 0) {
    const reach = Math.max(r, MARGIN);
    return this.road(...p) > CURB || AROUND.some(([a, b]) => this.road(p[0] + a * reach, p[1] + b * reach) > CURB);
  }

  onTram(p: V2, d: number) {
    return this.trams.some((line) => line.p.some((q) => d2(p, q) < d));
  }

  /** Clear of walls and of what is already there. */
  isFree(p: V2, r = 0.5) {
    return inFrame(p, this.frame, 3) && !this.walls.pushOut({ x: p[0], z: p[1] }, r).hit && !this.discs.some((q) => d2(p, [q[0], q[1]]) < q[2] + r);
  }

  /** The one rule every object obeys. */
  fits(p: V2, r: number, tram = 1.8) {
    return !this.onRoad(p, r) && this.isFree(p, r) && !this.onTram(p, tram);
  }

  /** `breaks`: speed at which it gives way, in m/s. */
  take(p: V2, r: number, breaks?: number) {
    this.discs.push([...p, r, breaks]);
  }

  /** Half a meter behind the closest curb met from `p` in these directions, or in the middle of an island too narrow for that. */
  behindCurb(p: V2, directions: V2[], reach: number, stands = (q: V2) => !this.onRoad(q)): V2 | null {
    for (let d = 0.25; d < reach; d += 0.25)
      for (const n of directions) {
        const at = (l: number): V2 => [p[0] + n[0] * l, p[1] + n[1] * l];
        if (stands(at(d))) return at(stands(at(d + 0.35)) ? d + 0.35 : d);
      }
    return null;
  }

  /** A point that lands on the real carriageway moves back to the sidewalk, on its own side. */
  offRoad(p: V2): V2 {
    if (!this.onRoad(p)) return p;
    const k = closest(p, this.carriageways);
    const l = k.d || 1;
    const aside: V2 = [(p[0] - k.q[0]) / l, (p[1] - k.q[1]) / l];
    return this.behindCurb(p, [aside], 6) ?? this.behindCurb(p, [...AROUND], 15) ?? p;
  }

  /** Closest place where an object fits, less than `reach` meters away and on the same side of the walls. */
  near(p: V2, r: number, reach = 6): V2 | null {
    if (this.fits(p, r)) return p;
    for (let d = 0.5; d < reach; d += 0.5)
      for (let k = 0; k < 12; k++) {
        const a = (k * Math.PI) / 6;
        const q: V2 = [p[0] + Math.cos(a) * d, p[1] + Math.sin(a) * d];
        if (this.fits(q, r) && this.walls.isFree(p, q)) return q;
      }
    return null;
  }

  /**
   * Objects side by side, such as bike docks. The row takes the heading that holds the most of them,
   * and stops at a curb or a wall instead of crossing the street. `depth`: how far they stick out to their right.
   */
  row(center: V2, wanted: number, stride: number, r: number, headings: number[], depth = 0): { places: V2[]; heading: number } {
    const start = this.near(center, r) ?? center;
    let best = { places: [] as V2[], heading: headings[0] };
    for (const heading of headings.flatMap((h) => (depth ? [h, h + Math.PI] : [h]))) {
      const [c, s] = [Math.cos(heading), Math.sin(heading)];
      const places: V2[] = [];
      for (const way of [1, -1])
        for (let i = way > 0 ? 0 : 1, last = start; places.length < wanted && i < wanted; i++) {
          const p: V2 = [start[0] + c * i * stride * way, start[1] + s * i * stride * way];
          const out: V2 = [p[0] - s * depth, p[1] + c * depth];
          if (this.onRoad(p, r) || (depth && this.onRoad(out, r)) || !this.walls.isFree(last, p)) break;
          last = p;
          if (this.fits(p, r) && (!depth || this.fits(out, r))) places.push(p);
        }
      if (places.length > best.places.length) best = { places, heading };
    }
    return best;
  }
}
