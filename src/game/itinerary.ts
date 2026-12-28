import type { Zone } from "../data/zone.ts";
import { type Frame, inFrame, type V2 } from "../shared/coordinates.ts";
import { clamp, d2, projected, wrapAngle } from "../shared/geometry.ts";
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
  /** How little one wants to drive there again. */
  wear: number;
  /** Junction that cars leave from, in a one-way street. */
  departure: string | null;
  /** Offsets from the axis surveyed by hand: cars southbound and northbound, then bikes. */
  offsets?: number[][];
  /** Of the carriageway, in meters. */
  width: number;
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
  /** Leaves the district by a street that goes on outside, then comes in by another one: one way after the other, with a gap between them. */
  through?: boolean;
  /** A bus: it keeps to a street that has one of these stops and to those that go straight on, in the bus lane where there is one. */
  stops?: V2[];
  /** Which of these streets, for the second bus and the next ones. */
  line?: number;
}
export interface Position {
  x: number;
  z: number;
  heading: number;
  name: string | null;
}

const key = (p: V2) => `${Math.round(p[0])},${Math.round(p[1])}`;
/** With less than this inside the district, in meters, a way is not worth driving. */
const SHORTEST = 40;
/** Cars leave the district this far from its edge, in meters, by steps, and with this much room on each side. */
const AWAY = { reach: 95, step: 5, room: 3 };
/** From a bus stop to the axis of its street, at most; and the sharpest bend of a bus route, in radians. */
const AT_STOP = 16;
const STRAIGHT = 0.9;
/** In meters: a shorter bus route is not one. */
const LEADS_SOMEWHERE = 250;
const NOT_DRIVABLE = /Escalier/;
const CAR_FREE = /Sentier|empierr|Chemin/;
/** Most of the traffic goes there: cars take these streets more often than the others. */
const BUSY = /^(boulevard|avenue)\b/i;
const WEAR = { busy: 1.2, usual: 3 };

/** Streets that leave the district, as far as cars drive on them. */
export function streetsOutside(zone: Zone, obstacles: Obstacles) {
  const outer = new Set<string>();
  const mapped = stretchesOf(zone, obstacles, { bike: false, margin: 0, through: true }, outer);
  return mapped.concat(goingOn(mapped, outer, zone.frame, obstacles)).filter(({ pts }) => pts.some((p) => !inFrame(p, zone.frame)));
}

/** Continuous circuit in the real streets (BD TOPO axes), one point per meter; or several ways through the district, one after the other. */
export class Itinerary {
  readonly pts: V2[] = [];
  readonly names: (string | null)[] = [];
  /** For each point, the last one of its way. */
  private readonly last: number[] = [];

  constructor(zone: Zone, obstacles: Obstacles, options: ItineraryOptions) {
    const outer = new Set<string>();
    const mapped = stretchesOf(zone, obstacles, options, outer);
    const streets = withoutDeadEnds(mapped.concat(goingOn(mapped, outer, zone.frame, obstacles)), outer);
    const stretches = options.stops ? busRoute(streets, options.stops, options.line ?? 0, outer) : streets;
    if (!stretches.length) return;
    for (const way of ways(stretches, outer, options)) {
      const line = soften(sample(way));
      if (line.filter(({ p }) => inFrame(p, zone.frame)).length < SHORTEST) continue;
      const offsets = discard(line, obstacles, options.stops ? 1.4 : options.bike ? 0.75 : 1.2);
      const last = this.pts.length + line.length - 1;
      line.forEach((q, i) => {
        const d = Math.hypot(...offsets[i]);
        const f = d > 1.8 ? 1.8 / d : 1;
        this.pts.push([q.p[0] + offsets[i][0] * f, q.p[1] + offsets[i][1] * f]);
        this.names.push(q.name);
        this.last.push(last);
      });
    }
  }

  get length() {
    return Math.max(0, this.pts.length - 3);
  }

  /** Where the way that passes at distance `s` ends: the next one starts somewhere else. */
  end(s: number) {
    return this.last[clamp(Math.floor(s), 0, this.pts.length - 1)] - 2;
  }

  /** Position and heading at distance `s`, in meters from the start. */
  en(s: number): Position {
    const n = this.pts.length - 2;
    const i = Math.min(clamp(Math.floor(s), 0, n - 1), this.end(s));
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

  /** Where the way passes right here and goes the same way, or nothing: somebody can follow it from there without a jump. */
  joins(p: V2, heading: number, reach = 1.6) {
    let best: number | null = null;
    let distance = reach;
    for (let i = 2; i < this.length; i++) {
      const d = d2(this.pts[i], p);
      if (d >= distance || Math.abs(wrapAngle(this.en(i).heading - heading)) > 0.4) continue;
      distance = d;
      best = i;
    }
    return best;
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

/** `outer` receives the junctions outside the district: a street that ends there goes on, further than what is drawn. */
function stretchesOf(
  zone: Zone,
  obstacles: Obstacles,
  { bike, margin, through }: Pick<ItineraryOptions, "bike" | "margin" | "through">,
  outer: Set<string>,
): Stretch[] {
  const res: Stretch[] = [];
  for (const road of zone.roads) {
    if (road.level !== 0 || NOT_DRIVABLE.test(road.nature)) continue;
    // The national map gives no width to cycle tracks.
    if (!bike && (CAR_FREE.test(road.nature) || road.width == null)) continue;
    const { pts } = road;
    const out = pts.filter((p) => !inFrame(p, zone.frame, margin));
    if (out.length && !through) continue;
    if (pts.some((p, i) => i > 0 && !obstacles.isFree(pts[i - 1], p))) continue;
    for (const p of [pts[0], pts[pts.length - 1]]) if (out.includes(p)) outer.add(key(p));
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
      wear: !bike && BUSY.test(road.name ?? "") ? WEAR.busy : WEAR.usual,
      width: road.width ?? 4,
      departure: road.direction === "Sens direct" ? key(pts[0]) : road.direction === "Sens inverse" ? key(pts[pts.length - 1]) : null,
      offsets: surveys && inverse ? surveys.slice().reverse() : surveys,
    });
  }
  return res;
}

/** The map stops soon after the edge of the district: from there, real streets go straight on as long as nothing stands in the way. */
function goingOn(stretches: Stretch[], outer: Set<string>, frame: Frame, obstacles: Obstacles): Stretch[] {
  return [...outer].flatMap((junction) => {
    const here = stretches.filter((t) => t.start === junction || t.end === junction);
    const longer = here
      .filter((t) => t.name && (here.length === 1 || (BUSY.test(t.name) && here.every((x) => x === t || x.name !== t.name))))
      .map((t) => {
        const leaves = t.end === junction;
        const last = leaves ? t.pts.length - 1 : 0;
        const from = t.pts[last];
        const back = t.pts[leaves ? Math.max(0, last - 2) : Math.min(t.pts.length - 1, 2)];
        const d = d2(back, from) || 1;
        const [ux, uz] = [(from[0] - back[0]) / d, (from[1] - back[1]) / d];
        const at = (k: number, side: number): V2 => [from[0] + ux * k - uz * side, from[1] + uz * k + ux * side];
        const free = (k: number) =>
          !inFrame(at(k, 0), frame) && [-1, 0, 1].every((side) => obstacles.isFree(at(k - AWAY.step, side * AWAY.room), at(k, side * AWAY.room)));
        let length = 0;
        while (inFrame(at(length, 0), frame, -AWAY.reach) && free(length + AWAY.step)) length += AWAY.step;
        const pts: V2[] = [from, at(length, 0)];
        const offsets = t.offsets && [t.offsets[last], t.offsets[last]];
        if (!leaves) pts.reverse();
        return { ...t, start: key(pts[0]), end: key(pts[1]), pts, length, offsets };
      })
      .reduce<Stretch | null>((m, t) => (m && m.length > t.length ? m : t), null);
    if (!longer || longer.length < AWAY.step * 3) return [];
    outer.delete(junction);
    outer.add(otherEnd(longer, junction));
    return [longer];
  });
}

/** Removes dead ends, to avoid making U-turns all the time. */
function withoutDeadEnds(stretches: Stretch[], outer: Set<string>) {
  let rest = stretches;
  for (let k = 0; k < 6; k++) {
    const count = new Map<string, number>();
    for (const t of rest) for (const c of [t.start, t.end]) count.set(c, (count.get(c) ?? 0) + 1);
    const goesOn = (end: string) => count.get(end)! > 1 || outer.has(end);
    const keep = rest.filter((t) => goesOn(t.start) && goesOn(t.end));
    if (keep.length === rest.length || keep.length < 4) break;
    rest = keep;
  }
  return rest;
}

/** The other carriageway of a street starts beside the end of this one. */
const near = (junction: string, t: Stretch) => {
  const p = junction.split(",").map(Number) as V2;
  return [t.pts[0], t.pts[t.pts.length - 1]].some((q) => d2(p, q) < 40);
};

/** From each stop, the street straight on both ways, as far as it goes. */
function busRoute(stretches: Stretch[], stops: V2[], line: number, outer: Set<string>) {
  const route = new Set<Stretch>();
  const away = (t: Stretch, p: V2) => Math.min(...t.pts.slice(1).map((q, i) => projected(p, t.pts[i], q).d));
  /** Direction in which a stretch leaves a junction. */
  const leaves = (t: Stretch, junction: string) => {
    const [a, b] = t.start === junction ? t.pts : t.pts.slice(-2).reverse();
    return Math.atan2(b[1] - a[1], b[0] - a[0]);
  };
  const served = stops.flatMap((stop) => {
    const closest = stretches.filter((t) => t.name && t.wide === t.doubled).sort((a, b) => away(a, stop) - away(b, stop))[0];
    return closest && away(closest, stop) < AT_STOP ? [closest] : [];
  });
  const names = [...new Set(served.map((t) => t.name))];
  for (const first of served.filter((t) => t.name === names[line % names.length])) {
    route.add(first);
    for (const end of [first.start, first.end]) {
      let [t, junction] = [first, end];
      while (!outer.has(junction)) {
        const turn = (x: Stretch) => Math.abs(wrapAngle(leaves(x, junction) - leaves(t, junction) - Math.PI));
        const next = stretches.filter((x) => x !== t && (x.start === junction || x.end === junction)).sort((a, b) => turn(a) - turn(b))[0];
        if (!next || turn(next) > STRAIGHT || route.has(next)) break;
        route.add(next);
        [t, junction] = [next, otherEnd(next, junction)];
      }
    }
  }
  // Stops around a square lead nowhere: buses take the boulevards then.
  const long = [...route].reduce((sum, t) => sum + t.length, 0) > LEADS_SOMEWHERE;
  return long ? [...route] : stretches.filter((t) => BUSY.test(t.name ?? ""));
}

const otherEnd = (t: Stretch, end: string) => (t.start === end ? t.end : t.start);

/** For each stretch, the ends worth driving to: outside the district, or where another stretch goes on, and so on for ever. One-way streets make traps. */
function leadingOn(stretches: Stretch[], links: Map<string, Stretch[]>, outer: Set<string>) {
  const leads = new Map(stretches.map((t) => [t, new Set(t.doubled ? [t.start, t.end] : [t.end])]));
  const goesOn = (t: Stretch, end: string) => outer.has(end) || links.get(end)!.some((x) => x !== t && leads.get(x)!.has(otherEnd(x, end)));
  for (let changed = true; changed; ) {
    changed = false;
    for (const [t, ends] of leads) for (const end of ends) if (!goesOn(t, end)) changed = ends.delete(end);
  }
  return leads;
}

/** Links the stretches: the least visited first, without sharp turns, in the direction of traffic when possible. A new way starts each time one leaves the district. */
function ways(stretches: Stretch[], outer: Set<string>, { seed, length, bike, departure, stops }: ItineraryOptions): RawPoint[][] {
  const random = rand(seed);
  const links = new Map<string, Stretch[]>();
  for (const t of stretches) for (const c of [t.start, t.end]) links.set(c, [...(links.get(c) ?? []), t]);
  const leads = leadingOn(stretches, links, outer);
  const from = (junction: string) => (links.get(junction) ?? []).filter((x) => leads.get(x)!.has(otherEnd(x, junction)));
  const D = departure ?? stretches[Math.floor(random() * stretches.length)].pts[0];
  const distance = (t: Stretch) => Math.min(...t.pts.map((p) => d2(p, D)));
  const passages = new Map<Stretch, number>();
  const res: RawPoint[][] = [[]];
  const useful = stretches.filter((x) => leads.get(x)!.size);
  let t = (useful.length ? useful : stretches).reduce((m, x) => (distance(x) < distance(m) ? x : m));
  let here = useful.length && !leads.get(t)!.has(t.end) ? t.end : t.start;
  const mayLeave = [...outer].some((junction) => useful.some((x) => leads.get(x)!.has(junction)));
  for (let total = 0; total < length || (mayLeave && !outer.has(here) && total < length * 2); ) {
    const go = t.start === here;
    const pts = go ? t.pts : t.pts.slice().reverse();
    const offsets = t.offsets && (go ? t.offsets : t.offsets.slice().reverse());
    const usual = t.wide ? (bike ? 1.3 : 1.5) : bike ? 0.6 : 0;
    for (const [i, p] of pts.entries()) {
      const southward = pts[Math.min(pts.length - 1, i + 1)][1] - pts[Math.max(0, i - 1)][1] > 0;
      const survey = offsets?.[i];
      res[res.length - 1].push({ p, name: t.name, gap: survey ? survey[(bike || stops ? 2 : 0) + (southward ? 0 : 1)] : usual });
    }
    total += t.length;
    passages.set(t, (passages.get(t) ?? 0) + 1);
    here = go ? t.end : t.start;
    const previous = t;
    const proceed = from(here).filter((x) => x !== previous);
    if (!proceed.length && outer.has(here)) {
      // Out of the district: in again by the street that has been used the least.
      const ins = [...outer].flatMap((junction) =>
        // A bus comes back by the same street, cars by another one.
        from(junction).map((x) => {
          const again = stops ? (x.name === previous.name && near(junction, previous) ? -99 : 0) : x === previous ? 2 : 0;
          return { x, junction, note: (passages.get(x) ?? 0) * x.wear + random() + again };
        }),
      );
      if (!ins.length) break;
      ({ x: t, junction: here } = ins.reduce((m, x) => (x.note < m.note ? x : m)));
      res.push([]);
      continue;
    }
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
      return (passages.get(x) ?? 0) * x.wear + (bend > 2.3 ? 6 : bend * 0.4) + random() * 0.8 - (x.name ? 0.6 : 0) + wrongWay;
    };
    t = proceed.reduce((m, x) => (cost(x) < cost(m) ? x : m));
  }
  return res;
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
