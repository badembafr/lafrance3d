import type { Zone } from "../../data/zone.ts";
import type { Obstacles } from "../../game/obstacles.ts";
import { inFrame, type V2 } from "../../shared/coordinates.ts";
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

/** One row per meter: positions across the sidewalk, cost to get there, and where one comes from. */
interface Row {
  pts: V2[];
  cost: number[];
  origin: number[];
}

/** Sidewalk paths: at each meter, the distance from the curb that passes between trees, posts and facades. */
export function sidewalks(zone: Zone, place: Place): Line[] {
  const paths: Line[] = [];
  for (const street of streets(zone)) {
    if (street.pts.length < 2 || (street.road && !street.name)) continue;
    const axis = new Line(street.pts);
    if (axis.L < 12) continue;
    for (const band of bandsOf(street)) {
      let rows: Row[] = [];
      for (let i = 0; i <= axis.L; i++) {
        const row = advance(axis.en(i), band, rows[rows.length - 1], zone, place);
        if (row) rows.push(row);
        else {
          paths.push(...goUp(rows));
          rows = [];
        }
      }
      paths.push(...goUp(rows));
    }
  }
  return paths;
}

/** Next row, or `null` if nothing passes. */
function advance(a: { x: number; z: number; heading: number }, b: Band, previous: Row | undefined, zone: Zone, place: Place): Row | null {
  const r: Row = { pts: [], cost: [], origin: [] };
  for (let j = 0; j < b.widths; j++) {
    const w = b.start + j * STRIDE;
    const p: V2 = [a.x - Math.sin(a.heading) * w * b.side, a.z + Math.cos(a.heading) * w * b.side];
    let cost = Infinity;
    let origin = 0;
    if (walkable(p, [a.x, a.z], zone, place)) {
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

const walkable = (p: V2, axis: V2, zone: Zone, { road, walls, trams }: Place) =>
  inFrame(p, zone.frame, 6) &&
  road(...p) < 0.4 &&
  !walls.pushOut({ x: p[0], z: p[1] }, 0.42).hit &&
  !trams.some((l) => l.chainage(p).d < 2.3) &&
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
