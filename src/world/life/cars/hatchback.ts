import * as THREE from "three";
import { box } from "../../helpers3d.ts";
import type { CarDesign } from "./design.ts";
import { sections } from "./silhouette.ts";

const BLACK = 0x0a0b0c;

/** Small city car: short nose, high roof, upright tailgate. */
export const HATCHBACK: CarDesign = {
  id: "hatchback",
  dimensions: { length: 4.06, height: 1.49, front: 1.27, rear: -1.27, radius: 0.318, arch: 0.362, track: 0.75 },
  color: 0xdfe1e0,
  caliper: 0x3a3d40,
  rim: 0x8d9195,
  ...sections(
    {
      bottom: [
        [-2.05, 0.38],
        [-1.8, 0.27],
        [-1.1, 0.21],
        [1.4, 0.2],
        [1.8, 0.24],
        [2.01, 0.34],
      ],
      halfWidth: [
        [-2.05, 0.74],
        [-1.92, 0.835],
        [-1.27, 0.88],
        [-0.5, 0.85],
        [0.4, 0.845],
        [1.27, 0.872],
        [1.68, 0.82],
        [1.9, 0.7],
        [2.01, 0.54],
      ],
      flank: [
        [-2.05, 0.95],
        [-1.6, 0.965],
        [-0.6, 0.93],
        [0.4, 0.905],
        [1.27, 0.885],
        [1.72, 0.79],
        [2.01, 0.62],
      ],
      upper: [
        [-2.05, 1.0],
        [-1.5, 1.01],
        [-0.5, 0.985],
        [0.6, 0.98],
        [0.95, 0.965],
        [1.4, 0.905],
        [1.78, 0.79],
        [2.01, 0.645],
      ],
      roof: [
        [-2.02, 0.97],
        [-1.94, 1.18],
        [-1.76, 1.39],
        [-1.2, 1.472],
        [-0.4, 1.49],
        [0.02, 1.47],
        [0.36, 1.375],
        [0.76, 1.16],
        [1.1, 0.93],
      ],
      canopy: [
        [-2.02, 0.62],
        [-1.75, 0.7],
        [-1, 0.735],
        [-0.2, 0.742],
        [0.5, 0.72],
        [0.85, 0.665],
        [1.1, 0.58],
      ],
    },
    0.25,
  ),
  bodyEnds: [-2.05, 2.01],
  cabinEnds: [-2.02, 1.1],
  dark: /* glsl */ `
    float front = step(1.45, q.x), rear = step(q.x, -1.78), side = step(.62, az), hood = q.y + az * .05;
    black = 1. - smoothstep(.30, .307, q.y);
    black = max(black, front * within(q.y, .30, .47) * step(az, .56));
    black = max(black, front * within(hood, .655, .745) * within(az, .34, .80));
    black = max(black, rear * (1. - smoothstep(.44, .45, q.y)));
    black = max(black, rear * within(q.y, .74, .92) * within(az, .52, .84));
    seam = side * within(q.y, .32, .97) * max(stroke(q.x - .70 + (q.y - .6) * .10, .0035), max(stroke(q.x + .33, .0035), stroke(q.x + 1.02 - (q.y - .6) * .6, .0035)));
    seam = max(seam, side * stroke(q.y - .32, .0035) * within(q.x, -1.15, .73));
    seam = max(seam, step(.7, q.y) * stroke(az - .62, .0035) * within(q.x, .95, 1.84));
    seam = max(seam, side * within(q.y, .80, .825) * max(within(q.x, -.28, -.10), within(q.x, -1.0, -.84)));
  `,
  windows: /* glsl */ `
    float sides = within(s, .14, .57) * within(q.x, -1.58 + (q.y - 1.) * .35, .92 - (q.y - .97) * 1.42);
    float pillars = max(within(q.x + .33, -.035, .035), within(q.x + 1.04 - (q.y - 1.) * .3, -.03, .03));
    pane = sides * (1. - pillars);
    black = sides * pillars;
    pane = max(pane, step(.655, s) * max(within(q.x, .20, 1.3), within(q.x, -1.985, -1.80)));
  `,
  lights: /* glsl */ `
    float line = q.y + az * .05;
    white = front * within(az, .42, .74) * within(line, .682, .712);
    red = rear * within(az, .56, .82) * max(within(q.y, .865, .895), within(q.y, .77, .80) * .7);
  `,
  interior: { room: [-1.62, 0.92, 0.7, 1.45], seat: [-0.08, 0.5, 0.35, 0.97], leather: 0x35373b, glass: 0.62 },
  door: [0.68, -0.33, 0.32],
  parts: () => {
    const l: [THREE.BufferGeometry, number][] = [[box(0.16, 0.018, 1.1, -1.95, 1.42), BLACK]];
    for (const c of [-1, 1]) {
      l.push([new THREE.SphereGeometry(1, 14, 10).scale(0.08, 0.072, 0.105).translate(0.6, 1.045, c * 0.92), BLACK]);
      l.push([box(0.05, 0.02, 0.18, 0.63, 0.985, c * 0.81), BLACK]);
    }
    return l;
  },
  plates: [
    [-2.065, 0.62],
    [2.02, 0.4],
  ],
  lamps: { front: [1.86, 0.66, 0.6], rear: [-1.99, 0.86, 0.68] },
};
