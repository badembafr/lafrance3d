import type * as THREE from "three";
import { clamp } from "../../shared/geometry.ts";
import { Heap } from "../buildings/buildings.ts";
import { WALL } from "../material-maps.ts";
import { bar, enclosure, face, hexa, MAT, oct, ribbon } from "../structures.ts";
import { type Deck, deckOf, type Flight, lengthOf, point, sideOf } from "./flights.ts";

const RAIL = 0.95;
/** Thickness of a side, in meters. */
const THICK = 0.16;
const UP = [0, 1, 0];
const BELOW = 0x8f8b84;

export interface Stairs {
  walls: Heap;
  grilles: Heap;
  metal: [THREE.BufferGeometry, number][];
  decks: Deck[];
}
/** Draws staircases and footbridges. `ground`: height of the bare ground beside them. */
export function buildStairs(flights: Flight[], ground: (x: number, z: number) => number): Stairs {
  const walls = new Heap(2, 4);
  const grilles = new Heap(4, 4);
  const metal: Stairs["metal"] = [];
  for (const f of flights) {
    const { quad, foot, head, steps } = f;
    const [a, b, c, d] = quad;
    const paint = oct(hexa(f.tint), MAT[f.mat] ?? WALL.concrete);
    const length = lengthOf(f);
    const width = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const back = [(a[0] + b[0] - c[0] - d[0]) / (2 * length), 0, (a[1] + b[1] - c[1] - d[1]) / (2 * length)];
    /** A quad across the flight, between two shares of the way up. */
    const across = (t0: number, y0: number, t1: number, y1: number, normal: number[], o: number[], v: number) => {
      const at = (t: number, s: number, y: number) => {
        const [x, z] = point(f, t, s);
        return [x, y, z];
      };
      face(
        walls,
        [at(t0, 0, y0), at(t0, 1, y0), at(t1, 1, y1), at(t1, 0, y1)],
        normal,
        [
          [0, 0],
          [width, 0],
          [width, v],
          [0, v],
        ],
        o,
      );
    };
    const rise = steps ? (head - foot) / steps : 0;
    if (!steps) across(0, foot, 1, head, UP, paint, length);
    const edge = oct(f.nosing ? hexa(f.nosing) : lighter(hexa(f.tint)), WALL.concrete);
    for (let k = 0; k < steps; k++) {
      const [t0, t1, y] = [k / steps, (k + 1) / steps, foot + rise * (k + 1)];
      across(t0, y - rise, t0, y, back, paint, rise);
      across(t0, y, t1, y, UP, paint, length / steps);
      across(t0, y + 0.004, t0 + 0.05 / length, y + 0.004, UP, edge, 0.05);
      across(t0 - 0.004 / length, y - 0.04, t0 - 0.004 / length, y + 0.004, back, edge, 0.04);
    }

    // Sides: a beam when people walk below, or else a wall, down to the ground or up to it.
    for (const s of [0, 1] as const) {
      const { out, points } = sideOf(f, s, ground);
      const side = points.map(({ x, z, line, beside }) =>
        f.open ? [x, z, line + rise - 0.34, line + rise + 0.07] : [x, z, Math.min(beside, line) - 0.4, Math.max(beside, line + rise) + 0.05],
      );
      ribbon(walls, side, s ? -THICK : 0, s ? 0 : THICK, paint);
      if (!f.rails?.[s]) continue;
      const tint = hexa(f.rail ?? "#23282b");
      const top = side.map(([x, z, , h]) => [x + (out[0] * THICK) / 2, z + (out[1] * THICK) / 2, h]);
      enclosure(grilles, top, RAIL, f.open ? 1 : 6, tint);
      for (let k = 1; k < top.length; k++) {
        const [p, q] = [top[k - 1], top[k]].map(([x, z, h]) => [x, h + RAIL, z]);
        metal.push([bar(p, q, 0.024, 6), tint]);
      }
    }
    if (f.open) across(0, foot + rise - 0.3, 1, head + rise - 0.3, [0, -1, 0], oct(BELOW, WALL.concrete), length);
    else
      for (const [t, y, way] of [
        [0, foot, 1],
        [1, head, -1],
      ]) {
        const [x, z] = point(f, t, 0.5);
        const low = Math.min(y, ground(x + back[0] * way * 0.9, z + back[2] * way * 0.9)) - 0.4;
        across(t, low, t, y, [back[0] * way, 0, back[2] * way], paint, y - low);
      }
  }
  return { walls, grilles, metal, decks: flights.map((f) => deckOf(f, ground)) };
}
const lighter = (c: number) => [16, 8, 0].reduce((t, k) => t | (clamp(Math.round(((c >> k) & 255) * 1.3), 0, 255) << k), 0);
