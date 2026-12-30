import type { Zone } from "../../data/zone.ts";
import type { V2 } from "../../shared/coordinates.ts";
import { d2, projected } from "../../shared/geometry.ts";
import { GIVES_WAY } from "./breakables.ts";
import { closest, type Street } from "./network.ts";
import type { Placing } from "./placing.ts";
import type { Mat, Signal } from "./signs.ts";

/** Between the curb and a post, and the widest half of a street; in meters. The map often makes a boulevard narrower than it is. */
const SETBACK = 0.55;
const WIDEST = 11;
/** A sign keeps clear of what would hide it or be hidden: shelters along the curb, other posts. */
const CLEAR = { shelter: 4.2, post: 3, crossing: 1.2 };
/** The same sign is not read twice in a row by the same drivers: how long one stands for what follows, and the width of the way that it speaks to, in meters. */
const HOLDS = { along: 28, across: 8.5 };
/** How far a sign may slide along its street to find room. */
const SLACK = 8;

type Point = { p: V2; tags: Record<string, string> };
const at = (p: V2, heading: number, along: number, right = 0): V2 => [
  p[0] + Math.cos(heading) * along - Math.sin(heading) * right,
  p[1] + Math.sin(heading) * along + Math.cos(heading) * right,
];

/**
 * Foot of a post for whoever drives with this heading: on their right (`side` 1) or left (-1), behind the real curb of the street they are in.
 * Nothing when the first curb met belongs to another street: in the middle of a junction there is no right side.
 */
export function curbside(placing: Placing, streets: Street[], axis: V2, way: number, side: 1 | -1 = 1, setback = SETBACK): V2 | null {
  const { r: street } = closest(axis, streets);
  let curb = street.l / 2;
  if (placing.isStreet(axis)) {
    curb = 0;
    while (placing.isStreet(at(axis, way, 0, curb * side)) && curb < WIDEST) curb += 0.1;
    if (curb >= WIDEST || curb < 1) return null;
  }
  const foot = at(axis, way, 0, (curb + setback) * side);
  const { r: mine } = closest(foot, streets);
  if (mine !== street && (!street.name || mine.name !== street.name)) return null;
  return placing.onRoad(foot, 0.3) ? null : foot;
}

interface Branch {
  street: Street;
  /** Heading of the street as it leaves the junction. */
  away: number;
}
const key = (p: V2) => `${Math.round(p[0])},${Math.round(p[1])}`;

/** Junctions where a driver really has a choice. A boulevard that splits into two carriageways, or changes its number of lanes, is not one. */
export function junctions(streets: Street[]) {
  const nodes = new Map<string, Branch[]>();
  for (const street of streets) {
    const { pts } = street;
    for (const [i, j] of [
      [0, 1],
      [pts.length - 1, pts.length - 2],
    ]) {
      const [p, q] = [pts[i], pts[j]];
      const branches = nodes.get(key(p)) ?? [];
      nodes.set(key(p), [...branches, { street, away: Math.atan2(q[1] - p[1], q[0] - p[0]) }]);
    }
  }
  const real = new Map<string, Branch[]>();
  for (const [k, branches] of nodes) {
    if (branches.length < 3) continue;
    const names = new Set(branches.map((b) => b.street.name ?? b.street.pts));
    // One name only: a real crossing of two parts of the same street has branches on both sides of it.
    const crosses = branches.some((a) => branches.every((b) => a === b || Math.abs(Math.sin(a.away - b.away)) > 0.6));
    if (names.size > 1 || crosses) real.set(k, branches);
  }
  return { isJunction: (p: V2) => real.has(key(p)), branches: (p: V2) => real.get(key(p)) ?? [] };
}

/** Where a street really begins, `s` meters after its end: once out of the junction, it has its own two curbs. */
function mouth(placing: Placing, streets: Street[], path: V2[]): { p: V2; heading: number } | null {
  for (let s = 1; s < 26; s += 0.5) {
    const here = along(path, s);
    if (!here) return null;
    const { p, heading } = here;
    if (curbside(placing, streets, p, heading, 1) && curbside(placing, streets, p, heading, -1)) return { p: at(p, heading, 0.8), heading };
  }
  return null;
}
/** Point and heading after `s` meters of a path. */
export function along(path: V2[], s: number): { p: V2; heading: number } | null {
  for (let i = 1; i < path.length; i++) {
    const [a, b] = [path[i - 1], path[i]];
    const l = d2(a, b);
    const heading = Math.atan2(b[1] - a[1], b[0] - a[0]);
    if (s <= l) return { p: at(a, heading, s), heading };
    s -= l;
  }
  return null;
}
/** A one-way street followed in the direction of its traffic; nothing for a two-way street. */
const flow = (street: Street): V2[] | null =>
  street.direction === "Sens direct" ? street.pts : street.direction === "Sens inverse" ? street.pts.slice().reverse() : null;

export interface RoadSigns {
  mats: Mat[];
  /** Plants a sign read by whoever drives with heading `way`; `slack`: how far back and ahead it may slide. Returns whether it found its place. */
  plant: (axis: V2, way: number, kinds: Signal[], options?: { side?: 1 | -1; back?: number; ahead?: number }) => boolean;
}

/** Another sign already says this to whoever drives with heading `way` past `p`. */
function said(mats: Mat[], p: V2, way: number, kind: string) {
  return mats.some((m) => {
    if (m.p === p || !m.l.some((l) => l.n === kind && Math.cos(l.heading - way - Math.PI) > 0.8)) return false;
    const [dx, dz] = [m.p[0] - p[0], m.p[1] - p[1]];
    const along = Math.abs(dx * Math.cos(way) + dz * Math.sin(way));
    return along < HOLDS.along && Math.abs(dz * Math.cos(way) - dx * Math.sin(way)) < HOLDS.across;
  });
}

/**
 * Road signs, where the rules of the road want them: on the right of whoever reads them, facing them, just behind the curb of their own street.
 * What finds no such place is left out: a missing sign misleads nobody, a misplaced one looks like a bug.
 */
export function buildRoadSigns(zone: Zone, streets: Street[], placing: Placing, stops: V2[]): RoadSigns {
  const mats: Mat[] = [];
  const roads = streets.filter((s) => s.road);
  const inside = (p: V2) => placing.inside(p);
  const nodes: Point[] = zone.osm.filter((o) => o.pts.length === 1 && inside(o.pts[0])).map((o) => ({ p: o.pts[0], tags: o.tags }));
  /** Tracks of real trains: a road sign has nothing to do in the ballast. */
  const rails = zone.osm.filter((o) => o.tags.railway === "rail" && o.pts.length > 1).map((o) => o.pts);
  const onRails = (p: V2) => rails.some((l) => l.some((q, i) => i > 0 && projected(p, l[i - 1], q).d < 3.5));
  const crossings = nodes.filter((o) => o.tags.highway === "crossing").map((o) => o.p);

  const plant: RoadSigns["plant"] = (axis, way, kinds, { side = 1, back = SLACK, ahead = 0 } = {}) => {
    const home = closest(axis, roads);
    for (let k = 0; k <= Math.max(back, ahead) * 2; k++) {
      const s = (k % 2 ? -1 : 1) * Math.ceil(k / 2);
      if (s < -back || s > ahead) continue;
      const here = at(axis, way, s);
      const near = closest(here, roads);
      // It must still belong to the same street, and not to the one that crosses it.
      if (near.r !== home.r || near.d > 1.5) continue;
      const foot = curbside(placing, roads, near.q, way, side);
      if (!foot || !inside(foot) || placing.onTram(foot, 1.9) || onRails(foot)) continue;
      if (stops.some((q) => d2(q, foot) < CLEAR.shelter) || crossings.some((q) => d2(q, foot) < CLEAR.crossing)) continue;
      // A tram line is two tracks, and a crossing several nodes: one sign for all of them.
      kinds = kinds.filter((kind) => !said(mats, foot, way, kind));
      if (!kinds.length) return true;
      const post = mats.find((m) => d2(m.p, foot) < CLEAR.post);
      if (post) {
        const same = post.l.every((l) => Math.cos(l.heading - way - Math.PI) > 0.9);
        if (!same || post.l.length + kinds.length > 2 || post.l.some((l) => kinds.includes(l.n))) continue;
        post.l.unshift(...kinds.map((n) => ({ n, heading: way + Math.PI })));
        return true;
      }
      if (!placing.isFree(foot, 0.25)) continue;
      mats.push({ p: foot, y: placing.height(foot), heading: way + Math.PI, l: kinds.map((n) => ({ n, heading: way + Math.PI })) });
      placing.take(foot, 0.08, GIVES_WAY.sign);
      return true;
    }
    return false;
  };

  const { isJunction } = junctions(roads);
  const halves = (s: Street) => /2 chauss/.test(s.nature ?? "");
  for (const street of roads) {
    const path = flow(street);
    if (!path || d2(path[0], path[path.length - 1]) < 14) continue;
    if (isJunction(path[path.length - 1])) {
      // Read by whoever would come in the wrong way: on their right, which is the island of a boulevard with two carriageways.
      const end = mouth(placing, roads, path.slice().reverse());
      if (end) plant(end.p, end.heading, ["noEntry"], { back: 0, ahead: 3 });
    }
    if (isJunction(path[0]) && !halves(street)) {
      const start = mouth(placing, roads, path);
      if (start) plant(start.p, start.heading, ["oneWay"], { back: 0, ahead: 4 });
    }
  }

  // Dead ends: nothing else leaves from the far end.
  const ends = new Map<string, number>();
  for (const s of streets) for (const p of [s.pts[0], s.pts[s.pts.length - 1]]) ends.set(key(p), (ends.get(key(p)) ?? 0) + 1);
  for (const street of roads)
    if (street.doubled && street.name)
      for (const path of [street.pts, street.pts.slice().reverse()]) {
        const far = path[path.length - 1];
        if (ends.get(key(far)) !== 1 || !inside(at(far, 0, 12)) || !inside(at(far, 0, -12)) || !isJunction(path[0])) continue;
        const start = mouth(placing, roads, path);
        if (start) plant(start.p, start.heading, ["deadEnd"], { back: 0, ahead: 4 });
      }

  const lanes = zone.osm.filter(
    (o) => o.pts.length > 1 && /^(residential|tertiary|secondary|primary|unclassified|living_street)$/.test(o.tags.highway ?? ""),
  );
  /** Heading of a map lane where it passes through a node, and that lane. */
  const laneAt = (p: V2) => {
    for (const lane of lanes) {
      const i = lane.pts.findIndex((q) => d2(p, q) < 0.4);
      if (i < 0) continue;
      const [a, b] = [lane.pts[Math.max(0, i - 1)], lane.pts[Math.min(lane.pts.length - 1, i + 1)]];
      return { lane, heading: Math.atan2(b[1] - a[1], b[0] - a[0]) };
    }
    return null;
  };

  // A limit is announced where it drops, not at every corner: in town, 50 goes without saying.
  const limit = (tags: Record<string, string>) => (tags.highway === "living_street" ? 20 : Number(tags.maxspeed ?? 50));
  for (const lane of lanes) {
    const slow = limit(lane.tags);
    if (slow !== 20 && slow !== 30) continue;
    for (const path of lane.tags.oneway === "yes" ? [lane.pts] : [lane.pts, lane.pts.slice().reverse()]) {
      const before = lanes.filter((o) => o !== lane && o.pts.some((q) => d2(q, path[0]) < 0.4));
      if (!before.some((o) => limit(o.tags) > slow)) continue;
      const start = along(path, 7);
      if (start && inside(start.p)) plant(start.p, start.heading, [slow === 20 ? "meet" : "v30"], { back: 0, ahead: SLACK });
    }
  }

  /** Both directions of a two-way street, the only one of a one-way street. */
  const ways = (street: Street, heading: number) =>
    street.doubled ? [heading, heading + Math.PI] : [street.direction === "Sens inverse" ? heading + Math.PI : heading];
  for (const { p, tags } of nodes) {
    const near = closest(p, roads);
    if (near.d > 6) continue;
    // A crossing without lights is only signed on the busy streets.
    if (
      tags.highway === "crossing" &&
      /^(uncontrolled|marked)$/.test(tags.crossing ?? "") &&
      /primary|secondary|tertiary/.test(laneAt(p)?.lane.tags.highway ?? "")
    )
      for (const way of ways(near.r, near.heading)) plant(at(near.q, way, -2.6), way, ["pedestrian"], { back: 3 });
    if (/^(tram_level_crossing|level_crossing)$/.test(tags.railway ?? ""))
      for (const way of ways(near.r, near.heading)) plant(at(near.q, way, -10), way, ["tram"], { back: SLACK, ahead: 2 });
    const kind: Signal | null = tags.highway === "stop" ? "stop" : tags.highway === "give_way" ? "giveWay" : null;
    if (!kind) continue;
    // `direction` follows the drawing of the map lane, which can be the opposite of ours; without it, the sign speaks to those who reach the junction.
    const lane = laneAt(p);
    const heading = lane?.heading ?? near.heading;
    const ahead = roads.flatMap((s) => [s.pts[0], s.pts[s.pts.length - 1]]).filter((q) => isJunction(q) && d2(p, q) < 40);
    const goal = ahead.sort((a, b) => d2(a, p) - d2(b, p))[0];
    const toward = goal && Math.cos(heading) * (goal[0] - p[0]) + Math.sin(heading) * (goal[1] - p[1]) < 0 ? heading + Math.PI : heading;
    const way = tags.direction === "backward" ? heading + Math.PI : tags.direction === "forward" ? heading : toward;
    plant(near.q, way, [kind], { back: 3, ahead: 1 });
  }

  for (const lot of zone.osm)
    if (lot.tags.amenity === "parking" && lot.pts.length > 3 && !/private|no/.test(lot.tags.access ?? "")) {
      const [p] = lot.pts.slice().sort((a, b) => closest(a, roads).d - closest(b, roads).d);
      const near = closest(p, roads);
      if (near.d < 30) for (const way of ways(near.r, near.heading)) if (plant(near.q, way, ["parking"], { back: SLACK, ahead: 2 })) break;
    }
  return { mats, plant };
}

export interface BadSign {
  p: V2;
  n: string;
  why: string;
}
/** Reads every planted sign again, as a driver would: `npm run inspect` lists what is wrong. */
export function judge(mats: Mat[], streets: Street[], placing: Placing, stops: V2[]): BadSign[] {
  const bad: BadSign[] = [];
  for (const { p, l } of mats)
    for (const { n, heading } of l) {
      const wrong = (why: string) => bad.push({ p, n, why });
      const k = closest(p, streets);
      const way = heading + Math.PI;
      if (placing.onRoad(p, 0.1)) wrong("on the carriageway");
      // Toward the axis of the street, the carriageway begins within two steps; a shared lane has none.
      const toward = Math.atan2(k.q[1] - p[1], k.q[0] - p[0]);
      const begins = [0.4, 0.8, 1.2, 1.6].some((d) => placing.isStreet(at(p, toward, d)));
      if (!begins && (placing.isStreet(k.q) || k.d > k.r.l / 2 + 1.5)) wrong("far from the curb");
      if (Math.abs(Math.sin(way - k.heading)) > 0.6) wrong("turned away from the traffic");
      const right = -Math.sin(way) * (p[0] - k.q[0]) + Math.cos(way) * (p[1] - k.q[1]);
      if (right < 0) wrong("on the left of whoever reads it");
      if (stops.some((q) => d2(p, q) < CLEAR.shelter - 0.4)) wrong("in front of a shelter");
      if (said(mats, p, way, n)) wrong("said twice in a row");
      if (mats.some((m) => m.p !== p && d2(m.p, p) < CLEAR.post - 1)) wrong("against another post");
    }
  return bad;
}
