import type * as THREE from "three";
import { box } from "../../helpers3d.ts";
import type { CarDesign } from "./design.ts";
import { sections } from "./silhouette.ts";

const BLACK = 0x0c0d0e;

/** Delivery van: windows for the driver only, straight sides, doors at the back. */
export const VAN: CarDesign = {
  id: "van",
  dimensions: { length: 5.5, height: 2.35, front: 1.86, rear: -1.62, radius: 0.35, arch: 0.4, track: 0.84 },
  color: 0xecedea,
  caliper: 0x3a3d40,
  rim: 0x9a9ea2,
  ...sections(
    {
      bottom: [
        [-2.76, 0.44],
        [-2.5, 0.35],
        [-1, 0.3],
        [1.8, 0.29],
        [2.4, 0.31],
        [2.72, 0.39],
      ],
      halfWidth: [
        [-2.76, 0.95],
        [-2.62, 0.985],
        [0, 0.99],
        [1.6, 0.985],
        [2.25, 0.95],
        [2.56, 0.84],
        [2.72, 0.68],
      ],
      flank: [
        [-2.76, 1.14],
        [1.2, 1.14],
        [1.86, 1.1],
        [2.35, 1.0],
        [2.72, 0.78],
      ],
      upper: [
        [-2.76, 1.2],
        [1.2, 1.2],
        [1.75, 1.18],
        [2.2, 1.1],
        [2.52, 0.98],
        [2.72, 0.82],
      ],
      roof: [
        [-2.75, 2.2],
        [-2.6, 2.32],
        [-1, 2.35],
        [0.62, 2.34],
        [1.02, 2.26],
        [1.36, 2.0],
        [1.76, 1.6],
        [2.2, 1.09],
      ],
      canopy: [
        [-2.75, 0.91],
        [-2.55, 0.94],
        [0, 0.945],
        [0.9, 0.935],
        [1.4, 0.885],
        [1.8, 0.8],
        [2.2, 0.68],
      ],
    },
    1,
  ),
  bodyEnds: [-2.76, 2.72],
  cabinEnds: [-2.75, 2.2],
  dark: /* glsl */ `
    float front = step(2.05, q.x), rear = step(q.x, -2.6), side = step(.7, az), hood = q.y + az * .06;
    black = 1. - smoothstep(.42, .43, q.y);
    black = max(black, front * within(q.y, .42, .60) * step(az, .66));
    black = max(black, front * within(hood, .74, .92) * within(az, .28, .92));
    black = max(black, side * within(q.y, .60, .655) * (1. - front) * .9);
    black = max(black, rear * within(q.y, .72, 1.14) * step(.86, az));
    seam = side * step(.44, q.y) * max(stroke(q.x - 1.72 + (q.y - .7) * .05, .004), max(stroke(q.x - .72, .004), stroke(q.x + .62, .004)));
    seam = max(seam, rear * stroke(az, .005) * step(.45, q.y));
    seam = max(seam, side * within(q.y, .90, .93) * max(within(q.x, .80, .98), within(q.x, -.54, -.36)));
  `,
  windows: /* glsl */ `
    float sides = within(s, .12, .57) * within(q.x, .80, 1.86 - (q.y - 1.2) * .78);
    pane = max(sides, step(.655, s) * within(q.x, 1.06, 2.3));
    seam = max(step(s, .6) * max(stroke(q.x - .72, .004), stroke(q.x + .62, .004)), step(q.x, -2.62) * stroke(az, .005));
    seam = max(seam, within(s, .10, .125) * within(q.x, -2.4, .62) * .8);
  `,
  lights: /* glsl */ `
    float line = q.y + az * .06;
    white = front * within(az, .54, .84) * within(line, .80, .865);
    red = rear * step(.885, az) * max(within(q.y, .98, 1.10), within(q.y, .76, .82) * .6);
  `,
  interior: { room: [0.35, 2.02, 0.86, 2.2], seat: [0.92, 1.0, 0.46, 1.32], leather: 0x2c2e32, glass: 0.62 },
  door: [1.68, 0.72, 0.46],
  parts: () => {
    const l: [THREE.BufferGeometry, number][] = [[box(0.12, 0.09, 1.7, -2.78, 0.47), 0x141517]];
    for (const c of [-1, 1]) {
      l.push([box(0.1, 0.27, 0.16, 1.72, 1.36, c * 1.06), BLACK]);
      l.push([box(0.05, 0.05, 0.12, 1.7, 1.28, c * 0.95), BLACK]);
    }
    return l;
  },
  plates: [
    [-2.85, 0.6],
    [2.73, 0.5],
  ],
  lamps: { front: [2.55, 0.79, 0.68], rear: [-2.74, 1.02, 0.92] },
};
