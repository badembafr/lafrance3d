import * as THREE from "three";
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
    float doorway = min(min(abs(q.x - 4.85), abs(q.x - .74)), abs(q.x + 4.16)), doors = curb * within(doorway, -1., .57);
    black = 1. - smoothstep(.40, .41, q.y);
    black = max(black, doors * step(.42, q.y));
    pane = doors * step(.50, q.y);
    hole = curb * step(doorway, .55 * opening) * step(.42, q.y);
    black = max(black, front * within(q.y, .42, .58));
    black = max(black, rear * within(q.y, .55, .9) * step(az, .8));
    seam = side * max(stroke(q.x - 1.9, .004), stroke(q.x + 5., .004)) * step(.42, q.y);
  `,
  windows: /* glsl */ `
    float curb2 = step(0., q.z);
    float doorway2 = min(min(abs(q.x - 4.85), abs(q.x - .74)), abs(q.x + 4.16)), doors2 = curb2 * within(doorway2, -1., .57);
    float post = max(max(stroke(q.x - 3.95, .05), stroke(q.x - 1.62, .05)), max(max(stroke(q.x + .3, .05), stroke(q.x + 1.85, .05)), stroke(q.x + 3.4, .05)));
    pane = within(s, .13, .60) * within(q.x, -5.5, 5.36) * (1. - post);
    pane = max(pane, doors2 * step(s, .60));
    // Both ends are flat: they are drawn by height, not along the skin.
    float nose = step(5.36, q.x), tail = step(q.x, -5.93);
    pane = max(pane * (1. - tail), nose * within(q.y, 1.12, 2.54));
    pane = max(pane, tail * within(q.y, 1.5, 2.42) * step(az, 1.02));
    black = max(within(s, .10, .66) * within(q.x, -5.56, 5.36), nose * step(q.y, 2.88));
    black = max(black, tail * within(q.y, 1.44, 2.76) * step(az, 1.07));
    hole = curb2 * step(doorway2, .55 * opening) * step(s, .60) * (1. - nose) * (1. - tail);
  `,
  lights: /* glsl */ `
    white = front * within(az, .72, 1.12) * within(q.y, .66, .80);
    red = rear * step(.96, az) * within(q.y, .70, .92) * .4;
  `,
  interior: { room: [-5.6, 5.6, 1.18, 2.72], seat: [4.75, 1.02, 0.72, 1.25], leather: 0x27525a, glass: 0.86 },
  passengers: [-5.2, 3.6],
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

/** Middle of each of the three doors, along the bus; half the width of a leaf, its height, and the seconds it takes to open. */
const DOORS = [4.85, 0.74, -4.16];
const LEAF = { half: 0.28, low: 0.43, high: 2.32, time: 1.1 };

/** Leaves of glass in black frames: they come out a little, then slide along the side, as on a real city bus. */
export class BusDoors {
  readonly group = new THREE.Group();
  /** From 0, shut, to 1: the paint of the body cuts the same hole. */
  readonly opening = { value: 0 };
  private readonly leaves: THREE.Mesh[];

  constructor() {
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, roughness: 0.12, metalness: 0.1 });
    material.userData.vanishes = true;
    this.leaves = [-1, 1].map((way) => {
      const mesh = new THREE.Mesh(leaf(way), material);
      this.group.add(mesh);
      return mesh;
    });
    this.move(false, 0);
  }
  move(open: boolean, dt: number) {
    const { opening } = this;
    opening.value = Math.max(0, Math.min(1, opening.value + ((open ? 1 : -1) * dt) / LEAF.time));
    const t = opening.value * opening.value * (3 - 2 * opening.value);
    this.leaves.forEach((mesh, i) => {
      mesh.position.set((i ? 1 : -1) * LEAF.half * 1.96 * t, 0, 1.283 + 0.07 * Math.min(1, t * 4));
    });
  }
}
/** The same leaf at the three doors, on one side of their middle: a frame, a thin pane, a yellow handle. */
function leaf(way: number) {
  const pos: number[] = [];
  const color: number[] = [];
  const normal: number[] = [];
  const add = (x0: number, x1: number, y0: number, y1: number, z: number, [r, g, b, a]: number[]) => {
    for (const [x, y] of [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y0],
      [x1, y1],
      [x0, y1],
    ]) {
      pos.push(x, y, z);
      normal.push(0, 0, 1);
      color.push(r, g, b, a);
    }
  };
  const { half, low, high } = LEAF;
  const FRAME = [0.012, 0.013, 0.014, 1];
  for (const door of DOORS) {
    const [a, b] = [door + way * half - half, door + way * half + half];
    add(a + 0.01, a + 0.055, low, high, 0, FRAME);
    add(b - 0.055, b - 0.01, low, high, 0, FRAME);
    add(a + 0.055, b - 0.055, low, low + 0.1, 0, FRAME);
    add(a + 0.055, b - 0.055, high - 0.07, high, 0, FRAME);
    add(a + 0.055, b - 0.055, low + 0.1, high - 0.07, 0, [0.02, 0.03, 0.035, 0.22]);
    add(door + way * 0.085 - 0.012, door + way * 0.085 + 0.012, 0.95, 1.5, 0.004, [0.7, 0.5, 0.05, 1]);
  }
  const shape = new THREE.BufferGeometry();
  shape.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  shape.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
  shape.setAttribute("color", new THREE.Float32BufferAttribute(color, 4));
  return shape;
}
