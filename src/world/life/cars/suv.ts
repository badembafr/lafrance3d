import * as THREE from "three";
import { box } from "../../helpers3d.ts";
import type { CarDesign } from "./design.ts";
import { sections } from "./silhouette.ts";

const BLACK = 0x0b0c0d;
const SATIN = 0x9ba0a4;

/** Family car on high wheels: a straight shoulder, thick gray plastic around the wheels, bars on the roof. */
export const SUV: CarDesign = {
  id: "suv",
  dimensions: { length: 4.42, height: 1.66, front: 1.34, rear: -1.33, radius: 0.36, arch: 0.418, track: 0.8 },
  color: 0x5a5f65,
  caliper: 0x3a3d40,
  rim: 0xa4a9ad,
  ...sections(
    {
      bottom: [
        [-2.2, 0.5],
        [-1.95, 0.36],
        [-1.1, 0.27],
        [1.4, 0.26],
        [1.92, 0.33],
        [2.18, 0.48],
      ],
      halfWidth: [
        [-2.2, 0.8],
        [-2.08, 0.89],
        [-1.33, 0.935],
        [-0.5, 0.905],
        [0.4, 0.9],
        [1.34, 0.93],
        [1.86, 0.88],
        [2.08, 0.78],
        [2.18, 0.64],
      ],
      flank: [
        [-2.2, 1.06],
        [-1.7, 1.09],
        [-0.6, 1.06],
        [0.5, 1.04],
        [1.34, 1.02],
        [1.88, 0.95],
        [2.18, 0.8],
      ],
      upper: [
        [-2.2, 1.12],
        [-1.6, 1.13],
        [-0.5, 1.11],
        [0.6, 1.1],
        [1.05, 1.08],
        [1.6, 1.02],
        [1.98, 0.93],
        [2.18, 0.82],
      ],
      roof: [
        [-2.15, 1.1],
        [-2.04, 1.32],
        [-1.82, 1.54],
        [-1.2, 1.635],
        [-0.4, 1.66],
        [0.06, 1.64],
        [0.42, 1.54],
        [0.82, 1.31],
        [1.16, 1.06],
      ],
      canopy: [
        [-2.15, 0.66],
        [-1.85, 0.74],
        [-1.0, 0.775],
        [-0.2, 0.78],
        [0.55, 0.755],
        [0.9, 0.7],
        [1.16, 0.61],
      ],
    },
    0.35,
  ),
  bodyEnds: [-2.2, 2.18],
  cabinEnds: [-2.15, 1.16],
  dark: /* glsl */ `
    float front = step(1.6, q.x), rear = step(q.x, -1.92), side = step(.66, az), hood = q.y + az * .04;
    // Gray plastic below, and around each wheel.
    black = 1. - smoothstep(.42, .43, q.y);
    black = max(black, side * (1. - smoothstep(.485, .495, min(distance(q.xy, vec2(1.34, .36)), distance(q.xy, vec2(-1.33, .36))))));
    black = max(black, front * within(q.y, .42, .62) * step(az, .70));
    black = max(black, front * within(hood, .74, .90) * step(az, .52) * (.55 + .45 * step(.5, fract(q.y * 26.))));
    black = max(black, rear * (1. - smoothstep(.60, .61, q.y)));
    seam = side * within(q.y, .42, 1.09) * max(stroke(q.x - .84 + (q.y - .7) * .08, .0035), max(stroke(q.x + .2, .0035), stroke(q.x + 1.16 - (q.y - .7) * .5, .0035)));
    seam = max(seam, side * stroke(q.y - .98 - q.x * .012, .004) * within(q.x, -2.0, 1.75) * .5);
    seam = max(seam, step(.8, q.y) * stroke(az - .66, .0035) * within(q.x, 1.1, 2.0));
    seam = max(seam, side * within(q.y, .90, .925) * max(within(q.x, -.16, .04), within(q.x, -1.12, -.94)));
  `,
  windows: /* glsl */ `
    float sides = within(s, .13, .575) * within(q.x, -1.86 + (q.y - 1.1) * .5, 1.0 - (q.y - 1.1) * 1.32);
    float pillars = max(within(q.x + .19, -.036, .036), within(q.x + 1.14 - (q.y - 1.1) * .25, -.034, .034));
    pane = sides * (1. - pillars);
    black = sides * pillars;
    pane = max(pane, step(.655, s) * max(within(q.x, .32, 1.4), within(q.x, -2.11, -1.86)));
  `,
  lights: /* glsl */ `
    float line = q.y + az * .04;
    white = front * (within(az, .55, .84) * within(line, .905, .925) + within(az, .62, .80) * within(q.y, .64, .73) * .8);
    red = rear * (within(az, .40, .86) * within(q.y, .985, 1.01) + within(az, .74, .87) * within(q.y, .84, 1.01) * .8);
  `,
  interior: { room: [-1.85, 1.0, 0.75, 1.62], seat: [-0.04, 0.66, 0.37, 1.1], leather: 0x222427, glass: 0.62 },
  door: [0.82, -0.2, 0.43],
  parts: () => {
    const l: [THREE.BufferGeometry, number][] = [
      [box(0.2, 0.02, 1.2, -2.0, 1.565), BLACK],
      [box(0.05, 0.07, 1.0, 2.13, 0.45), SATIN],
      [box(0.05, 0.07, 1.0, -2.17, 0.5), SATIN],
    ];
    for (const c of [-1, 1]) {
      l.push([box(1.6, 0.025, 0.035, -0.72, 1.628, c * 0.61), SATIN]);
      for (const x of [-1.42, -0.72, -0.02]) l.push([box(0.07, 0.09, 0.03, x, 1.585, c * 0.61), SATIN]);
      l.push([new THREE.SphereGeometry(1, 14, 10).scale(0.08, 0.085, 0.115).translate(0.72, 1.18, c * 0.99), BLACK]);
      l.push([box(0.05, 0.02, 0.16, 0.74, 1.12, c * 0.88), BLACK]);
    }
    return l;
  },
  plates: [
    [-2.215, 0.78],
    [2.19, 0.55],
  ],
  lamps: { front: [2.0, 0.88, 0.68], rear: [-2.16, 0.95, 0.76] },
};
