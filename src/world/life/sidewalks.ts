import type { Zone } from "../../data/zone.ts";
import type { Obstacles } from "../../game/obstacles.ts";
import { type Frame, inFrame, type V2 } from "../../shared/coordinates.ts";
import { projected } from "../../shared/geometry.ts";
import { atOnce, type Work } from "../../shared/pacing.ts";
import { Line, type Street, streets } from "../street/network.ts";

export interface Place {
  walls: Obstacles;
  /** 0 on the sidewalk, 1 on the carriageway. */
  road: (x: number, z: number) => number;
  ground: (x: number, z: number) => number;
  trams: Line[];
  mobile: boolean;
}

/** Gap between two possible positions, across the sidewalk. */
const STRIDE = 0.3;
/** Closer than this to the axis of a track, in meters, there is a lawn or a curb, not a sidewalk: people cross it, nobody strolls there. */
const TRAM_SIDE = 4.6;
/** A shorter path leads nowhere. */
const MIN_LENGTH = 14;

/** Strip where one can walk, on one side of a street. */
interface Band {
  /** 1 to the right of the axis, -1 to the left. */
  side: number;
  start: number;
  widths: number;
  preferred: number;
}
const bandsOf = (street: Street): Band[] =>
  street.road
    ? [1, -1].map((side) => ({ side, start: street.l / 2 + 0.75, widths: 20, preferred: street.l / 2 + 1.9 }))
    : [{ side: 1, start: -1.2, widths: 9, preferred: 0.6 }];

/** Beyond the sidewalk, another carriageway closer than this means a traffic island: nobody strolls there. */
const ISLAND = 8;
/** At a street corner, the other street is that close too, but only for a few meters. */
const AT_CORNER = 12;

/** One row per meter: positions across the sidewalk, cost to get there, and where one comes from. */
interface Row {
  pts: V2[];
  cost: number[];
  origin: number[];
}

/** Sidewalk paths: at each meter, the distance from the curb that passes between trees, posts and facades. */
export const sidewalks = (zone: Zone, place: Place): Line[] => atOnce(findSidewalks(zone, place));

/** The same, little by little. `frame`: the ground where people may walk, larger than the district when others touch it. */
export function* findSidewalks(zone: Zone, place: Place, frame: Frame = zone.frame): Work<Line[]> {
  const paths: Line[] = [];
  const mapped = zone.osm.filter(
    (o) => o.pts.length > 1 && /^(footway|pedestrian|path)$/.test(o.tags.highway ?? "") && o.tags.footway !== "crossing",
  );
  const promenade = (p: V2) => mapped.some((o) => o.pts.some((q, i) => i > 0 && projected(p, o.pts[i - 1], q).d < 3));
  const keep = (rows: Row[], band: Band) => goUp(rows).flatMap((path) => offIslands(path, band, place, promenade));
  for (const street of streets(zone)) {
    if (street.pts.length < 2 || (street.road && !street.name)) continue;
    const axis = new Line(street.pts);
    if (axis.L < 12) continue;
    for (const band of bandsOf(street)) {
      let rows: Row[] = [];
      for (let i = 0; i <= axis.L; i++) {
        if (i % 8 === 0) yield;
        const row = advance(axis.en(i), band, rows[rows.length - 1], frame, place);
        if (row) rows.push(row);
        else {
          paths.push(...keep(rows, band));
          rows = [];
        }
      }
      paths.push(...keep(rows, band));
    }
  }
  return paths;
}

/** Cuts out the stretches that run on a traffic island, unless the map says that people walk there, as on a boulevard with a promenade. */
function offIslands(path: Line, { side }: Band, { road, walls }: Place, promenade: (p: V2) => boolean): Line[] {
  const island = path.p.map((p, i) => {
    const { heading } = path.en(Math.min(i, path.L - 0.01));
    const outward: V2 = [-Math.sin(heading) * side, Math.cos(heading) * side];
    for (let d = 0.5; d < ISLAND; d += 0.5) {
      const q: V2 = [p[0] + outward[0] * d, p[1] + outward[1] * d];
      if (road(...q) > 0.5) return walls.isFree(p, q) && !promenade(p);
    }
    return false;
  });
  const parts: V2[][] = [[]];
  for (let i = 0; i < island.length; ) {
    let end = i;
    while (end < island.length && island[end] === island[i]) end++;
    if (island[i] && end - i > AT_CORNER) parts.push([]);
    else parts[parts.length - 1].push(...path.p.slice(i, end));
    i = end;
  }
  if (parts.length === 1) return [path];
  return parts.filter((p) => p.length >= MIN_LENGTH).map((p) => new Line(p));
}

/** Next row, or `null` if nothing passes. */
function advance(a: { x: number; z: number; heading: number }, b: Band, previous: Row | undefined, frame: Frame, place: Place): Row | null {
  const r: Row = { pts: [], cost: [], origin: [] };
  for (let j = 0; j < b.widths; j++) {
    const w = b.start + j * STRIDE;
    const p: V2 = [a.x - Math.sin(a.heading) * w * b.side, a.z + Math.cos(a.heading) * w * b.side];
    let cost = Infinity;
    let origin = 0;
    if (walkable(p, [a.x, a.z], frame, place)) {
      const base = (w - b.preferred) ** 2 * 0.07;
      if (!previous) cost = base;
      else {
        for (let e = Math.max(0, j - 2); e <= Math.min(b.widths - 1, j + 2); e++) {
          const c = previous.cost[e] + base + ((e - j) * STRIDE) ** 2 * 3;
          if (c < cost) [cost, origin] = [c, e];
        }
      }
    }
    r.pts.push(p);
    r.cost.push(cost);
    r.origin.push(origin);
  }
  return r.cost.some(Number.isFinite) ? r : null;
}

const walkable = (p: V2, axis: V2, frame: Frame, { road, walls, trams }: Place) =>
  inFrame(p, frame, 6) &&
  road(...p) < 0.4 &&
  !walls.pushOut({ x: p[0], z: p[1] }, 0.42).hit &&
  !trams.some((l) => l.chainage(p).d < TRAM_SIDE) &&
  walls.isFree(axis, p);

/** Cheapest path through the rows, traced back from the end. */
function goUp(rows: Row[]): Line[] {
  if (rows.length < MIN_LENGTH) return [];
  const { cost } = rows[rows.length - 1];
  let j = cost.indexOf(Math.min(...cost));
  const pts: V2[] = [];
  for (let i = rows.length - 1; i >= 0; i--) {
    pts.push(rows[i].pts[j]);
    j = rows[i].origin[j];
  }
  return [new Line(pts.reverse())];
}
