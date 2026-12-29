import * as THREE from "three";
import { box } from "../../helpers3d.ts";
import type { CarDesign } from "./design.ts";
import { sections } from "./silhouette.ts";

/** Sober sports estate: four doors, long roof, barely flared fenders. */
export const ESTATE: CarDesign = {
  id: "estate",
  dimensions: { length: 4.78, height: 1.43, front: 1.42, rear: -1.42, radius: 0.352, arch: 0.4, track: 0.8 },
  color: 0x3a4148,
  caliper: 0x8a1f1f,
  rim: 0x17191b,
  ...sections({
    bottom: [
      [-2.38, 0.36],
      [-2.05, 0.24],
      [-1.2, 0.19],
      [1.7, 0.18],
      [2.4, 0.25],
    ],
    halfWidth: [
      [-2.38, 0.82],
      [-2.28, 0.9],
      [-1.95, 0.935],
      [-1.42, 0.965],
      [-0.7, 0.915],
      [0.5, 0.91],
      [1.42, 0.95],
      [1.95, 0.915],
      [2.26, 0.8],
      [2.4, 0.62],
    ],
    flank: [
      [-2.38, 0.9],
      [-1.9, 0.94],
      [-1.42, 0.945],
      [-0.6, 0.9],
      [0.5, 0.875],
      [1.42, 0.86],
      [2, 0.79],
      [2.4, 0.63],
    ],
    upper: [
      [-2.38, 0.97],
      [-1.6, 0.98],
      [-0.6, 0.965],
      [0.7, 0.95],
      [1.1, 0.94],
      [1.6, 0.89],
      [2.1, 0.8],
      [2.4, 0.64],
    ],
    roof: [
      [-2.33, 0.92],
      [-2.22, 1.13],
      [-2.02, 1.31],
      [-1.5, 1.395],
      [-0.7, 1.43],
      [-0.1, 1.42],
      [0.25, 1.37],
      [0.7, 1.19],
      [1.22, 0.9],
    ],
    canopy: [
      [-2.33, 0.66],
      [-2.05, 0.75],
      [-1.3, 0.8],
      [-0.3, 0.805],
      [0.5, 0.79],
      [0.95, 0.73],
      [1.22, 0.62],
    ],
  }),
  bodyEnds: [-2.38, 2.4],
  cabinEnds: [-2.33, 1.22],
  dark: /* glsl */ `
    float frontV = step(1.8, q.x), rearV = step(q.x, -2.1), side = step(.7, az);
    black = 1. - smoothstep(.255, .262, q.y);
    // Front: a wide low mouth, two vertical air intakes at the corners, and smoked lamps.
    black = max(black, frontV * within(q.y, .31, .505) * within(az, -1., .56 - (q.y - .3) * .35));
    black = max(black, frontV * within(az, .655, .775) * within(q.y, .31, .52));
    black = max(black, frontV * within(q.y, .615, .70) * within(az, .46, .95));
    black = max(black, rearV * (1. - smoothstep(.435, .445, q.y)));
    black = max(black, rearV * within(q.y, .74, .85) * within(az, .40, .95));
    seam = side * within(q.y, .30, .95) * max(stroke(q.x - .82 + (q.y - .6) * .10, .0033), max(stroke(q.x + .22, .0033), stroke(q.x + 1.12 - (q.y - .6) * .55, .0033)));
    seam = max(seam, side * stroke(q.y - .30, .0033) * within(q.x, -1.28, .85));
    seam = max(seam, step(.7, q.y) * stroke(az - .66 + (q.x - 1.) * .05, .0033) * within(q.x, 1.05, 2.18));
    seam = max(seam, step(.7, q.y) * stroke(q.x - 2.18, .0033) * step(az, .60));
    // Flush handles.
    seam = max(seam, side * within(q.y, .752, .775) * max(within(q.x, -.16, .04), within(q.x, -1.08, -.88)) * .85);
  `,
  windows: /* glsl */ `
    float sides = within(s, .13, .575) * within(q.x, -1.86 + (q.y - 1.) * .75, 1.03 - (q.y - .95) * 1.55);
    float pillars = max(within(q.x + .20, -.035, .035), within(q.x + 1.10 - (q.y - 1.) * .35, -.035, .035));
    pane = sides * (1. - pillars);
    black = max(sides * pillars, sides * 0.);
    pane = max(pane, step(.66, s) * within(q.x, .37, 1.4));
    pane = max(pane, step(.66, s) * within(q.x, -2.27, -2.055));
  `,
  lights: /* glsl */ `
    white = step(1.8, q.x) * (within(az, .50, .66) + within(az, .70, .86)) * within(q.y, .651, .666);
    red = step(q.x, -2.1) * within(az, .43, .92) * (within(q.y, .815, .832) + .5 * within(q.y, .765, .773));
  `,
  interior: { room: [-2.05, 0.95, 0.72, 1.4], seat: [-0.1, 0.5, 0.37, 0.95], leather: 0x1c1d20, glass: 0.62 },
  door: [0.8, -0.22, 0.3],
  parts: () => {
    const black = 0x0a0b0c;
    const l: [THREE.BufferGeometry, number][] = [
      [box(0.2, 0.016, 1.24, 2.17, 0.238), black],
      [box(0.2, 0.02, 1.02, -2.09, 1.288), black],
      ...[-0.45, -0.15, 0.15, 0.45].map((z): [THREE.BufferGeometry, number] => [box(0.24, 0.1, 0.014, -2.28, 0.33, z), black]),
    ];
    for (const c of [-1, 1]) {
      l.push([new THREE.SphereGeometry(1, 18, 12).scale(0.085, 0.066, 0.11).translate(0.72, 1.045, c * 0.98), black]);
      l.push([box(0.06, 0.02, 0.2, 0.74, 0.985, c * 0.86), black]);
      l.push([box(1.75, 0.022, 0.026, -0.85, 1.378, c * 0.62), black]);
      l.push([box(0.14, 0.075, 0.2, -2.33, 0.37, c * 0.6), 0x3b3e42]);
      l.push([box(0.02, 0.052, 0.168, -2.395, 0.37, c * 0.6), 0x020202]);
    }
    return l;
  },
  plates: [
    [-2.395, 0.6],
    [2.4, 0.42],
  ],
  lamps: { front: [2.24, 0.66, 0.66], rear: [-2.34, 0.82, 0.66] },
};
