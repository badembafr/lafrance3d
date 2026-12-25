import type { Zone } from "../data/zone.ts";
import { inFrame, type V2 } from "../shared/coordinates.ts";
import { clamp, d2, wrapAngle } from "../shared/geometry.ts";
import { rand } from "../shared/random.ts";
import type { Obstacles } from "./obstacles.ts";

/** Stretch of street between two junctions, in its direction of traffic. */
interface Stretch {
  start: string;
  end: string;
  pts: V2[];
  length: number;
  /** Traffic goes both ways. */
  doubled: boolean;
  /** Wide enough for two lanes. */
  wide: boolean;
  name: string | null;
  /** Junction that cars leave from, in a one-way street. */
  departure: string | null;
  /** Offsets from the axis surveyed by hand: cars southbound and northbound, then bikes. */
  offsets?: number[][];
}
interface RawPoint {
  p: V2;
  name: string | null;
  gap: number;
}
export interface ItineraryOptions {
  seed: number;
  /** In meters. */
  length: number;
  bike: boolean;
  /** Distance kept from the edges of the zone. */
  margin: number;
  departure?: V2;
}
export interface Position {
  x: number;
  z: number;
  heading: number;
  name: string | null;
}

const key = (p: V2) => `${Math.round(p[0])},${Math.round(p[1])}`;
const NOT_DRIVABLE = /Escalier/;
const CAR_FREE = /Sentier|empierr|Chemin/;

/** Continuous circuit in the real streets (BD TOPO axes), one point per meter. */
export class Itinerary {
  readonly pts: V2[] = [];
  readonly names: (string | null)[] = [];

  constructor(zone: Zone, obstacles: Obstacles, options: ItineraryOptions) {
    const stretches = withoutDeadEnds(stretchesOf(zone, obstacles, options));
    if (!stretches.length) return;
    const line = soften(sample(path(stretches, options)));
    const offsets = discard(line, obstacles, options.bike ? 0.75 : 1.2);
    line.forEach((q, i) => {
      const d = Math.hypot(...offsets[i]);
      const f = d > 1.8 ? 1.8 / d : 1;
      this.pts.push([q.p[0] + offsets[i][0] * f, q.p[1] + offsets[i][1] * f]);
      this.names.push(q.name);
    });
  }

  get length() {
    return Math.max(0, this.pts.length - 3);
  }

  /** Position and heading at distance `s`, in meters from the start. */
  en(s: number): Position {
    const n = this.pts.length - 2;
    const i = clamp(Math.floor(s), 0, n - 1);
    const f = Math.min(1, s - i);
    const a = this.pts[i];
    const b = this.pts[i + 1];
    const c = this.pts[Math.min(n + 1, i + 2)];
    const heading1 = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const heading2 = Math.atan2(c[1] - b[1], c[0] - b[0]);
    return {
      x: a[0] + (b[0] - a[0]) * f,
      z: a[1] + (b[1] - a[1]) * f,
      heading: heading1 + wrapAngle(heading2 - heading1) * f,
      name: this.names[i],
    };
  }

  /** Distance along the circuit of its closest point. */
  chainage(p: V2) {
    let best = 0;
    let distance = Infinity;
    for (let i = 0; i < this.length; i++) {
      const d = d2(this.pts[i], p);
      if (d < distance) {
        distance = d;
        best = i;
      }
    }
    return best;
  }
}

function stretchesOf(zone: Zone, obstacles: Obstacles, { bike, margin }: ItineraryOptions): Stretch[] {
  const res: Stretch[] = [];
  for (const road of zone.roads) {
    if (road.level !== 0 || NOT_DRIVABLE.test(road.nature) || (!bike && CAR_FREE.test(road.nature))) continue;
    const { pts } = road;
    if (pts.some((p) => !inFrame(p, zone.frame, margin))) continue;
    if (pts.some((p, i) => i > 0 && !obstacles.isFree(pts[i - 1], p))) continue;
    const inverse = !bike && road.direction === "Sens inverse";
    const direction = inverse ? pts.slice().reverse() : pts;
    const surveys = road.offsets;
    res.push({
      start: key(direction[0]),
      end: key(direction[direction.length - 1]),
      pts: direction,
      length: pts.reduce((t, p, i) => (i ? t + d2(pts[i - 1], p) : 0), 0),
      doubled: road.direction === "Double sens" || bike,
      wide: road.direction === "Double sens" && (road.width ?? 4) >= 4,
      name: road.name,
      departure: road.direction === "Sens direct" ? key(pts[0]) : road.direction === "Sens inverse" ? key(pts[pts.length - 1]) : null,
      offsets: surveys && inverse ? surveys.slice().reverse() : surveys,
    });
  }
  return res;
}

/** Removes dead ends, to avoid making U-turns all the time. */
function withoutDeadEnds(stretches: Stretch[]) {
  let rest = stretches;
  for (let k = 0; k < 6; k++) {
    const count = new Map<string, number>();
    for (const t of rest) for (const c of [t.start, t.end]) count.set(c, (count.get(c) ?? 0) + 1);
    const keep = rest.filter((t) => count.get(t.start)! > 1 && count.get(t.end)! > 1);
    if (keep.length === rest.length || keep.length < 4) break;
    rest = keep;
  }
  return rest;
}

/** Links the stretches: the least visited first, without sharp turns, in the direction of traffic when possible. */
function path(stretches: Stretch[], { seed, length, bike, departure }: ItineraryOptions): RawPoint[] {
  const random = rand(seed);
  const links = new Map<string, Stretch[]>();
  for (const t of stretches) for (const c of [t.start, t.end]) links.set(c, [...(links.get(c) ?? []), t]);
  const D = departure ?? stretches[Math.floor(random() * stretches.length)].pts[0];
  const distance = (t: Stretch) => Math.min(...t.pts.map((p) => d2(p, D)));
  const passages = new Map<Stretch, number>();
  const raw: RawPoint[] = [];
  let t = stretches.reduce((m, x) => (distance(x) < distance(m) ? x : m));
  let here = t.start;
  for (let total = 0; total < length; ) {
    const go = t.start === here;
    const pts = go ? t.pts : t.pts.slice().reverse();
    const offsets = t.offsets && (go ? t.offsets : t.offsets.slice().reverse());
    const usual = t.wide ? (bike ? 1.3 : 1.5) : bike ? 0.6 : 0;
    pts.forEach((p, i) => {
      const southward = pts[Math.min(pts.length - 1, i + 1)][1] - pts[Math.max(0, i - 1)][1] > 0;
      const survey = offsets?.[i];
      raw.push({ p, name: t.name, gap: survey ? survey[(bike ? 2 : 0) + (southward ? 0 : 1)] : usual });
    });
    total += t.length;
    passages.set(t, (passages.get(t) ?? 0) + 1);
    here = go ? t.end : t.start;
    const previous = t;
    const proceed = (links.get(here) ?? []).filter((x) => x !== previous && (x.doubled || x.start === here));
    if (!proceed.length) {
      if (!t.doubled) break;
      continue;
    }
    const u = pts[pts.length - 1];
    const w = pts[Math.max(0, pts.length - 2)];
    const cost = (x: Stretch) => {
      const q = x.start === here ? x.pts[1] : x.pts[x.pts.length - 2];
      const bend = Math.abs(wrapAngle(Math.atan2(q[1] - u[1], q[0] - u[0]) - Math.atan2(u[1] - w[1], u[0] - w[0])));
      const wrongWay = x.departure && x.departure !== here ? 9 : 0;
      return (passages.get(x) ?? 0) * 3 + (bend > 2.3 ? 6 : bend * 0.4) + random() * 0.8 - (x.name ? 0.6 : 0) + wrongWay;
    };
    t = proceed.reduce((m, x) => (cost(x) < cost(m) ? x : m));
  }
  return raw;
}

/** One point per meter, shifted to the right of the axis. */
function sample(raw: RawPoint[]) {
  const line: { p: V2; name: string | null }[] = [];
  for (let i = 1; i < raw.length; i++) {
    const a = raw[i - 1].p;
    const { p: b, name, gap } = raw[i];
    const d = d2(a, b);
    if (d < 0.05) continue;
    const dir: V2 = [(b[0] - a[0]) / d, (b[1] - a[1]) / d];
    const n = Math.max(1, Math.round(d));
    for (let k = 0; k < n; k++) {
      const s = (k + 0.5) / n;
      line.push({ p: [a[0] + (b[0] - a[0]) * s - dir[1] * gap, a[1] + (b[1] - a[1]) * s + dir[0] * gap], name });
    }
  }
  return line;
}

const average = (a: V2, b: V2, c: V2): V2 => [(a[0] + 2 * b[0] + c[0]) / 4, (a[1] + 2 * b[1] + c[1]) / 4];

function soften(line: { p: V2; name: string | null }[]) {
  let l = line;
  for (let k = 0; k < 14; k++) {
    const m = l;
    l = m.map((q, i) => (i && i < m.length - 1 ? { name: q.name, p: average(m[i - 1].p, q.p, m[i + 1].p) } : q));
  }
  return l;
}

/** Offsets that keep the line away from parked cars, posts and walls, then smooth out. */
function discard(line: { p: V2 }[], obstacles: Obstacles, margin: number): V2[] {
  let offsets = line.map((): V2 => [0, 0]);
  for (let t = 0; t < 5; t++) {
    line.forEach((q, i) => {
      const p = obstacles.pushOut({ x: q.p[0] + offsets[i][0], z: q.p[1] + offsets[i][1] }, margin);
      offsets[i] = [offsets[i][0] + p.x, offsets[i][1] + p.z];
    });
    for (let k = 0; k < 4; k++) {
      const m = offsets;
      offsets = m.map((e, i) => (i && i < m.length - 1 ? average(m[i - 1], e, m[i + 1]) : e));
    }
  }
  return offsets;
}
