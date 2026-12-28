import type { Zone } from "../../data/zone.ts";
import type { V2 } from "../../shared/coordinates.ts";
import { d2 } from "../../shared/geometry.ts";
import { Line } from "../street/network.ts";
import type { Place } from "./sidewalks.ts";

/** Where a passage comes out: a sidewalk, and the distance along it. */
export interface Exit {
  line: Line;
  s: number;
}
/** Short way from one sidewalk to another: around a corner, or across the street on a pedestrian crossing. */
export interface Passage {
  line: Line;
  /** At the start of the line, then at its end. */
  exits: [Exit, Exit];
  /** It runs on the carriageway: look before crossing. */
  road: boolean;
}

/** Two sidewalks whose ends are this close are one. */
const CORNER = 5;
/** A side street this narrow is crossed straight ahead, even where nothing is painted. */
const SIDE_STREET = 10.5;
/** Widest carriageway crossed in one go, on each side of the mapped point. */
const HALF_STREET = 13;
/** From the curb to the path that people follow on the sidewalk. */
const TO_SIDEWALK = 7.5;
/** Two crossings whose ends on a traffic island are this close are walked one after the other. */
const REFUGE = 16;
/** People keep this far from the axis of a tram track. */
export const TRAM_GAP = 2;

/** Every way to go from one sidewalk to another without walking where nobody should. */
export function passages(zone: Pick<Zone, "osm">, place: Place, lines: Line[]): Passage[] {
  return [...corners(place, lines), ...crossings(zone, place, lines)];
}

const offTram = ({ trams }: Place, p: V2) => !trams.some((l) => l.chainage(p).d < TRAM_GAP);

function corners(place: Place, lines: Line[]): Passage[] {
  /** `way`: direction in which one leaves the sidewalk at this end. */
  const ends = lines.flatMap((line) => {
    const [first, last] = [line.en(0).heading, line.en(line.L - 0.01).heading];
    return [
      { line, s: 0, p: line.p[0], way: first + Math.PI },
      { line, s: line.L, p: line.p[line.p.length - 1], way: last },
    ];
  });
  const result: Passage[] = [];
  ends.forEach((a, i) => {
    for (const b of ends.slice(i + 1)) {
      const d = d2(a.p, b.p);
      if (d > SIDE_STREET || d < 0.05 || !place.walls.isFree(a.p, b.p)) continue;
      const line = new Line([a.p, b.p]);
      if (!line.p.every((p) => offTram(place, p))) continue;
      const road = !line.p.every((p) => place.road(...p) < 0.4);
      if (!road && d <= CORNER) result.push({ line, exits: [a, b], road });
      if (!road || d < 2) continue;
      // Across a side street, one only goes straight ahead.
      const across = Math.atan2(b.p[1] - a.p[1], b.p[0] - a.p[0]);
      if (Math.cos(a.way - across) > 0.75 && Math.cos(b.way - across - Math.PI) > 0.75) result.push({ line, exits: [a, b], road });
    }
  });
  return result;
}

/** Pedestrian crossings of OpenStreetMap, from one sidewalk to the other by the shortest way. */
function crossings(zone: Pick<Zone, "osm">, place: Place, lines: Line[]): Passage[] {
  const { road, walls } = place;
  const result: Passage[] = [];
  /** First point of a sidewalk in a direction. From a traffic island, the one beyond the street. */
  const curb = (p: V2, angle: number): V2 | null => {
    let started = road(...p) > 0.5;
    const reach = started ? HALF_STREET : HALF_STREET + 3;
    for (let d = 0.5; d < reach; d += 0.5) {
      const q: V2 = [p[0] + Math.cos(angle) * d, p[1] + Math.sin(angle) * d];
      if (started && road(...q) < 0.2) return q;
      started ||= road(...q) > 0.5;
    }
    return null;
  };
  const onFoot = (a: V2, b: V2) => {
    const n = Math.ceil(d2(a, b) / 0.5);
    for (let k = 1; k < n; k++) {
      const q: V2 = [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n];
      if (road(...q) > 0.4 || !offTram(place, q)) return false;
    }
    return walls.isFree(a, b);
  };
  const exit = (p: V2): Exit | null => {
    let best: Exit | null = null;
    let gap = TO_SIDEWALK;
    for (const line of lines) {
      const { s, d } = line.chainage(p);
      if (d >= gap || !onFoot(p, line.p[s])) continue;
      best = { line, s };
      gap = d;
    }
    return best;
  };
  /** Between two halves, people may walk over the tracks: they look both ways, for a tram as for a car. */
  const link = (points: V2[], from: Exit, to: Exit) => {
    if (from.line === to.line && Math.abs(from.s - to.s) < 4) return;
    const line = new Line([from.line.p[from.s], ...points, to.line.p[to.s]]);
    if (points.length > 2 || line.p.every((q) => offTram(place, q))) result.push({ line, exits: [from, to], road: true });
  };
  /** Halves of a crossing in two goes: the sidewalk they leave, that side of the street, then the island in the middle. */
  const halves: { from: Exit; points: [V2, V2] }[] = [];
  for (const o of zone.osm) {
    if (o.pts.length !== 1 || o.tags.highway !== "crossing" || o.tags["crossing:markings"] === "no") continue;
    const [p] = o.pts;
    let shortest: [V2, V2] | null = null;
    for (let k = 0; k < 12; k++) {
      const [a, b] = [curb(p, (k * Math.PI) / 12), curb(p, (k * Math.PI) / 12 + Math.PI)];
      if (a && b && (!shortest || d2(a, b) < d2(...shortest))) shortest = [a, b];
    }
    if (!shortest || !walls.isFree(...shortest)) continue;
    const [a, b] = shortest;
    const [from, to] = [exit(a), exit(b)];
    if (from && to) link([a, b], from, to);
    else if (from) halves.push({ from, points: [a, b] });
    else if (to) halves.push({ from: to, points: [b, a] });
  }
  halves.forEach((one, i) => {
    const [other] = halves
      .slice(i + 1)
      .filter((h) => h.from.line !== one.from.line && d2(h.points[1], one.points[1]) < REFUGE && walls.isFree(one.points[1], h.points[1]))
      .sort((a, b) => d2(a.points[1], one.points[1]) - d2(b.points[1], one.points[1]));
    if (other) link([...one.points, other.points[1], other.points[0]], one.from, other.from);
  });
  return result;
}
