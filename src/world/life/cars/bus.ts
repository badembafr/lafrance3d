import type * as THREE from "three";
import { box } from "../../helpers3d.ts";
import type { CarDesign } from "./design.ts";
import { sections } from "./silhouette.ts";

const BLACK = 0x0c0d0e;
/** Pale green of the city buses around Paris, in linear light. Colors belong to nobody; the pattern is invented, and there is no logo. */
const GREEN = "vec3(.055, .42, .33)";

/** City bus of twelve meters with a low floor: white and pale green, large windows, three doors on the side of the sidewalk. */
export const BUS: CarDesign = {
  id: "bus",
  dimensions: { length: 12, height: 3.05, front: 3.28, rear: -2.66, radius: 0.48, arch: 0.57, track: 1.08 },
  color: 0xf0f1ee,
  caliper: 0x3a3d40,
  rim: 0xb4b7b9,
  ...sections(
    {
      bottom: [
        [-6, 0.36],
        [-5.8, 0.32],
        [0, 0.31],
        [5.7, 0.3],
        [6, 0.32],
      ],
      halfWidth: [
        [-6, 1.2],
        [-5.9, 1.262],
        [0, 1.275],
        [5.55, 1.265],
        [5.88, 1.2],
        [6, 1.06],
      ],
      flank: [
        [-6, 1.02],
        [6, 1.02],
      ],
      upper: [
        [-6, 1.06],
        [6, 1.06],
      ],
      roof: [
        [-6, 2.93],
        [-5.85, 3.03],
        [0, 3.05],
        [5.5, 3.04],
        [5.8, 2.98],
        [5.93, 2.86],
      ],
      canopy: [
        [-6, 1.2],
        [-5.9, 1.255],
        [0, 1.27],
        [5.45, 1.26],
        [5.8, 1.19],
        [5.93, 1.04],
      ],
    },
    1,
  ),
  bodyEnds: [-6, 6],
  cabinEnds: [-6, 5.93],
  livery: {
    color: GREEN,
    body: /* glsl */ `second = max(within(q.y, .84, 1.2), step(q.x, -4.7 + (q.y - .4) * 1.1) * step(.4, q.y));`,
    cabin: /* glsl */ `second = max(step(.80, s) * step(s, .93) * step(q.x, 5.36), step(q.x, -4.7 + (q.y - .4) * .5));`,
  },
  dark: /* glsl */ `
    float front = step(5.5, q.x), rear = step(q.x, -5.75), side = step(1., az), curb = step(1., q.z);
    float doors = curb * max(within(q.x, 4.28, 5.42), max(within(q.x, .12, 1.36), within(q.x, -4.72, -3.6)));
    black = 1. - smoothstep(.40, .41, q.y);
    black = max(black, doors * step(.42, q.y));
    black = max(black, front * within(q.y, .42, .58));
    black = max(black, rear * within(q.y, .55, .9) * step(az, .8));
    seam = side * max(stroke(q.x - 1.9, .004), stroke(q.x + 5., .004)) * step(.42, q.y);
  `,
  windows: /* glsl */ `
    float curb2 = step(0., q.z);
    float doors2 = curb2 * max(within(q.x, 4.28, 5.42), max(within(q.x, .12, 1.36), within(q.x, -4.72, -3.6)));
    float post = max(max(stroke(q.x - 3.95, .05), stroke(q.x - 1.62, .05)), max(max(stroke(q.x + .3, .05), stroke(q.x + 1.85, .05)), stroke(q.x + 3.4, .05)));
    pane = within(s, .13, .60) * within(q.x, -5.5, 5.36) * (1. - post);
    pane = max(pane, doors2 * step(s, .60));
    // Both ends are flat: they are drawn by height, not along the skin.
    float nose = step(5.36, q.x), tail = step(q.x, -5.93);
    pane = max(pane * (1. - tail), nose * within(q.y, 1.12, 2.54));
    pane = max(pane, tail * within(q.y, 1.5, 2.42) * step(az, 1.02));
    black = max(within(s, .10, .66) * within(q.x, -5.56, 5.36), nose * step(q.y, 2.88));
    black = max(black, tail * within(q.y, 1.44, 2.76) * step(az, 1.07));
    seam = doors2 * max(max(stroke(q.x - 4.85, .012), stroke(q.x - .74, .012)), stroke(q.x + 4.16, .012)) * step(s, .60);
    pane *= 1. - seam;
  `,
  lights: /* glsl */ `
    white = front * within(az, .72, 1.12) * within(q.y, .66, .80);
    red = rear * step(.96, az) * within(q.y, .70, .92) * .4;
  `,
  interior: { room: [-5.6, 5.6, 1.18, 2.72], seat: [4.75, 1.02, 0.72, 1.25], leather: 0x27525a, glass: 0.72 },
  parts: () => {
    const l: [THREE.BufferGeometry, number][] = [
      // Air conditioning on the roof, its lower fairing, bumpers.
      [box(3.1, 0.2, 1.7, 1.4, 3.12), 0xe4e6e3],
      [box(1.7, 0.14, 1.5, -3.6, 3.1), 0xdfe1de],
      [box(0.1, 0.2, 2.1, -6.02, 0.5), 0x17181a],
    ];
    for (const side of [-1, 1]) {
      // Mirrors on arms, ahead of the windshield.
      l.push([box(0.5, 0.05, 0.05, 5.98, 2.78, side * 1.16), BLACK]);
      l.push([box(0.09, 0.42, 0.24, 6.2, 2.52, side * 1.24), BLACK]);
    }
    return l;
  },
  plates: [
    [-6.08, 0.62],
    [6.02, 0.5],
  ],
  lamps: { front: [5.95, 0.73, 0.92], rear: [-6, 0.8, 1.04] },
};
