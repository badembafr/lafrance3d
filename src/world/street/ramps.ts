import * as THREE from "three";
import type { V2 } from "../../shared/coordinates.ts";
import { d2, inRing, projected } from "../../shared/geometry.ts";
import { Heap } from "../buildings/buildings.ts";
import { WALL } from "../material-maps.ts";
import { face, oct, ribbon } from "../structures.ts";
import { headroom, inRamp, type Ramp, rampHeight } from "./relief.ts";

type Height = (x: number, z: number) => number;
/** Side walls: half thickness, and height above the sidewalk. */
const HALF = 0.11;
const PARAPET = 0.75;

const corner = ({ q, out }: Ramp, s: number, w: number): V2 => [q[0] + out[0] * s - out[1] * w, q[1] + out[1] * s + out[0] * w];
/** Height of the street where the ramp starts. */
export const streetAt = (r: Ramp, sidewalk: Height) => sidewalk(...corner(r, r.length, 0));

/** What a player bumps into: the two side walls, and those of the slab. The door is on the facade, which stops already. */
export const rampWalls = (r: Ramp): [V2, V2][] => [
  ...[-1, 1].map((k): [V2, V2] => [corner(r, 0, (k * r.width) / 2), corner(r, r.length - 0.6, (k * r.width) / 2)]),
  ...(r.lid ? sides(r, r.lid.poly) : []),
];

/** One-meter cells of the ground that a ramp cuts through. */
export function cutCells(ramps: Ramp[], x0: number, z0: number) {
  const cut = new Set<string>();
  for (const r of ramps)
    for (let s = 0; s <= r.length; s += 0.2)
      for (let w = -r.width / 2; w <= r.width / 2 + 1e-6; w += r.width / 26) {
        const [x, z] = corner(r, s, w);
        cut.add(`${Math.floor(x - x0)},${Math.floor(z - z0)}`);
      }
  return cut;
}

/** Outline of a group of cells, as one loop of grid points. */
function outlineOf(cells: [number, number][]) {
  const next = new Map<string, [number, number]>();
  const set = new Set(cells.map(String));
  for (const [i, j] of cells) {
    if (!set.has(`${i},${j - 1}`)) next.set(`${i},${j}`, [i + 1, j]);
    if (!set.has(`${i + 1},${j}`)) next.set(`${i + 1},${j}`, [i + 1, j + 1]);
    if (!set.has(`${i},${j + 1}`)) next.set(`${i + 1},${j + 1}`, [i, j + 1]);
    if (!set.has(`${i - 1},${j}`)) next.set(`${i},${j + 1}`, [i, j]);
  }
  const start = [...next.keys()][0];
  const loop: [number, number][] = [];
  for (let k = start; loop.length <= next.size; ) {
    const p = next.get(k)!;
    loop.push(p);
    k = String(p);
    if (k === start) break;
  }
  return loop;
}

/** The sidewalk around a ramp, up to its exact edge: fills what is left of the cells that were cut. */
export function rampCollar(r: Ramp, x0: number, z0: number): { points: V2[]; triangles: number[][] } {
  const cells = [...cutCells([r], x0, z0)].map((k) => k.split(",").map(Number) as [number, number]);
  const outer = outlineOf(cells).map(([i, j]) => new THREE.Vector2(x0 + i, z0 + j));
  const inner = [corner(r, 0, -r.width / 2), corner(r, r.length, -r.width / 2), corner(r, r.length, r.width / 2), corner(r, 0, r.width / 2)].map(
    (p) => new THREE.Vector2(...p),
  );
  const triangles = THREE.ShapeUtils.triangulateShape(outer, [inner]);
  return { points: [...outer, ...inner].map((p): V2 => [p.x, p.y]), triangles };
}

/** Colors of a ramp: its floor, the grooves that keep tires from slipping, its walls, their coping. */
const TINT = { floor: 0x8d8982, groove: 0x5b554d, wall: 0x9d9a92, coping: 0xc4bfb2, below: 0x77736c };
/** Grooves across the slope: how far apart, and how wide, in meters. */
const GROOVE = { step: 0.24, wide: 0.045 };
/** Thickness of a slab above a ramp, and of the walls that carry it. */
const SLAB = 0.3;
const CARRIES = 0.2;
const UP = [0, 1, 0];
const DOWN = [0, -1, 0];

/** Floor, side walls with their parapet, the frame of the door, and the slab above it; `car-parks.ts` draws what is behind, `gates.ts` what closes it. */
export function drawRamps(ramps: Ramp[], sidewalk: Height): Heap {
  const heap = new Heap(2, 4);
  for (const r of ramps) {
    const street = streetAt(r, sidewalk);
    const half = r.width / 2;
    const spot = (s: number, w: number, y: number) => {
      const [x, z] = corner(r, s, w);
      return [x, y, z];
    };
    const across = (s0: number, y0: number, s1: number, y1: number, tint: number, normal = UP) =>
      face(
        heap,
        [spot(s0, -half, y0), spot(s0, half, y0), spot(s1, half, y1), spot(s1, -half, y1)],
        normal,
        [
          [0, s0],
          [r.width, s0],
          [r.width, s1],
          [0, s1],
        ],
        oct(tint, WALL.concrete),
      );
    const steps = Math.ceil(r.length / 0.7);
    for (let i = 0; i < steps; i++) {
      const [s0, s1] = [(i / steps) * r.length, ((i + 1) / steps) * r.length];
      across(s0, rampHeight(r, s0, street), s1, rampHeight(r, s1, street), TINT.floor);
    }
    for (let s = 1.5; s < r.length - 0.5; s += GROOVE.step) {
      const y = (at: number) => rampHeight(r, at, street) + 0.005;
      across(s, y(s), s + GROOVE.wide, y(s + GROOVE.wide), TINT.groove);
    }
    const covered = (p: V2) => r.lid !== undefined && inRing(p, r.lid.poly);
    const parapet = r.parapet ?? PARAPET;
    for (const k of [-1, 1]) {
      const at = Array.from({ length: steps + 1 }, (_, i) => (i / steps) * (r.length - 0.05));
      const wall = at.map((s) => {
        const p = corner(r, s, k * (half + HALF));
        const beside = sidewalk(...corner(r, s, k * (half + 0.4)));
        return [...p, rampHeight(r, s, street) - 0.3, covered(p) ? r.lid!.top - SLAB : beside + parapet];
      });
      ribbon(heap, wall, -HALF, HALF, oct(TINT.wall, WALL.concrete));
      const open = wall.filter(([x, z]) => !covered([x, z])).map(([x, z, , top]) => [x, z, top - 0.01, top + 0.06]);
      if (open.length > 1) ribbon(heap, open, -HALF - 0.04, HALF + 0.04, oct(TINT.coping, WALL.concrete));
    }
    // The concrete frame of the door.
    const door = r.floor + headroom(r);
    const above = r.lid ? r.lid.top - SLAB : Math.max(door + 0.3, r.top + (r.parapet === undefined ? 0.35 : 0.06));
    const frame = (w0: number, w1: number, low: number, high: number) =>
      ribbon(
        heap,
        [
          [...corner(r, 0.1, w0), low, high],
          [...corner(r, 0.1, w1), low, high],
        ],
        -0.11,
        0.11,
        oct(TINT.wall, WALL.concrete),
      );
    for (const k of [-1, 1]) frame(k * (half - 0.25), k * half, r.floor, door);
    frame(-half, half, door, above);
    across(-0.01, door, 0.21, door, TINT.below, DOWN);
    if (r.lid) cover(heap, r, r.lid, sidewalk);
  }
  return heap;
}

/** Edge of a slab that the ramp goes under: the closest one to its axis, where it comes out. */
function mouth(r: Ramp, poly: V2[]) {
  let best = { k: 0, d: Number.POSITIVE_INFINITY };
  poly.forEach((a, k) => {
    const b = poly[(k + 1) % poly.length];
    for (let s = 0; s < r.length; s += 0.1) {
      const { d } = projected(corner(r, s, 0), a, b);
      if (d < best.d) best = { k, d };
    }
  });
  return best.k;
}
/** What stops a player around the slab: its walls, but for the way in. */
function sides(r: Ramp, poly: V2[]): [V2, V2][] {
  const way = mouth(r, poly);
  return poly.flatMap((a, k): [V2, V2][] => {
    const b = poly[(k + 1) % poly.length];
    if (k !== way) return [[a, b]];
    // On each side of the ramp, the wall goes on until the way in.
    const [u, length] = [[b[0] - a[0], b[1] - a[1]], d2(a, b)];
    const at = (t: number): V2 => [a[0] + u[0] * t, a[1] + u[1] * t];
    const inside = Array.from({ length: Math.ceil(length / 0.05) + 1 }, (_, i, n = Math.ceil(length / 0.05)) => i / n).filter((t) =>
      inRamp(r, ...at(t)),
    );
    return inside.length
      ? [
          [a, at(inside[0])],
          [at(inside[inside.length - 1]), b],
        ]
      : [[a, b]];
  });
}
function cover(heap: Heap, r: Ramp, { poly, top }: NonNullable<Ramp["lid"]>, sidewalk: Height) {
  const flat = THREE.ShapeUtils.triangulateShape(
    poly.map((p) => new THREE.Vector2(...p)),
    [],
  );
  for (const [y, normal, tint] of [
    [top, UP, TINT.floor],
    [top - SLAB, DOWN, TINT.below],
  ] as const)
    for (const [i, j, k] of flat) {
      const corners = [i, j, k, k].map((n) => poly[n]);
      face(
        heap,
        corners.map(([x, z]) => [x, y, z]),
        normal as unknown as number[],
        corners,
        oct(tint, WALL.concrete),
      );
    }
  for (const [a, b] of sides(r, poly)) {
    if (d2(a, b) < 0.05) continue;
    const foot = Math.min(sidewalk(...a), sidewalk(...b)) - 0.5;
    ribbon(
      heap,
      [
        [...a, foot, top - 0.02],
        [...b, foot, top - 0.02],
      ],
      -CARRIES / 2,
      CARRIES / 2,
      oct(TINT.wall, WALL.concrete),
    );
  }
  const edge = [...poly, poly[0]].map(([x, z]) => [x, z, top - SLAB, top + 0.05]);
  ribbon(heap, edge, -CARRIES / 2 - 0.03, CARRIES / 2 + 0.03, oct(TINT.coping, WALL.concrete));
}

/** Height of the ground, ramps included. */
export const withRamps = (ramps: Ramp[], ground: Height, sidewalk: Height): Height => {
  if (!ramps.length) return ground;
  const streets = ramps.map((r) => streetAt(r, sidewalk));
  return (x, z) => {
    for (const [k, r] of ramps.entries())
      if (Math.abs(x - r.q[0]) < 16 && Math.abs(z - r.q[1]) < 16 && inRamp(r, x, z)) {
        const s = (x - r.q[0]) * r.out[0] + (z - r.q[1]) * r.out[1];
        return rampHeight(r, s, streets[k]);
      }
    return ground(x, z);
  };
};
