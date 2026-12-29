import * as THREE from "three";
import { shared } from "../../../rendering/atmosphere.ts";
import { box, cylinder, drawing, parts, text } from "../../helpers3d.ts";
import { Human } from "../human.ts";
import type { CarDesign } from "./design.ts";
import { sections } from "./silhouette.ts";

const BLACK = 0x0c0d0e;
const WHITE = 0xe9ebe6;
const GREEN = 0x2f7048;
const STEEL = 0x8f959a;

/** Truck that empties the bins: a low cabin in front of a hopper. The hopper is `RefuseBody`; everything is made up, colors included. */
export const REFUSE: CarDesign = {
  id: "refuse",
  dimensions: { length: 9.1, height: 2.98, front: 3.0, rear: -1.7, radius: 0.5, arch: 0.6, track: 1.04 },
  color: 0xe9ebe6,
  caliper: 0x3a3d40,
  rim: 0xb4b7b9,
  ...sections(
    {
      bottom: [
        [-4.1, 0.62],
        [2, 0.6],
        [2.4, 0.42],
        [4.3, 0.36],
      ],
      halfWidth: [
        [-4.1, 1.05],
        [1.9, 1.08],
        [2.2, 1.2],
        [4.05, 1.2],
        [4.25, 1.14],
        [4.32, 1.04],
      ],
      flank: [
        [-4.1, 0.98],
        [1.95, 1.0],
        [2.12, 1.42],
        [4.32, 1.42],
      ],
      upper: [
        [-4.1, 1.0],
        [1.95, 1.02],
        [2.12, 1.47],
        [4.32, 1.47],
      ],
      roof: [
        [2.1, 2.82],
        [2.3, 2.96],
        [3.6, 2.98],
        [4.0, 2.9],
        [4.2, 2.6],
        [4.3, 1.7],
      ],
      canopy: [
        [2.1, 1.16],
        [2.3, 1.18],
        [3.9, 1.17],
        [4.2, 1.1],
        [4.3, 1.03],
      ],
    },
    1,
  ),
  bodyEnds: [-4.1, 4.32],
  cabinEnds: [2.1, 4.3],
  livery: {
    color: "vec3(.045, .235, .095)",
    body: /* glsl */ `second = step(q.y, 1.02) * step(2.1, q.x);`,
    cabin: /* glsl */ `second = step(.9, s) * step(q.x, 2.5);`,
  },
  dark: /* glsl */ `
    float front = step(4.0, q.x), rear = step(q.x, -4.0), side = step(.95, az);
    black = max(1. - step(2.05, q.x), 1. - smoothstep(.56, .57, q.y));
    black = max(black, front * within(q.y, .98, 1.30) * step(az, .86));
    black = max(black, side * within(q.x, 2.36, 3.7) * within(q.y, .56, .72));
    seam = side * step(.6, q.y) * max(stroke(q.x - 2.62, .005), stroke(q.x - 3.72, .005));
  `,
  windows: /* glsl */ `
    float nose = step(3.98, q.x);
    pane = within(s, .16, .62) * within(q.x, 2.72, 3.72) * (1. - nose);
    pane = max(pane, nose * within(q.y, 1.66, 2.62));
    black = max(within(s, .13, .66) * within(q.x, 2.68, 3.76), nose * within(q.y, 1.58, 2.74));
    seam = stroke(q.x - 2.62, .005) * step(s, .7);
  `,
  lights: /* glsl */ `
    white = front * within(az, .74, 1.06) * within(q.y, .64, .82);
    red = rear * step(.8, az) * within(q.y, .72, .9);
  `,
  interior: { room: [2.2, 4.05, 1.08, 2.8], seat: [3.2, 1.32, 0.56, 1.62], leather: 0x2c2e32, glass: 0.62 },
  parts: () => {
    const l: [THREE.BufferGeometry, number][] = [];
    for (const side of [-1, 1]) {
      // Mirrors on their arms, and the step of the cabin.
      l.push([box(0.32, 0.05, 0.05, 4.3, 2.5, side * 1.2), BLACK], [box(0.1, 0.46, 0.24, 4.42, 2.26, side * 1.3), BLACK]);
      l.push([box(0.5, 0.06, 0.18, 2.28, 0.44, side * 1.12), STEEL]);
    }
    return l;
  },
  plates: [
    [-4.12, 0.78],
    [4.34, 0.5],
  ],
  lamps: { front: [4.3, 0.73, 0.9], rear: [-4.12, 0.8, 0.95] },
};

/** Where the two of the crew stand, behind the truck: feet, from its middle. */
const STEP = { x: -4.68, y: 0.5, z: 0.94 };
/** Seconds between two flashes of the orange lights. */
const FLASH = 0.9;

/** Seen from the side, cut out of a sheet as wide as the truck. */
function profile(points: [number, number][], wide: number) {
  const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  return new THREE.ExtrudeGeometry(shape, {
    depth: wide - 0.08,
    bevelThickness: 0.04,
    bevelSize: 0.04,
    bevelOffset: -0.04,
    bevelSegments: 1,
  }).translate(0, 0, -(wide - 0.08) / 2);
}
function shell() {
  const l: [THREE.BufferGeometry, number][] = [
    // The hopper, then what lifts the bins, open at the back.
    [
      profile(
        [
          [1.95, 1.02],
          [1.95, 3.2],
          [1.75, 3.34],
          [-2.5, 3.34],
          [-2.5, 1.02],
        ],
        2.42,
      ),
      WHITE,
    ],
    [
      profile(
        [
          [-2.52, 0.9],
          [-2.52, 3.42],
          [-3.1, 3.42],
          [-4.2, 2.5],
          [-4.36, 2.02],
          [-3.7, 1.9],
          [-3.6, 1.12],
          [-4.4, 1.08],
          [-4.4, 0.78],
          [-3.4, 0.7],
        ],
        2.46,
      ),
      GREEN,
    ],
    [box(0.1, 0.8, 2.1, -3.72, 1.5), 0x111210],
    [box(0.9, 0.05, 2.1, -4.02, 1.12), 0x3a3c3b],
    [box(0.12, 0.12, 2.2, -4.36, 1.12), STEEL],
    // Lifting arms on both sides of the opening.
    [box(0.16, 0.9, 0.14, -4.4, 1.5, 1.08), 0x2a2c2d],
    [box(0.16, 0.9, 0.14, -4.4, 1.5, -1.08), 0x2a2c2d],
  ];
  for (const side of [-1, 1]) {
    for (let x = -2.1; x < 1.9; x += 0.78) l.push([box(0.07, 2.1, 0.05, x, 2.2, side * 1.22), 0xd2d5d0]);
    l.push([box(4.4, 0.08, 0.06, -0.3, 1.1, side * 1.22), 0xd2d5d0], [box(4.4, 0.08, 0.06, -0.3, 3.24, side * 1.22), 0xd2d5d0]);
    // The step, its rail, and red and white stripes that cars see from afar.
    l.push(
      [box(0.5, 0.05, 0.56, STEP.x, STEP.y - 0.03, side * STEP.z), 0x2b2d2e],
      [box(0.05, 0.05, 0.56, -4.46, STEP.y - 0.02, side * STEP.z), 0x2b2d2e],
    );
    for (const z of [0.72, 1.14]) l.push([box(0.05, 0.4, 0.05, -4.46, 0.68, side * z), 0x2b2d2e]);
    l.push([cylinder(0.018, 0.018, 0.95, -4.42, 1.3, side * 1.2, 6), 0xd9b23a]);
    for (let k = 0; k < 6; k++) l.push([box(0.03, 0.18, 0.1, -4.42, 0.84 + k * 0.18, side * 1.2), k % 2 ? 0xc3302b : 0xf0efea]);
  }
  for (let k = 0; k < 8; k++) l.push([box(0.03, 0.14, 0.24, -4.44, 0.93, -0.84 + k * 0.24), k % 2 ? 0xc3302b : 0xf0efea]);
  return parts(l);
}
function boards() {
  const map = drawing(3.4, 0.62, 160, (c, W, H) => {
    c.clearRect(0, 0, W, H);
    c.fillStyle = "#2f6f49";
    text(c, "ON TRIE, ON RECYCLE", W / 2, H * 0.36, H * 0.46, W * 0.94, "800 {}px 'Arial Rounded MT Bold', Nunito, Arial, sans-serif");
    text(c, "propreté du quartier", W / 2, H * 0.78, H * 0.26, W * 0.7, "600 {}px Arial, sans-serif");
  });
  const material = new THREE.MeshStandardMaterial({
    map,
    transparent: true,
    depthWrite: false,
    roughness: 0.6,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  material.userData.vanishes = true;
  return [1, -1].map((side) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(3.3, 0.6).rotateY(side > 0 ? 0 : Math.PI), material);
    mesh.position.set(-0.3, 2.35, side * 1.262);
    return mesh;
  });
}

let still: { shape: THREE.BufferGeometry; material: THREE.Material } | null = null;
/** Somebody in working clothes who holds the rail: the same body twice, frozen once. */
function worker() {
  if (!still) {
    const human = new Human("worker", 1);
    human.atWheel(new THREE.Vector3(0.34, 1.28, 0), 0.24, 0, 0);
    still = { shape: human.baked(1), material: human.mesh.material as THREE.Material };
  }
  const mesh = new THREE.Mesh(still.shape, still.material);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

/** The hopper of a refuse truck, its orange lights, and the two who ride behind. */
export class RefuseBody {
  readonly group = new THREE.Group();
  private readonly crew: THREE.Mesh[];
  private readonly beacons: THREE.MeshStandardMaterial;

  constructor() {
    const metal = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.12 });
    metal.userData.vanishes = true;
    const body = new THREE.Mesh(shell(), metal);
    body.castShadow = body.receiveShadow = true;
    this.beacons = new THREE.MeshStandardMaterial({ color: 0xd9780f, emissive: 0xff8a12, emissiveIntensity: 0, roughness: 0.3 });
    this.beacons.userData.vanishes = true;
    const lamps = new THREE.Mesh(
      parts([
        [cylinder(0.08, 0.07, 0.14, -2.8, 3.42, 0.95), 0xffffff],
        [cylinder(0.08, 0.07, 0.14, -2.8, 3.42, -0.95), 0xffffff],
        [cylinder(0.08, 0.07, 0.14, 2.6, 2.97, 0.6), 0xffffff],
      ]),
      this.beacons,
    );
    this.crew = [1, -1].map((side) => {
      const mesh = worker();
      mesh.position.set(STEP.x, STEP.y, side * STEP.z);
      return mesh;
    });
    this.group.add(body, lamps, ...boards(), ...this.crew);
  }
  /** Orange lights turn while they work. */
  flash() {
    this.beacons.emissiveIntensity = (shared.time.value / FLASH) % 1 < 0.35 ? 7 : 0.25;
  }
  /** The closest place behind the truck, within reach of a point of the street: hidden, whoever stood there has been thrown off. */
  closest(x: number, z: number, reach: number): THREE.Object3D | null {
    const at = new THREE.Vector3();
    const list = this.crew.map((who) => ({ who, d: Math.hypot(who.getWorldPosition(at).x - x, at.z - z) })).filter((o) => o.d < reach);
    return list.sort((a, b) => a.d - b.d)[0]?.who ?? null;
  }
  /** Out of sight, those who were thrown off are back at work. */
  back() {
    for (const who of this.crew) who.visible = true;
  }
}
