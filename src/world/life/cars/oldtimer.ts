import * as THREE from "three";
import { box } from "../../helpers3d.ts";
import type { CarDesign } from "./design.ts";
import { sections } from "./silhouette.ts";

const BUMPER = 0x26282a;
const CHROME = 0xb9bcbe;

/** Little car of the eighties, still going: a box with thin pillars, square lamps, thick bumpers and a rubber strip along its doors. */
export const OLDTIMER: CarDesign = {
  id: "oldtimer",
  dimensions: { length: 3.66, height: 1.39, front: 1.2, rear: -1.19, radius: 0.278, arch: 0.322, track: 0.69 },
  color: 0x9b2b25,
  caliper: 0x3a3d40,
  rim: 0x9ba0a2,
  ...sections(
    {
      bottom: [
        [-1.8, 0.4],
        [-1.6, 0.27],
        [-1.0, 0.2],
        [1.3, 0.2],
        [1.62, 0.25],
        [1.8, 0.36],
      ],
      halfWidth: [
        [-1.8, 0.73],
        [-1.72, 0.765],
        [-1.19, 0.785],
        [-0.4, 0.785],
        [0.5, 0.785],
        [1.2, 0.78],
        [1.62, 0.755],
        [1.74, 0.735],
        [1.8, 0.7],
      ],
      flank: [
        [-1.8, 0.84],
        [-1.2, 0.86],
        [-0.4, 0.855],
        [0.5, 0.845],
        [1.2, 0.83],
        [1.6, 0.805],
        [1.8, 0.77],
      ],
      upper: [
        [-1.8, 0.88],
        [-1.2, 0.905],
        [-0.4, 0.905],
        [0.5, 0.9],
        [0.84, 0.885],
        [1.3, 0.855],
        [1.62, 0.825],
        [1.8, 0.79],
      ],
      roof: [
        [-1.74, 0.86],
        [-1.62, 1.08],
        [-1.4, 1.31],
        [-1.0, 1.375],
        [-0.4, 1.39],
        [-0.02, 1.38],
        [0.22, 1.325],
        [0.54, 1.12],
        [0.88, 0.86],
      ],
      canopy: [
        [-1.74, 0.66],
        [-1.5, 0.69],
        [-1.0, 0.7],
        [-0.2, 0.7],
        [0.4, 0.69],
        [0.7, 0.665],
        [0.88, 0.63],
      ],
    },
    0.5,
  ),
  bodyEnds: [-1.8, 1.8],
  cabinEnds: [-1.74, 0.88],
  dark: /* glsl */ `
    float front = step(1.7, q.x), rear = step(q.x, -1.7), side = step(.6, az);
    black = 1. - smoothstep(.27, .28, q.y);
    // Grille between the lamps, with its bars; and a strip of rubber along the doors.
    black = max(black, front * within(q.y, .60, .755) * step(az, .40) * (.45 + .55 * step(.42, fract(q.y * 34.))));
    black = max(black, side * within(q.y, .50, .565) * within(q.x, -.86, .82));
    black = max(black, rear * within(q.y, .56, .60));
    seam = side * within(q.y, .28, .86) * max(stroke(q.x - .60, .004), max(stroke(q.x + .42, .004), 0.));
    seam = max(seam, side * stroke(q.y - .29, .004) * within(q.x, -.42, .60));
    seam = max(seam, step(.7, q.y) * stroke(az - .60, .004) * within(q.x, .80, 1.74));
    seam = max(seam, side * within(q.y, .735, .765) * within(q.x, -.34, -.18));
    seam = max(seam, side * within(q.y, .72, .80) * within(q.x, -1.52, -1.40) * .8);
  `,
  windows: /* glsl */ `
    float sides = within(s, .16, .62) * within(q.x, -1.42 + (q.y - .9) * .42, .72 - (q.y - .9) * 1.16);
    float pillar = within(q.x + .42, -.028, .028);
    pane = sides * (1. - pillar);
    black = sides * pillar;
    pane = max(pane, step(.67, s) * max(within(q.x, .10, .92), within(q.x, -1.71, -1.40)));
  `,
  lights: /* glsl */ `
    white = front * within(az, .43, .665) * within(q.y, .60, .755);
    red = rear * within(az, .50, .72) * within(q.y, .61, .78);
  `,
  interior: { room: [-1.4, 0.72, 0.66, 1.34], seat: [-0.2, 0.46, 0.32, 0.9], leather: 0x6b5a48, glass: 0.8 },
  door: [0.58, -0.4, 0.29],
  parts: () => {
    const l: [THREE.BufferGeometry, number][] = [
      [box(0.13, 0.15, 1.5, 1.83, 0.45), BUMPER],
      [box(0.13, 0.15, 1.5, -1.83, 0.45), BUMPER],
      [box(0.02, 0.018, 1.46, 1.9, 0.49), CHROME],
      [box(0.02, 0.018, 1.46, -1.9, 0.49), CHROME],
      [new THREE.CylinderGeometry(0.022, 0.022, 0.16, 8).rotateZ(Math.PI / 2).translate(-1.86, 0.27, 0.42), 0x55585a],
      // Radio antenna, on the wing.
      [new THREE.CylinderGeometry(0.004, 0.006, 0.72, 5).rotateZ(0.35).translate(0.62, 1.2, -0.7), 0x1a1b1c],
    ];
    for (const c of [-1, 1]) {
      l.push([box(0.14, 0.15, 0.1, 1.79, 0.45, c * 0.74), BUMPER], [box(0.14, 0.15, 0.1, -1.79, 0.45, c * 0.74), BUMPER]);
      l.push([box(0.05, 0.1, 0.15, 0.5, 0.99, c * 0.84), BUMPER]);
      l.push([box(1.5, 0.014, 0.014, -0.55, 1.335, c * 0.655), CHROME]);
    }
    return l;
  },
  plates: [
    [-1.815, 0.67],
    [1.905, 0.44],
  ],
  lamps: { front: [1.8, 0.68, 0.55], rear: [-1.8, 0.7, 0.61] },
};
