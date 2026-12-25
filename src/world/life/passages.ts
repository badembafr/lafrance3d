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
/** Widest carriageway crossed in one go, on each side of the mapped point. */
const HALF_STREET = 9;
/** From the curb to the path that people follow on the sidewalk. */
const TO_SIDEWALK = 3.4;
/** People keep this far from the axis of a tram track. */
export const TRAM_GAP = 2;

/** Every way to go from one sidewalk to another without walking where nobody should. */
export function passages(zone: Pick<Zone, "osm">, place: Place, lines: Line[]): Passage[] {
  return [...corners(place, lines), ...crossings(zone, place, lines)];
}

const offTram = ({ trams }: Place, p: V2) => !trams.some((l) => l.chainage(p).d < TRAM_GAP);

function corners(place: Place, lines: Line[]): Passage[] {
  const ends = lines.flatMap((line) => [
    { line, s: 0, p: line.p[0] },
    { line, s: line.L, p: line.p[line.p.length - 1] },
  ]);
  const result: Passage[] = [];
  ends.forEach((a, i) => {
    for (const b of ends.slice(i + 1)) {
      const d = d2(a.p, b.p);
      if (d > CORNER || d < 0.05 || !place.walls.isFree(a.p, b.p)) continue;
      const line = new Line([a.p, b.p]);
      if (!line.p.every((p) => place.road(...p) < 0.4 && offTram(place, p))) continue;
      result.push({ line, exits: [a, b], road: false });
    }
  });
  return result;
}

/** Pedestrian crossings of OpenStreetMap, from one sidewalk to the other by the shortest way. */
function crossings(zone: Pick<Zone, "osm">, place: Place, lines: Line[]): Passage[] {
  const { road, walls } = place;
  const result: Passage[] = [];
  /** First point of a sidewalk in a direction. */
  const curb = (p: V2, angle: number): V2 | null => {
    for (let d = 0.5; d < HALF_STREET; d += 0.5) {
      const q: V2 = [p[0] + Math.cos(angle) * d, p[1] + Math.sin(angle) * d];
      if (road(...q) < 0.2) return q;
    }
    return null;
  };
  const exit = (p: V2): Exit | null => {
    let best: Exit | null = null;
    let gap = TO_SIDEWALK;
    for (const line of lines) {
      const { s, d } = line.chainage(p);
      if (d >= gap || !walls.isFree(p, line.p[s])) continue;
      best = { line, s };
      gap = d;
    }
    return best;
  };
  for (const o of zone.osm) {
    if (o.pts.length !== 1 || o.tags.highway !== "crossing" || o.tags["crossing:markings"] === "no") continue;
    const [p] = o.pts;
    if (road(...p) < 0.5) continue;
    let shortest: [V2, V2] | null = null;
    for (let k = 0; k < 12; k++) {
      const [a, b] = [curb(p, (k * Math.PI) / 12), curb(p, (k * Math.PI) / 12 + Math.PI)];
      if (a && b && (!shortest || d2(a, b) < d2(...shortest))) shortest = [a, b];
    }
    if (!shortest || !walls.isFree(...shortest)) continue;
    const [a, b] = shortest;
    const [from, to] = [exit(a), exit(b)];
    if (!from || !to || (from.line === to.line && Math.abs(from.s - to.s) < 4)) continue;
    const line = new Line([from.line.p[from.s], a, b, to.line.p[to.s]]);
    if (line.p.every((q) => offTram(place, q))) result.push({ line, exits: [from, to], road: true });
  }
  return result;
}
