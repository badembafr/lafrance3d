import * as THREE from "three";
import { box } from "../../helpers3d.ts";
import type { CarDesign } from "./design.ts";
import { sections } from "./silhouette.ts";

const BLACK = 0x08090a;

/** Electric sedan, all black: a low nose, one single arc from the hood to the tail, and a band of red light across the back. */
export const SEDAN: CarDesign = {
  id: "sedan",
  dimensions: { length: 4.74, height: 1.42, front: 1.45, rear: -1.43, radius: 0.352, arch: 0.398, track: 0.8 },
  color: 0x050506,
  caliper: 0x101113,
  rim: 0x0c0d0e,
  ...sections({
    bottom: [
      [-2.36, 0.42],
      [-2.1, 0.27],
      [-1.3, 0.18],
      [1.6, 0.165],
      [2.12, 0.19],
      [2.38, 0.29],
    ],
    halfWidth: [
      [-2.36, 0.76],
      [-2.24, 0.875],
      [-1.95, 0.93],
      [-1.43, 0.955],
      [-0.7, 0.9],
      [0.45, 0.895],
      [1.45, 0.942],
      [1.95, 0.905],
      [2.24, 0.78],
      [2.38, 0.56],
    ],
    flank: [
      [-2.36, 0.9],
      [-1.95, 0.945],
      [-1.43, 0.94],
      [-0.6, 0.88],
      [0.5, 0.848],
      [1.45, 0.832],
      [1.95, 0.74],
      [2.38, 0.56],
    ],
    upper: [
      [-2.36, 1.03],
      [-2.24, 1.02],
      [-1.7, 1.0],
      [-0.6, 0.955],
      [0.7, 0.93],
      [1.1, 0.91],
      [1.6, 0.835],
      [2.1, 0.7],
      [2.38, 0.565],
    ],
    roof: [
      [-2.06, 0.97],
      [-1.75, 1.09],
      [-1.25, 1.265],
      [-0.65, 1.385],
      [-0.1, 1.42],
      [0.28, 1.39],
      [0.62, 1.275],
      [1.0, 1.07],
      [1.36, 0.86],
    ],
    canopy: [
      [-2.06, 0.5],
      [-1.6, 0.66],
      [-1.1, 0.745],
      [-0.3, 0.78],
      [0.5, 0.765],
      [0.95, 0.7],
      [1.36, 0.58],
    ],
  }),
  bodyEnds: [-2.36, 2.38],
  cabinEnds: [-2.06, 1.36],
  dark: /* glsl */ `
    float front = step(1.75, q.x), rear = step(q.x, -2.02), side = step(.7, az), hood = q.y + az * .045;
    black = 1. - smoothstep(.238, .245, q.y);
    // Front: no grille, a low wide mouth, and an air curtain that cuts each corner at an angle.
    black = max(black, front * within(q.y, .2, .395 - az * .07) * step(az, .60));
    black = max(black, front * within(az - (q.y - .4) * .28, .655, .775) * within(q.y, .27, .525));
    black = max(black, front * within(hood, .612, .672));
    black = max(black, rear * (1. - smoothstep(.485, .495, q.y)));
    black = max(black, rear * within(q.y, .80, .905));
    seam = side * within(q.y, .29, .95) * max(stroke(q.x - .84 + (q.y - .55) * .14, .003), max(stroke(q.x + .22, .003), stroke(q.x + 1.12 - (q.y - .55) * .62, .003)));
    seam = max(seam, side * stroke(q.y - .29, .003) * within(q.x, -1.28, .88));
    seam = max(seam, step(.7, q.y) * stroke(az - .68 + (q.x - 1.) * .06, .003) * within(q.x, 1.0, 2.12));
    seam = max(seam, step(.6, q.y) * stroke(q.x - 2.12, .003) * step(az, .61));
    seam = max(seam, step(q.x, -1.9) * stroke(az - .70, .003) * step(.905, q.y));
    // Flush handles.
    seam = max(seam, side * within(q.y, .742, .764) * max(within(q.x, -.16, .06), within(q.x, -1.08, -.86)) * .9);
  `,
  windows: /* glsl */ `
    float sides = within(s, .10, .575) * within(q.x, -1.66 + (q.y - .97) * 1.05, 1.12 - (q.y - .93) * 1.62);
    float pillar = within(q.x + .22, -.032, .032);
    pane = sides * (1. - pillar);
    black = sides * pillar;
    // Windshield, glass roof and rear window, one after the other.
    float over = step(.655, s);
    pane = max(pane, over * within(q.x, .345, 1.5));
    pane = max(pane, step(.64, s) * within(q.x, -.92, .30));
    pane = max(pane, over * within(q.x, -1.98, -.985));
    black = max(black, over * (within(q.x, .30, .345) + within(q.x, -.985, -.92)));
  `,
  lights: /* glsl */ `
    float line = q.y + az * .045;
    white = front * (within(az, .30, .845) * within(line, .637, .649) + within(az, .785, .845) * within(line, .575, .649));
    red = rear * (within(az, -1., .875) * within(q.y, .848, .866) + within(az, .72, .875) * within(q.y, .815, .866) * .8);
  `,
  interior: { room: [-1.85, 0.95, 0.72, 1.38], seat: [-0.12, 0.48, 0.37, 0.93], leather: 0xe9e6e0, glass: 0.05 },
  door: [0.8, -0.22, 0.29],
  parts: () => {
    const l: [THREE.BufferGeometry, number][] = [
      [box(0.24, 0.014, 1.16, 2.09, 0.196), BLACK],
      // Ducktail, continued by the shape of the trunk.
      [box(0.16, 0.014, 1.24, -2.31, 1.035).rotateZ(0.01), BLACK],
      ...[-0.42, -0.14, 0.14, 0.42].map((z): [THREE.BufferGeometry, number] => [box(0.2, 0.09, 0.012, -2.27, 0.42, z), 0x17181a]),
    ];
    for (const c of [-1, 1]) {
      l.push([new THREE.SphereGeometry(1, 18, 12).scale(0.095, 0.058, 0.115).translate(0.74, 1.0, c * 0.975), BLACK]);
      l.push([box(0.05, 0.018, 0.2, 0.77, 0.945, c * 0.85), BLACK]);
      l.push([box(2.1, 0.03, 0.05, 0, 0.205, c * 0.905), BLACK]);
    }
    return l;
  },
  plates: [
    [-2.375, 0.66],
    [2.39, 0.44],
  ],
  lamps: { front: [2.2, 0.61, 0.66], rear: [-2.34, 0.855, 0.62] },
};
