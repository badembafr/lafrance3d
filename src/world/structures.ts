import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { applyLighting, shared } from "../rendering/lighting.ts";
import type { V2 } from "../shared/coordinates.ts";
import { rand } from "../shared/random.ts";
import { Heap } from "./buildings/buildings.ts";
import { box, cylinder, drawing, type Pose, parts, repeat } from "./helpers3d.ts";
import { materialMaps, WALL } from "./material-maps.ts";
import { hedgeMaterial } from "./nature/hedges.ts";
import type { Door } from "./street/gates.ts";
import { erect, type Signal } from "./street/signs.ts";
import type { ShopSurvey } from "./street/trades.ts";

/** Hand-surveyed structures (zones/<zone>/structures.json): lock, barge, cable-stayed footbridge, walls, trimmed hedges, railings, posts. */
export interface Support {
  p: number[][];
  side: number;
  name: string;
  mat: string;
  tint: string;
  keep?: string;
  gate?: boolean;
}
interface Line2 {
  name?: string;
  pts: V2[];
}
export interface Structures {
  lock?: {
    trim: number;
    aval: number;
    upstream: number;
    pier: V2[];
    largeLock: { aval: V2[]; upstream: V2[]; level: number };
    smallLock: { upstream: V2[] };
    cabin: { p: V2; heading: number };
    hatches: V2[] /** Mooring bollards, spread between two points of the quay. */;
    markers?: { de: V2; a: V2; num: number };
    lamps: V2[];
    mats: V2[];
    utilityBoxes: V2[];
    railings: V2[][];
    guide: V2[];
  };
  barge?: { stern: V2; bow: V2; l: number; water: number };
  footbridge?: { level: number; north: V2[]; south: V2[]; mat: { foot: number[]; head: number[] }; anchors: number; returns: V2[] };
  surfaces?: { s: string; poly: V2[] }[];
  walls?: (Line2 & { h: number; ep: number; mat: string; tint: string; wireFence?: number; coping?: string })[];
  /** Low walls with ironwork: solid parts and gates in meters from the first point. */
  gates?: {
    de: V2;
    a: V2;
    h: number;
    iron: number;
    solids: [number, number, string, string][];
    doors: [number, number, string][];
    /** Color of the ironwork, and brick piers at regular intervals. */
    bars?: string;
    piers?: { stride: number; h: number; tint: string };
  }[];
  /** Gates that open when the player comes near. */
  doors?: Door[];
  /** Places where nothing closes a plot, seen on a photo: `npm run plots` leaves them alone. */
  open?: [number, number, number, number][];
  hedges?: (Line2 & { l: number; h: number; bottom: number; type: string; slatFence?: number })[];
  grilles?: (Line2 & {
    h: number;
    type: string;
    tint?: string /** Volumetric guard rail: height of the lattice panel and of the low wall that carries it. */;
    trellis?: number;
    foot?: number;
  })[];
  blocs?: { de: V2; a: V2; stride: number /** Length, height, width. */; dim?: number[] }[];
  moorings?: V2[];
  signals?: {
    p: V2;
    heading: number;
    bottom?: number /** Radius of the post. */;
    r?: number;
    l: Signal[];
    plate?: string /** Text of the plate, as far as it can be read on the photo. */;
    lines?: string[];
  }[] /** Shrub beds: planted when the zone is built. */;
  flowerBeds?: { poly: V2[]; h: number[]; top?: number }[];
  posts?: { type: string; p: V2 }[] /** Stone pillar drinking fountains and small grey posts. */;
  fountains?: { p: V2; h: number; l: number; heading: number }[];
  markers?: { p: V2; yellow?: boolean }[];
  /** Real shops: their place and their colors, under an invented name. */
  shops?: ShopSurvey[];
}
/** Highest edge a wheel or a foot climbs by itself, in meters. */
const CLIMB = 0.25;
/** Length of the slope between a footbridge and the ground, in meters. */
const LANDING = 3;
/** Low edge, such as the kerb of a refuge: its two ends, half its width and its height. */
export interface Step {
  a: V2;
  b: V2;
  half: number;
  h: number;
}
type Ground = (x: number, z: number) => number;
type Part = [THREE.BufferGeometry, number];
const hexa = (s: string) => parseInt(s.slice(1), 16);
const oct = (t: number, m: number) => [(t >> 16) & 255, (t >> 8) & 255, t & 255, m * 16 + 8];
const MAT: Record<string, number> = {
  stone: WALL.stone,
  concrete: WALL.concrete,
  formwork: WALL.formwork,
  millstone: WALL.millstone,
  brick: WALL.brick,
  plaster: WALL.plaster,
};
function random(seed: number) {
  let g = seed;
  return () => {
    g = (Math.imul(g, 1103515245) + 12345) >>> 0;
    return g / 4294967296;
  };
}

/** Quad turned the right way round from its normal. */
function face(T: Heap, P: number[][], N: number[], uv: number[][], o: number[]) {
  const a = P[0];
  const u = [0, 1, 2].map((k) => P[1][k] - a[k]);
  const v = [0, 1, 2].map((k) => P[2][k] - a[k]);
  const s = (u[1] * v[2] - u[2] * v[1]) * N[0] + (u[2] * v[0] - u[0] * v[2]) * N[1] + (u[0] * v[1] - u[1] * v[0]) * N[2];
  T.quad(s >= 0 ? P : [P[1], P[0], P[3], P[2]], N, s >= 0 ? uv : [uv[1], uv[0], uv[3], uv[2]], o);
}
/** Direction and left normal at each point, with the miter stretch at corners. */
function tabs(l: number[][]) {
  return l.map((p, i) => {
    const a = l[Math.max(0, i - 1)];
    const b = l[Math.min(l.length - 1, i + 1)];
    const u = (q: number[], r: number[]) => {
      const d = Math.hypot(r[0] - q[0], r[1] - q[1]) || 1;
      return [(r[0] - q[0]) / d, (r[1] - q[1]) / d];
    };
    const d1 = i ? u(a, p) : u(p, b);
    const d2 = i < l.length - 1 ? u(p, b) : u(a, p);
    const dx = d1[0] + d2[0];
    const dz = d1[1] + d2[1];
    const m = Math.hypot(dx, dz) || 1;
    const d = [dx / m, dz / m];
    const k = 1 / Math.max(0.5, d[0] * d2[0] + d[1] * d2[1]);
    return { n: [d[1] * k, -d[0] * k], d2 };
  });
}
/** Cuts a line into regular steps. */
export function end(l: V2[], stride: number): V2[] {
  const r: V2[] = [];
  for (let i = 1; i < l.length; i++) {
    const L = Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]);
    const n = Math.max(1, Math.round(L / stride));
    for (let k = 0; k < n; k++) r.push([l[i - 1][0] + ((l[i][0] - l[i - 1][0]) * k) / n, l[i - 1][1] + ((l[i][1] - l[i - 1][1]) * k) / n]);
  }
  r.push(l[l.length - 1]);
  return r;
}
/** Continuous wall between two offsets (left is positive); `q`: [x, z, bottom, top] at each point. */
export function ribbon(T: Heap, q: number[][], e0: number, e1: number, o: number[], ends = true, plinth?: number[]) {
  const on = tabs(q);
  const P = (i: number, e: number, y: number) => [q[i][0] + on[i].n[0] * e, y, q[i][1] + on[i].n[1] * e];
  let u = 0;
  for (let i = 1; i < q.length; i++) {
    const L = Math.hypot(q[i][0] - q[i - 1][0], q[i][1] - q[i - 1][1]);
    const d = on[i - 1].d2;
    const n = [d[1], 0, -d[0]];
    const u1 = u + L;
    const a = q[i - 1];
    const b = q[i];
    const ref = plinth ? plinth[i - 1] : a[2];
    face(
      T,
      [P(i - 1, e1, a[2]), P(i, e1, b[2]), P(i, e1, b[3]), P(i - 1, e1, a[3])],
      n,
      [
        [u, a[2] - ref],
        [u1, b[2] - ref],
        [u1, b[3] - ref],
        [u, a[3] - ref],
      ],
      o,
    );
    face(
      T,
      [P(i - 1, e0, a[2]), P(i, e0, b[2]), P(i, e0, b[3]), P(i - 1, e0, a[3])],
      [-n[0], 0, -n[2]],
      [
        [u, a[2] - ref],
        [u1, b[2] - ref],
        [u1, b[3] - ref],
        [u, a[3] - ref],
      ],
      o,
    );
    face(
      T,
      [P(i - 1, e0, a[3]), P(i, e0, b[3]), P(i, e1, b[3]), P(i - 1, e1, a[3])],
      [0, 1, 0],
      [
        [u, 0],
        [u1, 0],
        [u1, e1 - e0],
        [u, e1 - e0],
      ],
      o,
    );
    u = u1;
  }
  if (ends)
    for (const [i, s] of [
      [0, -1],
      [q.length - 1, 1],
    ]) {
      const d = on[i].d2;
      face(
        T,
        [P(i, e0, q[i][2]), P(i, e1, q[i][2]), P(i, e1, q[i][3]), P(i, e0, q[i][3])],
        [d[0] * s, 0, d[1] * s],
        [
          [0, 0],
          [e1 - e0, 0],
          [e1 - e0, q[i][3] - q[i][2]],
          [0, q[i][3] - q[i][2]],
        ],
        o,
      );
    }
}
/** Openwork fence along a line: patterns of grilleMaterial. */
function enclosure(T: Heap, q: number[][], h: number, pattern: number, tint: number, e = 0) {
  const on = tabs(q);
  let u = 0;
  let L = 0;
  for (let i = 1; i < q.length; i++) L += Math.hypot(q[i][0] - q[i - 1][0], q[i][1] - q[i - 1][1]);
  for (let i = 1; i < q.length; i++) {
    const l = Math.hypot(q[i][0] - q[i - 1][0], q[i][1] - q[i - 1][1]);
    const P = (k: number, y: number) => [q[k][0] + on[k].n[0] * e, q[k][2] + y, q[k][1] + on[k].n[1] * e];
    const d = on[i - 1].d2;
    T.quad(
      [P(i - 1, 0), P(i, 0), P(i, h), P(i - 1, h)],
      [-d[1], 0, d[0]],
      [
        [u, 0, L, h],
        [u + l, 0, L, h],
        [u + l, h, L, h],
        [u, h, L, h],
      ],
      [(tint >> 16) & 255, (tint >> 8) & 255, tint & 255, pattern * 25],
    );
    u += l;
  }
}
/** Round bar between two points. */
function bar(a: number[], b: number[], r: number, n = 6, r2 = r) {
  const A = new THREE.Vector3(...(a as [number, number, number]));
  const B = new THREE.Vector3(...(b as [number, number, number]));
  const d = B.clone().sub(A);
  const geometry = new THREE.CylinderGeometry(r2, r, d.length(), n, 1, false);
  return geometry
    .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()))
    .translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2);
}
/** Places a group of parts: front +x toward `heading`, at (x, y, z). */
const place = (l: Part[], x: number, y: number, z: number, heading = 0): Part[] =>
  l.map(([geometry, c]) => [geometry.rotateY(-heading).translate(x, y, z), c]);

/** Volumetric city guard rail: flat iron uprights, handrail, round rails. */
function guardRail(l: Part[], pts: V2[], h: number, tr: number, foot: number, c: number, ground: (x: number, z: number) => number) {
  const P = pts.map((p) => [p[0], ground(...p), p[1]] as [number, number, number]);
  const bar = (a: [number, number, number], b: [number, number, number], ya: number, r: number, flat = 1) => {
    const A = new THREE.Vector3(a[0], a[1] + ya, a[2]);
    const B = new THREE.Vector3(b[0], b[1] + ya, b[2]);
    const d = B.clone().sub(A);
    const L = d.length();
    const geometry = new THREE.CylinderGeometry(r, r, L + 0.012, 12).scale(1, 1, flat);
    const matrix = new THREE.Matrix4().makeBasis(
      new THREE.Vector3(0, 1, 0),
      d.clone().normalize(),
      new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()),
    );
    geometry.applyMatrix4(matrix).translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2);
    l.push([geometry, c]);
  };
  P.forEach((p, i) => {
    const q = P[Math.min(P.length - 1, i + 1)];
    const o = P[Math.max(0, i - 1)];
    const heading = Math.atan2(q[2] - o[2], q[0] - o[0]);
    l.push(
      [
        new THREE.BoxGeometry(0.052, h - foot, 0.016)
          .translate(0, foot + (h - foot) / 2, 0)
          .rotateY(-heading)
          .translate(...p),
        c,
      ],
      [
        new THREE.BoxGeometry(0.12, 0.012, 0.09)
          .translate(0, foot + 0.006, 0)
          .rotateY(-heading)
          .translate(...p),
        c,
      ],
    );
    if (!i) return;
    bar(P[i - 1], p, h, 0.024, 1.35);
    for (const k of [0.82, 0.64, 0.46]) bar(P[i - 1], p, foot + (h - foot) * k, 0.0085);
    for (const y of [foot + 0.08, foot + 0.1 + tr]) bar(P[i - 1], p, y, 0.011);
  });
}
/** Concrete painted red and white, chipped: the paint goes first on top and along the edges. */
function blockMaterial(limit: number) {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.82 });
  material.onBeforeCompile = (s) => {
    s.uniforms.wear = materialMaps.wear;
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vBl, vNb;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\n vBl = position; vNb = normal;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vBl, vNb; uniform sampler2D wear;")
      .replace(
        "#include <map_fragment>",
        `
          vec2 uB = abs(vNb.y) > .6 ? vML.xz : vec2(vML.x + vML.z, vML.y);
          float n1 = texture2D(wear, uB / .9).g, n2 = texture2D(wear, uB.yx / .31 + .4).r, n3 = texture2D(wear, uB / 3.7 + .2).g,
                upperB = step(.6, vNb.y), rg = smoothstep(${limit.toFixed(3)} - .006, ${limit.toFixed(3)} + .006, vBl.x + (n2 - .5) * .02),
                ec = n1 * .55 + n2 * .45 + upperB * .16 * rg + .10 * (1. - smoothstep(.02, .10, vBl.y)),
                ecl = smoothstep(.60 - .07 * rg, .66 - .07 * rg, ec + (n3 - .45) * .30);
          vec3 be = vec3(.36, .335, .30) * (.75 + .5 * n2),
               pe = mix(vec3(.60, .575, .53), mix(vec3(.60, .135, .070), vec3(.66, .30, .23), smoothstep(.35, .7, n3)), rg) *
                    (.86 + .24 * n1);
          diffuseColor.rgb = mix(pe, be, ecl * .85);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.12, .10, .08),
                                 .55 * smoothstep(.16, -.01, vBl.y) * (.5 + n1) + .22 * smoothstep(.45, .75, n3) * upperB);
        `,
      )
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = mix(.62, .95, ecl);");
  };
  material.userData.key = `bloc${limit.toFixed(3)}`;
  return applyLighting(material);
}
/** Temporary pink signpost fixed askew under a panel: purple text, pictogram, two reflective ends. */
function rosettePlate(backdrop: string, l: string[], x: number, y: number, z: number, heading: number, e = 0.052) {
  const texture = drawing(0.95, 0.27, 520, (context, L, H) => {
    context.fillStyle = backdrop;
    context.fillRect(0, 0, L, H);
    context.fillStyle = "#d9d6cf";
    context.fillRect(0, 0, L * 0.075, H);
    context.fillRect(L * 0.955, 0, L * 0.045, H);
    context.fillStyle = "#6d2b5e";
    context.textAlign = "left";
    context.textBaseline = "middle";
    context.font = `700 ${H * 0.2}px Arial, sans-serif`;
    l.forEach((s, i) => {
      context.fillText(s, L * 0.12, H * (0.24 + i * 0.26), L * 0.52);
    });
    context.beginPath();
    context.roundRect(L * 0.74, H * 0.24, H * 0.46, H * 0.46, H * 0.08);
    context.fill();
    context.fillStyle = backdrop;
    context.beginPath();
    context.arc(L * 0.74 + H * 0.23, H * 0.37, H * 0.055, 0, 7);
    context.fill();
    context.lineWidth = H * 0.05;
    context.strokeStyle = backdrop;
    context.beginPath();
    context.moveTo(L * 0.74 + H * 0.15, H * 0.63);
    context.lineTo(L * 0.74 + H * 0.23, H * 0.5);
    context.lineTo(L * 0.74 + H * 0.33, H * 0.63);
    context.stroke();
    for (let k = 0; k < 220; k++) {
      const v = Math.sin(k * 91.7) * 43758.5;
      const a = v - Math.floor(v);
      const b = Math.sin(k * 37.3) * 24634.6;
      const d = b - Math.floor(b);
      context.fillStyle = `rgba(70,50,60,${0.03 + 0.07 * a})`;
      context.fillRect(L * d, H * a, L * 0.03 * d, H * 0.02);
    }
  });
  const material = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.42, metalness: 0.05 });
  material.userData.grain = 0.15;
  const group = new THREE.Group();
  for (const s of [0, Math.PI]) {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.95, 0.27)
        .rotateY(Math.PI / 2)
        .translate(e, 0, 0)
        .rotateX(s ? 0.13 : -0.13)
        .rotateY(s),
      material,
    );
    mesh.castShadow = !s;
    group.add(mesh);
  }
  group.position.set(x, y, z);
  group.rotation.y = -heading;
  return group;
}
export interface Built {
  group: THREE.Group;
  walls: Heap;
  grilles: Heap;
  dirt: Heap;
  obstacles: [V2, V2][];
  /** What is too low to stop anyone: the ground simply rises there. */
  steps: Step[];
  discs: [number, number, number][];
  deck: ((x: number, z: number) => number) | null;
  bridge: [V2, V2][];
  /** Gates that open by themselves. */
  doors: Door[];
  /** Outline walked across, landings included: walls are open there. */
  passage: V2[];
  lamps: { x: number; z: number; r: number; h: number }[];
}
export function buildStructures(structures: Structures, supports: Support[], rawGround: Ground): Built {
  const group = new THREE.Group();
  const walls = new Heap(2, 4);
  const grilles = new Heap(4, 4);
  const dirt = new Heap(3, 4);
  const metal: Part[] = [];
  const mat: Part[] = [];
  const glass: Part[] = [];
  const obstacles: [V2, V2][] = [];
  const steps: Step[] = [];
  const discs: [number, number, number][] = [];
  const lamps: Built["lamps"] = [];
  let deck: Built["deck"] = null;
  const bridge: [V2, V2][] = [];
  const passage: V2[] = [];
  const follow = (l: V2[]) => {
    for (let i = 1; i < l.length; i++) obstacles.push([l[i - 1], l[i]]);
  };
  const pose = (geometry: THREE.BufferGeometry, material: THREE.Material, name: string, shadow = true) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };

  // Retaining walls: facing on the low side, coping, guard rail
  for (const s of supports) {
    const c = s.side;
    const o = oct(hexa(s.tint), MAT[s.mat] ?? WALL.stone);
    const by = s.keep === "parapet";
    const q = s.p.map(([x, z, h, b]) => [x, z, b - 0.4, h + (by ? 0.02 : 0.04)]);
    const v = (e: number) => e * c;
    const [a, b] = [v(-0.34), v(0)].sort((x, y) => x - y);
    ribbon(
      walls,
      q,
      a,
      b,
      o,
      true,
      s.p.map((p) => p[3]),
    );
    const co = q.map(([x, z, , h]) => [x, z, h - 0.02, h + (by ? 0.95 : 0.1)]);
    const [d, e] = [v(-0.38), v(0.05)].sort((x, y) => x - y);
    if (!s.gate || by) ribbon(walls, co, d, e, oct(by ? 0xb7b2a8 : 0xa8a297, WALL.concrete));
    if (s.keep === "rails")
      enclosure(
        grilles,
        co.map(([x, z, , h]) => [x, z, h]),
        1.02,
        6,
        0x23282b,
        v(-0.17),
      );
    follow(s.p.map((p) => [p[0], p[1]] as V2));
    let u = 0;
    for (let i = 2; i < q.length; i += 2) {
      const A = q[i - 2];
      const B = q[i];
      const L = Math.hypot(B[0] - A[0], B[1] - A[1]);
      const nx = ((B[1] - A[1]) / L) * c;
      const nz = (-(B[0] - A[0]) / L) * c;
      const H = Math.min(3, B[3] - s.p[i][3]);
      if (H > 0.8) {
        const P = (r: number[], y: number) => [r[0] + nx * 0.008, y, r[1] + nz * 0.008];
        face3(dirt, [P(A, A[3] - H), P(B, B[3] - H), P(B, B[3]), P(A, A[3])], [nx, 0, nz], u, u + L, H, 0.42);
      }
      u += L;
    }
    if (s.gate) {
      const A = s.p[0];
      const B = s.p[s.p.length - 1];
      const L = Math.hypot(B[0] - A[0], B[1] - A[1]);
      const ux = (B[0] - A[0]) / L;
      const uz = (B[1] - A[1]) / L;
      const nx = uz * c;
      const nz = -ux * c;
      const y0 = Math.min(A[3], B[3]) - 0.1;
      const y1 = Math.min(A[2], B[2]) - 1.05;
      const P = (t: number, y: number, e: number) => [A[0] + ux * t + nx * e, y, A[1] + uz * t + nz * e];
      walls.quad(
        c > 0
          ? [P(L - 0.5, y0, 0.03), P(0.5, y0, 0.03), P(0.5, y1, 0.03), P(L - 0.5, y1, 0.03)]
          : [P(0.5, y0, 0.03), P(L - 0.5, y0, 0.03), P(L - 0.5, y1, 0.03), P(0.5, y1, 0.03)],
        [nx, 0, nz],
        [
          [0, 9],
          [1, 9],
          [1, 9.1],
          [0, 9.1],
        ],
        oct(0x141414, WALL.concrete),
      );
    }
  }

  if (structures.lock) lock(structures.lock);
  if (structures.barge) barge(structures.barge);
  if (structures.footbridge) footbridge(structures.footbridge);

  // Low walls, fences, hedges
  const long = (l: V2[], stride = 2) => end(l, stride).map(([x, z]) => [x, z, rawGround(x, z)]);
  for (const m of structures.walls ?? []) {
    const q = long(m.pts);
    const o = oct(hexa(m.tint), MAT[m.mat] ?? WALL.concrete);
    ribbon(
      walls,
      q.map(([x, z, y]) => [x, z, y - 0.4, y + m.h]),
      -m.ep / 2,
      m.ep / 2,
      o,
      true,
      q.map((p) => p[2]),
    );
    if (m.coping)
      ribbon(
        walls,
        q.map(([x, z, y]) => [x, z, y + m.h - 0.01, y + m.h + 0.09]),
        -m.ep / 2 - 0.05,
        m.ep / 2 + 0.05,
        oct(hexa(m.coping), WALL.concrete),
        true,
        q.map((p) => p[2]),
      );
    if (m.wireFence) {
      enclosure(
        grilles,
        q.map(([x, z, y]) => [x, z, y + m.h]),
        m.wireFence,
        4,
        0x4f7a63,
      );
      for (const [x, z] of end(m.pts, 2.5)) metal.push([cylinder(0.022, 0.022, m.wireFence + 0.05, x, rawGround(x, z) + m.h, z, 6), 0x5b8a70]);
    }
    if (m.h > CLIMB || m.wireFence) follow(m.pts);
    else for (let i = 1; i < m.pts.length; i++) steps.push({ a: m.pts[i - 1], b: m.pts[i], half: m.ep / 2, h: m.h });
  }
  const doors: Door[] = [...(structures.doors ?? [])];
  for (const g of structures.gates ?? []) {
    const L = Math.hypot(g.a[0] - g.de[0], g.a[1] - g.de[1]);
    const P = (t: number): V2 => [g.de[0] + ((g.a[0] - g.de[0]) * t) / L, g.de[1] + ((g.a[1] - g.de[1]) * t) / L];
    const bottom = Math.max(...[0, 0.5, 1].map((k) => rawGround(...P(L * k))));
    for (const [t0, t1, mat, tint] of g.solids) {
      const q = [t0, (t0 + t1) / 2, t1].map(P);
      ribbon(
        walls,
        q.map(([x, z]) => [x, z, bottom - 0.5, bottom + g.h]),
        -0.15,
        0.15,
        oct(hexa(tint), MAT[mat] ?? WALL.concrete),
        true,
        q.map(() => bottom),
      );
      ribbon(
        walls,
        q.map(([x, z]) => [x, z, bottom + g.h - 0.16, bottom + g.h]),
        -0.2,
        0.2,
        oct(0x8f8a80, WALL.concrete),
        true,
        q.map(() => bottom),
      );
    }
    for (const [t0, t1, tint] of g.doors) doors.push({ a: P(t0), b: P(t1), h: g.h, iron: g.iron, tint: hexa(tint), move: "swing", y: bottom });
    // Ironwork on the walls only: each gate carries its own.
    for (const [t0, t1] of g.solids) {
      enclosure(
        grilles,
        [t0, (t0 + t1) / 2, t1].map((t) => [...P(t), bottom + g.h]),
        g.iron,
        g.piers ? 1 : 7,
        hexa(g.bars ?? "#20241f"),
      );
      follow([P(t0), P(t1)]);
      const { piers } = g;
      if (!piers) continue;
      const n = Math.max(1, Math.round((t1 - t0) / piers.stride));
      const heading = Math.atan2(g.a[1] - g.de[1], g.a[0] - g.de[0]);
      const [ux, uz] = [Math.cos(heading) * 0.2, Math.sin(heading) * 0.2];
      for (let k = 0; k <= n; k++) {
        const [x, z] = P(t0 + ((t1 - t0) * k) / n);
        const foot = (top: number) => [-1, 1].map((e) => [x + ux * e, z + uz * e, bottom - 0.3, bottom + top]);
        ribbon(walls, foot(piers.h), -0.2, 0.2, oct(hexa(piers.tint), WALL.brick), true, [bottom, bottom]);
        ribbon(
          walls,
          [-1, 1].map((e) => [x + ux * e * 1.25, z + uz * e * 1.25, bottom + piers.h, bottom + piers.h + 0.09]),
          -0.25,
          0.25,
          oct(0xb7ada0, WALL.concrete),
          true,
          [bottom, bottom],
        );
      }
    }
  }
  // "Reed" railing of the lock keepers: round stems with a bulging head, of uneven heights, held by a rail and flat posts; a gate where the stems lie down in a sheaf
  {
    const stems: THREE.Matrix4[] = [];
    const heads: THREE.Matrix4[] = [];
    const matrix = new THREE.Matrix4();
    const matrix2 = new THREE.Matrix4();
    const random = rand(4711);
    const green = 0x7fae90;
    const smoothed = (a: V2, b: V2, y0: number, y1: number, h: number, e: number, c: number) => {
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const geometry = new THREE.BoxGeometry(L, h, e);
      geometry.applyMatrix4(matrix2.makeRotationZ(Math.atan2(y1 - y0, L)));
      geometry.rotateY(-Math.atan2(b[1] - a[1], b[0] - a[0])).translate((a[0] + b[0]) / 2, (y0 + y1) / 2, (a[1] + b[1]) / 2);
      metal.push([geometry, c]);
    };
    const stem = (x: number, z: number, h: number, dx: number, dz: number, head: boolean) => {
      const y = rawGround(x, z) + 0.03;
      const e = new THREE.Euler(dz, random() * 3, -dx, "YXZ");
      matrix.compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(dz, 0, -dx)), new THREE.Vector3(1, h, 1));
      stems.push(matrix.clone());
      if (head) {
        matrix.compose(
          new THREE.Vector3(x + Math.sin(dx) * h, y + h, z + Math.sin(dz) * h),
          new THREE.Quaternion().setFromEuler(e),
          new THREE.Vector3(1, 0.86 + 0.34 * random(), 1),
        );
        heads.push(matrix.clone());
      }
    };
    for (const g of structures.grilles ?? []) {
      if (g.type !== "palissade" && g.type !== "sheaf") continue;
      let s = 0;
      let p0: V2 | null = null;
      const sheaf = g.type === "sheaf";
      const stride = sheaf ? 0.085 : 0.148;
      for (const [x, z] of end(g.pts, stride)) {
        const p: V2 = [x, z];
        if (p0) s += Math.hypot(x - p0[0], z - p0[1]);
        const d = p0 ? Math.atan2(z - p0[1], x - p0[0]) : 0;
        p0 = p;
        const t = Math.min(1, Math.max(0, (s - 0.9) / 1.5));
        const wave = sheaf ? 0.9 * (1 - t * t * (3 - 2 * t)) : 0;
        const l = (random() - 0.5) * (sheaf ? (wave > 0.05 ? 0.34 : 0.01) : 0.075);
        const h = sheaf ? g.h + wave * 0.7 + (wave > 0.05 ? random() * 0.14 : 0) : g.h * (0.79 + 0.23 * random());
        stem(x, z, h, Math.cos(d) * l, Math.sin(d) * l, !sheaf || wave > 0.05);
      }
      const lp = end(g.pts, sheaf ? 2.6 : 3.6);
      lp.forEach(([x, z], i) => {
        const y = rawGround(x, z);
        metal.push([box(0.13, sheaf ? 1.7 : 1.24, 0.13, x, y + (sheaf ? 0.85 : 0.62), z), 0x6fa081]);
        if (!i) return;
        const a = lp[i - 1] as V2;
        const ya = rawGround(...a);
        const ht = sheaf ? 0.52 : 1.12;
        smoothed(a, [x, z], ya + ht, y + ht, 0.045, 0.014, green);
        smoothed(
          a,
          [x, z],
          ya + (sheaf ? 0.2 : 0.16),
          y + (sheaf ? 0.2 : 0.16),
          sheaf ? 0.26 : 0.045,
          sheaf ? 0.03 : 0.014,
          sheaf ? 0x93c3a2 : green,
        );
      });
      if (sheaf) {
        const [a, b] = [g.pts[0], g.pts[g.pts.length - 1]];
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const c = -Math.atan2(b[1] - a[1], b[0] - a[0]);
        const en = (t: number): V2 => [a[0] + ((b[0] - a[0]) * t) / L, a[1] + ((b[1] - a[1]) * t) / L];
        for (const [t, y, w, h, k] of [
          [2.1, 1.62, 0.47, 0.75, 0xe9e8e4],
          [2.15, 0.93, 0.75, 0.58, 0xa9b1ae],
        ] as const)
          for (const f of [-1, 1]) {
            const q = en(t);
            const n = [Math.sin(-c) * 0.03 * f, Math.cos(c) * -0.03 * f];
            metal.push([new THREE.BoxGeometry(w, h, 0.012).rotateY(c).translate(q[0] + n[0], rawGround(...q) + y, q[1] + n[1]), k]);
          }
      }
      follow(g.pts);
    }
    if (stems.length) {
      const material = applyLighting(new THREE.MeshStandardMaterial({ color: green, roughness: 0.5, metalness: 0.2 }));
      const geometry = new THREE.CylinderGeometry(0.0105, 0.0125, 1, 6, 1, true).translate(0, 0.5, 0);
      const gH = new THREE.CapsuleGeometry(0.027, 0.15, 2, 8).scale(1, 1, 0.72);
      for (const [f, l] of [
        [geometry, stems],
        [gH, heads],
      ] as const) {
        const instances = new THREE.InstancedMesh(f, material, l.length);
        l.forEach((matrix, i) => {
          instances.setMatrixAt(i, matrix);
        });
        instances.castShadow = instances.receiveShadow = true;
        instances.name = "structures-reeds";
        instances.computeBoundingSphere();
        group.add(instances);
      }
    }
  }
  for (const f of structures.fountains ?? []) {
    const y = rawGround(...f.p);
    mat.push(
      ...place(
        [
          [box(f.l, f.h, f.l, 0, f.h / 2, 0), 0x96948e],
          [box(f.l + 0.012, 0.05, f.l + 0.012, 0, f.h - 0.02, 0), 0x86847e],
          [box(f.l + 0.16, 0.05, f.l + 0.16, 0, 0.01, 0), 0x8d877b],
        ],
        f.p[0],
        y,
        f.p[1],
        f.heading,
      ),
    );
    metal.push(
      ...place(
        [
          [box(0.05, 0.05, 0.05, f.l / 2 + 0.02, f.h - 0.16, 0), 0x8b8e90],
          [cylinder(0.012, 0.012, 0.05, f.l / 2 + 0.05, f.h - 0.22, 0, 8), 0x8b8e90],
        ],
        f.p[0],
        y,
        f.p[1],
        f.heading,
      ),
    );
    discs.push([...f.p, 0.22]);
  }
  for (const b of structures.markers ?? []) {
    const y = rawGround(...b.p);
    if (b.yellow)
      mat.push(
        [box(0.2, 0.52, 0.2, b.p[0], y + 0.26, b.p[1]), 0xb98a1c],
        [new THREE.CylinderGeometry(0.02, 0.145, 0.08, 4).rotateY(0.785).translate(b.p[0], y + 0.56, b.p[1]), 0xc0932a],
      );
    else
      mat.push(
        [cylinder(0.15, 0.17, 0.3, b.p[0], y, b.p[1], 14), 0x8b8f92],
        [new THREE.CylinderGeometry(0.15, 0.23, 0.2, 6).translate(b.p[0], y + 0.4, b.p[1]), 0xc6c9cc],
      );
    discs.push([...b.p, 0.2]);
  }
  for (const g of structures.grilles ?? []) {
    if (g.type === "palissade" || g.type === "sheaf") continue;
    const q = long(g.pts);
    if (g.trellis) {
      guardRail(metal, g.pts, g.h, g.trellis, g.foot ?? 0, hexa(g.tint ?? "#1d2022"), rawGround);
      enclosure(
        grilles,
        q.map(([x, z, y]) => [x, z, y + (g.foot ?? 0) + 0.09]),
        g.trellis,
        4,
        0x26292b,
      );
      follow(g.pts);
      continue;
    }
    enclosure(
      grilles,
      q,
      g.h,
      g.type === "slatFence" ? 5 : g.type === "wireFence" ? 4 : g.type === "barreaux" ? 1 : 6,
      g.tint ? hexa(g.tint) : 0x6b5236,
    );
    if (g.type === "barreaux")
      for (const [x, z] of end(g.pts, 1.9)) metal.push([box(0.05, g.h + 0.04, 0.05, x, rawGround(x, z) + g.h / 2, z), hexa(g.tint ?? "#9a9f9e")]);
    follow(g.pts);
  }
  const paling = (h: { pts: V2[]; l: number; slatFence?: number }) => {
    follow(h.pts);
    if (h.slatFence)
      for (const e of [h.l / 2 + 0.16, -h.l / 2 - 0.16])
        enclosure(
          grilles,
          end(h.pts, 2).map(([x, z]) => [x, z, rawGround(x, z)]),
          h.slatFence,
          5,
          0x7a5c3c,
          e,
        );
  };
  for (const m of structures.flowerBeds ?? []) if (!m.top && m.h[0] > 0.5) follow([...m.poly, m.poly[0]]);
  for (const h of structures.hedges ?? []) if (h.type === "shrubs") paling(h); // the shrubs themselves are planted with the LiDAR bushes
  for (const type of ["thuja", "boxwood"]) {
    const l = (structures.hedges ?? []).filter((h) => h.type === type || (type === "thuja" && h.type === "thuyas"));
    if (!l.length) continue;
    const geometry = hedges(l.map((h) => ({ q: end(h.pts, 1.2).map(([x, z]) => [x, z, rawGround(x, z)]), l: h.l, h: h.h, bottom: h.bottom })));
    const mesh = pose(geometry, hedgeMaterial(type), "hedges");
    mesh.receiveShadow = true;
    for (const h of l) paling(h);
  }
  // Red and white concrete posts at the edge of the quay
  {
    let k = 0;
    for (const b of structures.blocs ?? []) {
      const P: Pose[] = [];
      const [bl, bh, bw] = b.dim ?? [1.24, 0.32, 0.36];
      const L = Math.hypot(b.a[0] - b.de[0], b.a[1] - b.de[1]);
      const n = Math.max(1, Math.round(L / b.stride));
      const heading = Math.atan2(b.a[1] - b.de[1], b.a[0] - b.de[0]);
      for (let i = 0; i <= n; i++) {
        const x = b.de[0] + ((b.a[0] - b.de[0]) * i) / n;
        const z = b.de[1] + ((b.a[1] - b.de[1]) * i) / n;
        const j = Math.sin(k++ * 12.9) * 0.5;
        P.push({ x, y: rawGround(x, z), z, heading: heading + j * 0.09, tilt: j * 0.05 });
        for (const e of bl > 1.4 ? [-0.5, 0, 0.5] : [0]) discs.push([x + Math.cos(heading) * e, z + Math.sin(heading) * e, 0.45]);
      }
      if (P.length) {
        const c = bl * 0.08;
        group.add(repeat(parts([[new RoundedBoxGeometry(bl, bh, bw, 3, 0.028).translate(0, bh / 2 - 0.02, 0), 0xffffff]]), blockMaterial(c), P));
      }
    }
  }
  // Mooring posts of the quay, pale green
  for (const [x, z] of structures.moorings ?? []) {
    const y = rawGround(x, z);
    metal.push(
      [cylinder(0.055, 0.045, 0.2, x, y, z, 14), 0x9dbcaa],
      [new THREE.CylinderGeometry(0.095, 0.075, 0.05, 16).translate(x, y + 0.22, z), 0x9dbcaa],
      [cylinder(0.12, 0.12, 0.015, x, y, z, 16), 0x8fae9d],
    );
    discs.push([x, z, 0.2]);
  }
  // Hand-surveyed signs
  if (structures.signals?.length) {
    group.add(
      erect(
        structures.signals.map((s) => ({
          p: s.p,
          y: rawGround(...s.p),
          heading: s.heading,
          bottom: s.bottom,
          r: s.r,
          l: s.l.map((n) => ({ n, heading: s.heading })),
        })),
        applyLighting(new THREE.MeshStandardMaterial({ color: 0x23272a, roughness: 0.5, metalness: 0.4 })),
      ),
    );
    for (const s of structures.signals) {
      const y = rawGround(...s.p) + (s.bottom ?? 2.3);
      discs.push([...s.p, 0.08]);
      if (s.plate) group.add(rosettePlate(s.plate, s.lines ?? [], s.p[0], y - 0.19, s.p[1], s.heading, (s.r ?? 0.03) + 0.022));
    }
  }
  const tubes: Part[] = [];
  for (const p of structures.posts ?? []) {
    const [x, z] = p.p;
    const y = rawGround(x, z);
    discs.push([x, z, 0.2]);
    lamps.push({ x, z, r: 11, h: 7 });
    if (p.type === "colonne") {
      metal.push(
        [cylinder(0.125, 0.125, 4.55, x, y, z, 24), 0x24282b],
        [cylinder(0.19, 0.19, 0.03, x, y, z, 24), 0x202426],
        [cylinder(0.128, 0.128, 0.04, x, y + 6.2, z, 24), 0x8b9092],
      );
      tubes.push([
        cylinder(0.12, 0.12, 1.65, x, y + 4.55, z, 24),
        0xe6e8e2,
      ]); /* surveyed on the photo of the square: black 4.55 m shaft, 1.65 m luminous head */
    } else if (p.type === "concrete") {
      mat.push(...place(concreteMast(), x, y, z, 1.05));
    } else {
      metal.push(
        ...place(
          [
            [cylinder(0.055, 0.038, 4.5, 0, 0, 0, 10), 0x6b957c],
            [cylinder(0.08, 0.075, 0.85, 0, 0, 0, 10), 0x6b957c],
            [new THREE.SphereGeometry(0.42, 22, 7, 0, 6.283, 0, 1.45).scale(1, 0.34, 1).translate(0, 4.66, 0), 0x33463c],
            [new THREE.CylinderGeometry(0.4, 0.4, 0.045, 22).translate(0, 4.69, 0), 0x2f4037],
            [new THREE.CylinderGeometry(0.36, 0.09, 0.17, 18).translate(0, 4.59, 0), 0xd9d2bd],
          ],
          x,
          y,
          z,
        ),
      );
    }
  }

  if (tubes.length) {
    const material = applyLighting(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, emissive: 0xffe9c8, emissiveIntensity: 0 }));
    const mesh = pose(parts(tubes), material, "structures-luminous");
    mesh.onBeforeRender = () => {
      material.emissiveIntensity = shared.night.value > 0.3 ? shared.night.value * 9 : 0;
    };
  }
  if (metal.length)
    pose(parts(metal), applyLighting(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.25 })), "structures-metal");
  if (mat.length) pose(parts(mat), applyLighting(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86 })), "structures-mats");
  if (glass.length)
    pose(parts(glass), applyLighting(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.06, metalness: 0.1 })), "structures-glass");
  return { group, walls, grilles, dirt, obstacles, steps, discs, deck, bridge, passage, lamps, doors };

  function face3(T: Heap, P: number[][], N: number[], u0: number, u1: number, H: number, f: number) {
    const uv = [
      [0, 0, u0],
      [1, 0, u1],
      [1, 1, u1],
      [0, 1, u0],
    ];
    face(T, P, N, uv, [f * 255, Math.min(255, H * 60), 40 + ((u0 * 37) % 200), 255]);
  }

  /** Central lock wall, mitre gates, control room, railings, masts and gantry of the upper basin. */
  function lock(e: NonNullable<Structures["lock"]>) {
    const y = e.trim;
    const shape = e.pier.map((p) => new THREE.Vector2(p[0], p[1]));
    const o = oct(0xbdb5a6, WALL.concrete);
    for (const t of THREE.ShapeUtils.triangulateShape(shape, [])) {
      const [a, b, c] = t.map((k) => shape[k]);
      const s = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x) > 0 ? [a, c, b] : [a, b, c];
      const n = walls.nb;
      for (const p of s) {
        walls.p.push(p.x, y, p.y);
        walls.n.push(0, 127, 0);
        walls.g.push(p.x, p.y);
        walls.o.push(...o);
      }
      walls.i.push(n, n + 1, n + 2);
    }
    // Inspection hatches and gratings
    for (const [x, z] of e.hatches) {
      metal.push(
        [
          box(1.55, 0.03, 1.5)
            .rotateY(1.1)
            .translate(x, y + 0.012, z),
          0x3a3d3b,
        ],
        [
          box(1.7, 0.02, 1.65)
            .rotateY(1.1)
            .translate(x, y + 0.008, z),
          0x86857c,
        ],
      );
    }
    const smoothed = (l: V2[], c = 0xb9bdbc, h = 1.05) => {
      const p = end(l, 1.6);
      for (const [x, z] of p) metal.push([cylinder(0.024, 0.024, h, x, y, z, 6), c]);
      for (let i = 1; i < l.length; i++)
        for (const k of [h, h * 0.55]) metal.push([bar([l[i - 1][0], y + k, l[i - 1][1]], [l[i][0], y + k, l[i][1]], 0.021), c]);
    };
    for (const r of e.railings) smoothed(r, 0x6d7a72);
    for (const [x, z] of e.utilityBoxes) {
      metal.push(
        [
          box(0.62, 1.35, 1.0)
            .rotateY(0.5)
            .translate(x, y + 0.72, z),
          0x86ad93,
        ],
        [
          box(0.68, 0.06, 1.06)
            .rotateY(0.5)
            .translate(x, y + 1.42, z),
          0x6f967d,
        ],
        [
          box(0.7, 0.1, 1.08)
            .rotateY(0.5)
            .translate(x, y + 0.05, z),
          0x9a968c,
        ],
      );
      discs.push([x, z, 0.6]);
    }
    for (const [x, z] of e.mats) metal.push([cylinder(0.07, 0.045, 7.2, x, y, z, 10), 0xa9adab], [box(0.2, 0.14, 0.12, x, y + 6.9, z), 0x33373a]);
    for (const [x, z] of e.lamps) {
      metal.push(...place(gull(), x, y, z, 2.05));
      lamps.push({ x, z, r: 12, h: 8 });
    }
    // Mooring bollards along the lock wall
    if (e.markers)
      for (let i = 0; i < e.markers.num; i++) {
        const k = 0.06 + (i * 0.945) / e.markers.num;
        const A = e.markers.de;
        const B = e.markers.a;
        const x = A[0] + (B[0] - A[0]) * k + (i % 2 ? 1.5 : -1.2);
        const z = A[1] + (B[1] - A[1]) * k;
        metal.push([cylinder(0.12, 0.1, 0.34, x, y, z, 12), 0x2f3331], [cylinder(0.17, 0.17, 0.07, x, y + 0.32, z, 12), 0x2f3331]);
      }
    // Gates: two leaves pointing upstream (south), edged with steel, with a service walkway
    const door = (g: V2[], bottom: number, isOpen = false) => {
      const [a, b] = g;
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const L = Math.hypot(dx, dz);
      const n = [dz / L, -dx / L];
      const s = n[1] > 0 ? 1 : -1;
      const m: V2 = [(a[0] + b[0]) / 2 + n[0] * s * L * 0.16, (a[1] + b[1]) / 2 + n[1] * s * L * 0.16];
      void isOpen;
      for (const [p, q] of [
        [a, m],
        [b, m],
      ]) {
        const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
        const heading = Math.atan2(q[1] - p[1], q[0] - p[0]);
        const H = y + 0.12 - bottom;
        const v: Part[] = [
          [box(l, H, 0.16, l / 2, H / 2, 0), 0x5d4a3d],
          [box(0.3, H + 0.05, 0.42, 0.12, H / 2, 0), 0x3f3a35],
          [box(0.26, H + 0.05, 0.38, l - 0.1, H / 2, 0), 0x3f3a35],
        ];
        for (let k = 0; k <= 5; k++) v.push([box(l, 0.16, 0.36, l / 2, 0.1 + ((H - 0.2) * k) / 5, 0), 0x4a4039]);
        for (let k = 1; k < 4; k++) v.push([box(0.1, H, 0.3, (l * k) / 4, H / 2, 0), 0x4a4039]);
        v.push([box(l, 0.06, 0.85, l / 2, H + 0.03, 0), 0x8f938f]);
        for (const w of [-0.4, 0.4]) {
          for (let k = 0; k <= 3; k++) v.push([cylinder(0.02, 0.02, 1.02, 0.15 + ((l - 0.3) * k) / 3, H + 0.05, w, 6), 0xc9ccca]);
          for (const h of [1.05, 0.55]) v.push([box(l, 0.035, 0.035, l / 2, H + h, w), 0xc9ccca]);
        }
        metal.push(...place(v, p[0], bottom, p[1], heading));
      }
    };
    door(e.largeLock.aval, e.aval - 0.6);
    door(e.largeLock.upstream, e.upstream - 1.4);
    door(e.smallLock.upstream, e.upstream - 1.4);
    cabin(e.cabin.p[0], y, e.cabin.p[1], e.cabin.heading);
    discs.push([e.cabin.p[0], e.cabin.p[1], 2.4]);
    // Green gantry and caged ladder at the nose of the lock wall
    {
      const [a, b, c] = e.guide;
      const green = 0x7c9c86;
      const grey = 0xb7bbb9;
      for (const [x, z] of [a, b])
        for (const w of [-0.45, 0.45]) metal.push([cylinder(0.1, 0.1, y + 1.3 - e.aval + 0.8, x + w, e.aval - 0.8, z + w * 0.5, 10), green]);
      for (const w of [-0.45, 0.45])
        for (const h of [0.95, 0.1]) metal.push([bar([a[0] + w, y + h, a[1] + w * 0.5], [c[0] + w, y + h, c[1] + w * 0.5], 0.07, 8), green]);
      metal.push(
        [box(1.5, 0.12, 0.2, a[0], y + 1.25, a[1]), grey],
        [box(0.55, 0.5, 0.2, a[0], y + 1.75, a[1]), 0x44494a],
        [cylinder(0.03, 0.03, 4.2, a[0] + 0.4, y + 1.2, a[1], 6), grey],
      );
      for (let k = 0; k < 8; k++) {
        const geometry = new THREE.TorusGeometry(0.36, 0.018, 4, 14, 4.4)
          .rotateX(Math.PI / 2)
          .rotateY(-0.8)
          .translate(b[0] - 0.9, e.aval + 0.9 + k * 0.62, b[1] + 0.4);
        metal.push([geometry, grey]);
      }
      for (let k = 0; k < 4; k++)
        metal.push([
          cylinder(0.014, 0.014, 4.4, b[0] - 0.9 + Math.cos(k * 1.4 + 0.4) * 0.36, e.aval + 0.9, b[1] + 0.4 + Math.sin(k * 1.4 + 0.4) * 0.36, 5),
          grey,
        ]);
    }
    follow([...e.pier, e.pier[0]]);
  }
  /** Street lamp with two raised arms, like a gull's wing. */
  function gull(): Part[] {
    const c = 0x9fa4a4;
    const l: Part[] = [[cylinder(0.1, 0.06, 7.1, 0, 0, 0, 12), c]];
    for (const s of [-1, 1]) {
      const f = (t: number): number[] => [s * 2.35 * t, 7 - 0.28 * Math.sin(Math.min(1, t * 2.2) * Math.PI) * (t < 0.45 ? 1 : 0.6) + 1.15 * t * t, 0];
      for (let k = 0; k < 7; k++) l.push([bar(f(k / 7), f((k + 1) / 7), 0.045 - 0.002 * k, 8), c]);
      const e = f(1);
      l.push([new THREE.SphereGeometry(0.2, 12, 8).scale(1.7, 0.42, 0.8).translate(e[0] + s * 0.24, e[1], 0), 0x84898a]);
    }
    return l;
  }
  /** Square concrete mast, red and white rings, two floodlights. */
  function concreteMast(): Part[] {
    const l: Part[] = [[new THREE.CylinderGeometry(0.1, 0.17, 9, 4).rotateY(Math.PI / 4).translate(0, 4.5, 0), 0xb4b1a8]];
    for (let k = 0; k < 9; k++)
      l.push([
        new THREE.CylinderGeometry(0.1484 - k * 0.00144, 0.1498 - k * 0.00144, 0.185, 4).rotateY(Math.PI / 4).translate(0, 3.15 + k * 0.185, 0),
        k % 2 ? 0xe4e1d8 : 0xb0392c,
      ]);
    for (const s of [-1, 1]) l.push([box(0.75, 0.05, 0.05, s * 0.42, 8.9, 0), 0x8d9191], [box(0.62, 0.09, 0.26, s * 0.95, 8.94, 0), 0x6e7374]);
    return l;
  }

  /** Control room: narrow concrete base, cantilevered band, flaring turquoise glazing, overhanging roof. Sizes read on the photo of 15/04/2025. */
  function cabin(x: number, y: number, z: number, heading: number) {
    const beige = 0xb9ad98;
    const b: Part[] = [];
    const trunk = (l0: number, p0: number, l1: number, p1: number, y0: number, y1: number, dy = 0) => {
      const geometry = new THREE.BoxGeometry(1, 1, 1, 1, 1, 1);
      const p = geometry.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const h = p.getY(i) > 0;
        p.setXYZ(i, p.getX(i) * (h ? l1 : l0), h ? y1 : y0, p.getZ(i) * (h ? p1 : p0) + dy);
      }
      geometry.computeVertexNormals();
      return geometry;
    };
    b.push(
      [box(3.7, 2.35, 3.5, 0, 1.17, 0), beige],
      [trunk(5.6, 3.9, 6.5, 4.6, 2.3, 2.62), 0xa79c89],
      [trunk(6.5, 4.6, 6.5, 4.6, 2.62, 3.42), beige],
      [trunk(7.6, 5.7, 8.0, 6.0, 5.05, 5.2), 0x8d8b84],
      [trunk(8.0, 6.0, 7.9, 5.9, 5.2, 5.32), 0x6f7071],
      [box(0.95, 2.05, 0.06, -0.6, 1.04, 1.76), 0x55675e],
      [box(1.1, 0.7, 0.05, 0.9, 1.6, 1.76), 0x23292c],
      [box(0.05, 0.7, 1.1, 1.86, 1.6, 0), 0x23292c],
    );
    mat.push(...place(b, x, y, z, heading));
    const v: Part[] = [];
    const frame: Part[] = [];
    v.push([trunk(6.36, 4.46, 7.16, 5.26, 3.42, 5.05), 0x0f3a3f]);
    const side = (n: number, l0: number, l1: number, d0: number, d1: number, turn: number) => {
      for (let k = 0; k < n; k++) {
        const t0 = -0.5 + k / n;
        const t1 = -0.5 + (k + 1) / n;
        const bright = (k * 7 + n) % 5 < 2;
        const geometry = new THREE.BufferGeometry();
        const y0 = 3.44;
        const y1 = 5.04;
        const m = 0.03;
        geometry.setAttribute(
          "position",
          new THREE.Float32BufferAttribute(
            [t0 * l0 + m, y0, d0, t1 * l0 - m, y0, d0, t1 * l1 - m, y1, d1, t0 * l0 + m, y0, d0, t1 * l1 - m, y1, d1, t0 * l1 + m, y1, d1],
            3,
          ),
        );
        geometry.computeVertexNormals();
        v.push([geometry.rotateY(turn), bright ? 0x2f9aa0 : 0x12454c]);
        frame.push([bar([t0 * l0, y0, d0], [t0 * l1, y1, d1], 0.035, 5).rotateY(turn), 0xc3c6c2]);
      }
      frame.push([bar([0.5 * l0, 3.44, d0], [0.5 * l1, 5.04, d1], 0.035, 5).rotateY(turn), 0xc3c6c2]);
    };
    side(7, 6.36, 7.16, 2.26, 2.66, 0);
    side(7, 6.36, 7.16, 2.26, 2.66, Math.PI);
    side(5, 4.46, 5.26, 3.21, 3.61, Math.PI / 2);
    side(5, 4.46, 5.26, 3.21, 3.61, -Math.PI / 2);
    glass.push(...place(v, x, y, z, heading));
    metal.push(
      ...place(
        [...frame, [cylinder(0.03, 0.012, 2.6, -2.2, 5.3, 0.6, 6), 0x9a9e9c], [box(1.1, 0.5, 0.8, 1.2, 5.55, -0.5), 0x9da19f]],
        x,
        y,
        z,
        heading,
      ),
    );
  }

  /** Motor barge loaded with sand, stern to the north, heading up to Paris. Length, width, holds and colors read on the aerial photo; the rest is assumed, without a name or registration. */
  function barge(p: NonNullable<Structures["barge"]>) {
    const L = Math.hypot(p.bow[0] - p.stern[0], p.bow[1] - p.stern[1]);
    const heading = Math.atan2(p.bow[1] - p.stern[1], p.bow[0] - p.stern[0]);
    const W = p.l / 2;
    const water = p.water;
    const half = (t: number) =>
      t < 0.06 ? W * Math.sqrt(1 - ((0.06 - t) / 0.06) ** 2 * 0.72) : t > 0.915 ? W * Math.sqrt(Math.max(0.0004, 1 - ((t - 0.915) / 0.085) ** 2)) : W;
    const bridge = (t: number) => 1.02 + 0.55 * Math.max(0, (t - 0.86) / 0.14) ** 2 + 0.28 * Math.max(0, (0.09 - t) / 0.09) ** 2;
    const N = 44;
    const hull: number[] = [];
    const cc: number[] = [];
    const C = (h: number) => {
      const color = new THREE.Color(h);
      return [color.r, color.g, color.b];
    };
    const tri = (a: number[], b: number[], c: number[], k: number[]) => {
      hull.push(...a, ...b, ...c);
      for (let i = 0; i < 3; i++) cc.push(...k);
    };
    const quad = (a: number[], b: number[], c: number[], d: number[], k: number[]) => {
      tri(a, b, c, k);
      tri(a, c, d, k);
    };
    const stride = (i: number) => (i < 34 ? (i / 34) * 0.915 : 0.915 + 0.085 * Math.sin(((i - 34) / 10) * Math.PI * 0.5));
    for (let i = 0; i < N; i++) {
      const t0 = stride(i);
      const t1 = stride(i + 1);
      const x0 = t0 * L;
      const x1 = t1 * L;
      const a = half(t0);
      const b = half(t1);
      const h0 = bridge(t0);
      const h1 = bridge(t1);
      for (const s of [1, -1]) {
        const f = (x: number, y: number, w: number) => [x, y, w * s];
        const q = (A: number[], B: number[], D: number[], E: number[], k: number[]) => (s > 0 ? quad(A, B, D, E, k) : quad(B, A, E, D, k));
        q(f(x0, -0.7, a * 0.94), f(x1, -0.7, b * 0.94), f(x1, 0.28, b), f(x0, 0.28, a), C(0x2b2522));
        q(f(x0, 0.28, a), f(x1, 0.28, b), f(x1, h1 - 0.12, b), f(x0, h0 - 0.12, a), C(0x6e302a));
        q(
          f(x0, h0 - 0.12, a + 0.05),
          f(x1, h1 - 0.12, b + 0.05),
          f(x1, h1 + 0.1, b + 0.05),
          f(x0, h0 + 0.1, a + 0.05),
          C(t0 > 0.88 ? 0xd9d5cb : 0x3a3532),
        );
        q(f(x0, h0 + 0.1, a + 0.05), f(x1, h1 + 0.1, b + 0.05), f(x1, h1, b - 0.16), f(x0, h0, a - 0.16), C(0x5e2a25));
      }
      const k = C(t0 > 0.87 ? 0x8d3f36 : t0 < 0.05 ? 0x7a3a33 : 0x7d4038);
      quad([x0, h0, -a + 0.1], [x0, h0, a - 0.1], [x1, h1, b - 0.1], [x1, h1, -b + 0.1], k);
    }
    {
      const h0 = bridge(0);
      const a = half(0);
      quad([0, -0.7, -a], [0, -0.7, a], [0, h0, a], [0, h0, -a], C(0x5a2620));
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(hull, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(cc, 3));
    geometry.computeVertexNormals();
    geometry.rotateY(-heading).translate(p.stern[0], water, p.stern[1]);
    pose(
      geometry,
      applyLighting(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.15, side: THREE.DoubleSide })),
      "barge",
    );
    // Coamings of the two holds and piles of sand
    const v: Part[] = [];
    const sand: number[] = [];
    const cs: number[] = [];
    const random2 = random(5);
    const holds = [
      [12.8, 26.4],
      [32.2, 46.6],
    ];
    for (const [a, b] of holds) {
      const w = W - 0.75;
      const y = 1.02;
      for (const s of [-1, 1]) v.push([box(b - a, 0.72, 0.09, (a + b) / 2, y + 0.36, s * w), 0xb9b2a4]);
      for (const x of [a, b]) v.push([box(0.09, 0.72, 2 * w, x, y + 0.36, 0), 0xb9b2a4]);
      for (let x = a + 1.2; x < b; x += 1.9) for (const s of [-1, 1]) v.push([box(0.08, 0.6, 0.16, x, y + 0.32, s * (w + 0.08)), 0x98917f]);
      const nx = 26;
      const nz = 12;
      const H = (i: number, j: number) => {
        const u = i / nx;
        const q = j / nz;
        const e = Math.sin(Math.PI * Math.min(1, Math.max(0, u))) ** 0.5 * Math.sin(Math.PI * q) ** 0.75;
        return y + 0.34 + e * (1.05 + 0.22 * Math.sin(u * 17 + q * 3) + 0.12 * Math.sin(u * 41 + q * 9));
      };
      const S = (i: number, j: number) => [a + 0.06 + ((b - a - 0.12) * i) / nx, H(i, j), -w + 0.05 + ((2 * w - 0.1) * j) / nz];
      for (let i = 0; i < nx; i++)
        for (let j = 0; j < nz; j++) {
          const A = S(i, j);
          const B = S(i + 1, j);
          const D = S(i + 1, j + 1);
          const E = S(i, j + 1);
          sand.push(...A, ...E, ...D, ...A, ...D, ...B);
          const color = new THREE.Color(0xcdbb98).multiplyScalar(0.86 + 0.2 * random2());
          for (let q = 0; q < 6; q++) cs.push(color.r, color.g, color.b);
        }
    }
    const geometry2 = new THREE.BufferGeometry();
    geometry2.setAttribute("position", new THREE.Float32BufferAttribute(sand, 3));
    geometry2.setAttribute("color", new THREE.Float32BufferAttribute(cs, 3));
    geometry2.computeVertexNormals();
    geometry2.rotateY(-heading).translate(p.stern[0], water, p.stern[1]);
    pose(geometry2, applyLighting(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 })), "sand", false);
    // Quarters, wheelhouse, winch, bollards
    const white = 0xe6e3da;
    const d = 1.05;
    v.push(
      [box(8.6, 1.15, 4.9, 6.6, d + 0.57, 0), white],
      [box(8.9, 0.07, 5.2, 6.6, d + 1.18, 0), 0xcfccc2],
      [box(3, 2.05, 3.5, 8.6, d + 2.15, 0), white],
      [box(3.5, 0.08, 4.0, 8.6, d + 3.22, 0), 0xd8d4c9],
      [box(8.7, 0.14, 4.96, 6.6, d + 0.12, 0), 0x274a63],
      [cylinder(0.04, 0.02, 3.2, 7.4, d + 3.2, 0, 6), 0xd5d5d0],
      [box(1.1, 0.09, 0.16, 8.2, d + 3.55, 0), 0xd5d5d0],
      [box(1.5, 0.75, 1.4, 1.9, d + 0.4, 0.4), 0x4b5a55],
    );
    for (const [x, s] of [
      [1.4, 1],
      [1.4, -1],
      [28.6, 1],
      [28.6, -1],
      [48.6, 1],
      [48.6, -1],
    ])
      for (const e of [-0.2, 0.2]) v.push([cylinder(0.1, 0.09, 0.55, x + e, bridge(x / L) - 0.02, s * (half(x / L) - 0.6), 8), 0x23211f]);
    v.push(
      [box(1.1, 0.7, 1.6, 50.4, bridge(0.95) + 0.3, 0), 0x3f4b48],
      [new THREE.CylinderGeometry(0.34, 0.34, 1.2, 14).rotateX(Math.PI / 2).translate(50.4, bridge(0.95) + 0.75, 0), 0x2c2f2d],
      [new THREE.TorusGeometry(0.62, 0.13, 8, 20).rotateX(Math.PI / 2).translate(29.6, 1.2, 0.8), 0x2a2d30],
      [new THREE.TorusGeometry(0.42, 0.12, 8, 18).rotateX(Math.PI / 2).translate(29.6, 1.36, 0.8), 0x31353a],
      [box(0.8, 0.35, 2.2, 30.6, 1.2, -1), 0x8d8879],
    );
    metal.push(...place(v, p.stern[0], water, p.stern[1], heading));
    const vi: Part[] = [];
    for (const s of [-1, 1]) {
      vi.push([box(2.6, 0.95, 0.03, 8.6, d + 2.45, s * 1.76), 0x1a2528]);
      for (let k = 0; k < 4; k++) vi.push([box(0.8, 0.42, 0.03, 3.4 + k * 1.6, d + 0.72, s * 2.46), 0x1a2528]);
    }
    for (const x of [10.12, 7.08]) vi.push([box(0.03, 0.95, 3.0, x, d + 2.45, 0), 0x1a2528]);
    glass.push(...place(vi, p.stern[0], water, p.stern[1], heading));
  }

  /** Cable-stayed footbridge: wooden deck, white steel edges, tilted mast, cables. Plan and heights surveyed, underside assumed. */
  function footbridge(p: NonNullable<Structures["footbridge"]>) {
    const [a, b] = p.north;
    const [c, d] = p.south;
    const y = p.level;
    const N = 22;
    const m = (u: V2, v: V2, t: number): V2 => [u[0] + (v[0] - u[0]) * t, u[1] + (v[1] - u[1]) * t];
    const bulge = (t: number) => y + 0.16 * Math.sin(Math.PI * t);
    const pos: number[] = [];
    const uv: number[] = [];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    for (let i = 0; i < N; i++) {
      const t0 = i / N;
      const t1 = (i + 1) / N;
      const A = m(a, b, t0);
      const B = m(a, b, t1);
      const C = m(c, d, t0);
      const D = m(c, d, t1);
      const h0 = bulge(t0);
      const h1 = bulge(t1);
      pos.push(A[0], h0, A[1], C[0], h0, C[1], D[0], h1, D[1], A[0], h0, A[1], D[0], h1, D[1], B[0], h1, B[1]);
      const u0 = (t0 * L) / 2;
      const u1 = (t1 * L) / 2;
      uv.push(u0, 0, u0, 2, u1, 2, u0, 0, u1, 2, u1, 0);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    geometry.computeVertexNormals();
    const wood = drawing(2, 2, 256, (context, W, H) => {
      const random2 = random(9);
      const n = 14;
      for (let k = 0; k < n; k++) {
        const t = 96 + random2() * 46;
        context.fillStyle = `rgb(${t + 14},${t - 4},${t - 24})`;
        context.fillRect((k * W) / n, 0, W / n, H);
        for (let q = 0; q < 26; q++) {
          context.fillStyle = `rgba(${random2() > 0.5 ? "40,28,18" : "190,168,140"},${0.05 + random2() * 0.1})`;
          context.fillRect(((k + random2()) * W) / n, random2() * H, 1 + random2() * 2, 40 + random2() * 240);
        }
        context.fillStyle = "#1c1611";
        context.fillRect((k * W) / n, 0, 4, H);
      }
    });
    wood.wrapS = wood.wrapT = THREE.RepeatWrapping;
    pose(geometry, applyLighting(new THREE.MeshStandardMaterial({ map: wood, roughness: 0.82, side: THREE.DoubleSide })), "footbridge");
    const white = 0xe4e4de;
    const side = [
      [a, b, -1],
      [c, d, 1],
    ] as [V2, V2, number][];
    const q0 = (l: [V2, V2, number], t: number, e: number, h: number) => {
      const w = m(l[0], l[1], t);
      const dx = l[1][0] - l[0][0];
      const dz = l[1][1] - l[0][1];
      const k = Math.hypot(dx, dz);
      const s = l[2];
      return [w[0] + (-dz / k) * e * s, bulge(t) + h, w[1] + (dx / k) * e * s];
    };
    for (const l of side) {
      for (let i = 0; i < N; i++) {
        const A = q0(l, i / N, 0.06, -0.24);
        const B = q0(l, (i + 1) / N, 0.06, -0.24);
        const dx = B[0] - A[0];
        const dz = B[2] - A[2];
        const e = Math.hypot(dx, dz);
        metal.push([
          box(e + 0.02, 0.62, 0.14)
            .rotateY(-Math.atan2(dz, dx))
            .translate((A[0] + B[0]) / 2, (A[1] + B[1]) / 2, (A[2] + B[2]) / 2),
          white,
        ]);
      }
      const gc = Array.from({ length: N + 1 }, (_, i) => {
        const w = q0(l, i / N, -0.06, 0.06);
        return [w[0], w[2], w[1]];
      });
      enclosure(grilles, gc, 1.12, 1, 0xd6d8d4);
      for (let i = 0; i < N; i++)
        metal.push([bar([gc[i][0], gc[i][2] + 1.14, gc[i][1]], [gc[i + 1][0], gc[i + 1][2] + 1.14, gc[i + 1][1]], 0.032, 6), 0xc9ccca]);
      for (let i = 0; i <= N; i += 2) metal.push([cylinder(0.03, 0.03, 1.12, gc[i][0], gc[i][2], gc[i][1], 6), white]);
      bridge.push([l[0], l[1]]);
      // Brackets and anchor tube of the cables, one meter from the edge
      const an = Array.from({ length: p.anchors }, (_, k) => 0.16 + (0.62 * k) / (p.anchors - 1) + 0.06);
      const T = p.mat.head;
      an.forEach((t, k) => {
        const P = q0(l, t, 1.0, -0.2);
        metal.push([bar(q0(l, t, -0.1, -0.35), P, 0.06, 8), white]);
        if (k) metal.push([bar(q0(l, an[k - 1], 1.0, -0.2), P, 0.055, 8), white]);
        const s = 1 - 0.05 * (p.anchors - 1 - k);
        metal.push([
          bar(
            [P[0], P[1] + 0.05, P[2]],
            [p.mat.foot[0] + (T[0] - p.mat.foot[0]) * s, p.mat.foot[2] + (T[2] - p.mat.foot[2]) * s, p.mat.foot[1] + (T[1] - p.mat.foot[1]) * s],
            0.019,
            5,
          ),
          0xd9dcda,
        ]);
      });
    }
    const M = p.mat;
    const P0 = [M.foot[0], M.foot[2] - 0.3, M.foot[1]];
    const P1 = [M.head[0], M.head[2], M.head[1]];
    metal.push(
      [bar(P0, P1, 0.36, 16, 0.24), 0xecece6],
      [bar(P1, [P1[0] + 0.03, P1[1] + 0.35, P1[2] - 0.1], 0.26, 12, 0.06), 0xecece6],
      [cylinder(0.75, 0.75, 0.5, M.foot[0], M.foot[2] - 0.35, M.foot[1], 18), 0xa6a196],
    );
    for (const r of p.returns) {
      const yr = rawGround(r[0], r[1]);
      for (const e of [-0.35, 0.35]) metal.push([bar([r[0] + e, yr + 0.1, r[1]], [P1[0], P1[1] - 0.5, P1[2]], 0.022, 5), 0xd9dcda]);
      metal.push([box(1.3, 0.5, 0.7, r[0], yr + 0.15, r[1]), 0xa6a196]);
      discs.push([r[0], r[1], 0.8]);
    }
    const over = LANDING / L;
    passage.push(m(a, b, -over), m(a, b, 1 + over), m(c, d, 1 + over), m(c, d, -over));
    const inside = (x: number, z: number) => {
      let r = false;
      for (let i = 0, j = 3; i < 4; j = i++)
        if (
          passage[i][1] > z !== passage[j][1] > z &&
          x < ((passage[j][0] - passage[i][0]) * (z - passage[i][1])) / (passage[j][1] - passage[i][1]) + passage[i][0]
        )
          r = !r;
      return r;
    };
    const ux = (b[0] - a[0]) / L;
    const uz = (b[1] - a[1]) / L;
    // At each end, a landing joins the deck to the real ground: without it, the parapet of the quay would close the bridge.
    const middle = (t: number) => m(m(a, b, t), m(c, d, t), 0.5);
    const shore = [-over, 1 + over].map((t) => rawGround(...middle(t)));
    const height = (t: number) => (t < 0 ? y + ((shore[0] - y) * -t) / over : t > 1 ? y + ((shore[1] - y) * (t - 1)) / over : bulge(t));
    deck = (x, z) => (inside(x, z) ? height(Math.max(-over, Math.min(1 + over, ((x - a[0]) * ux + (z - a[1]) * uz) / L))) : NaN);
    for (const [t0, t1] of [
      [-over, 0],
      [1, 1 + over],
    ]) {
      const q = [t0, t1].map((t) => [...middle(t), height(t) - 0.6, height(t) + 0.005]);
      const half = Math.hypot(c[0] - a[0], c[1] - a[1]) / 2;
      ribbon(walls, q, -half, half, oct(0xa8a297, WALL.concrete));
    }
    discs.push([M.foot[0], M.foot[1], 0.5]);
  }
}
/** Body of the trimmed hedges: sides and top, in three increasingly open skins. */
function hedges(l: { q: number[][]; l: number; h: number; bottom: number }[]) {
  const pos: number[] = [];
  const normals: number[] = [];
  const uv: number[] = [];
  const skin: number[] = [];
  const ind: number[] = [];
  for (const h of l)
    for (let s = 0; s < 4; s++) {
      const e = [0, 0.03, 0.06, 0.095][s];
      const w = h.l / 2 + e;
      const on = tabs(h.q);
      const H = h.h + e * 0.7;
      let u = 0;
      const f = (P: number[][], N: number[], U: number[][]) => {
        const b = pos.length / 3;
        const a = P[0];
        const p = [0, 1, 2].map((k) => P[1][k] - a[k]);
        const q = [0, 1, 2].map((k) => P[2][k] - a[k]);
        const sg = (p[1] * q[2] - p[2] * q[1]) * N[0] + (p[2] * q[0] - p[0] * q[2]) * N[1] + (p[0] * q[1] - p[1] * q[0]) * N[2];
        for (let k = 0; k < 4; k++) {
          pos.push(...P[k]);
          normals.push(...N);
          uv.push(...U[k]);
          skin.push(s);
        }
        if (sg > 0) ind.push(b, b + 1, b + 2, b, b + 2, b + 3);
        else ind.push(b, b + 2, b + 1, b, b + 3, b + 2);
      };
      const P = (i: number, k: number, y: number) => [h.q[i][0] + on[i].n[0] * k, h.q[i][2] + y, h.q[i][1] + on[i].n[1] * k];
      for (let i = 1; i < h.q.length; i++) {
        const L = Math.hypot(h.q[i][0] - h.q[i - 1][0], h.q[i][1] - h.q[i - 1][1]);
        const d = on[i - 1].d2;
        const u1 = u + L;
        for (const k of [1, -1])
          f(
            [P(i - 1, w * k, h.bottom), P(i, w * k, h.bottom), P(i, w * k, H), P(i - 1, w * k, H)],
            [d[1] * k, 0, -d[0] * k],
            [
              [u, h.bottom],
              [u1, h.bottom],
              [u1, H],
              [u, H],
            ],
          );
        f(
          [P(i - 1, -w, H), P(i, -w, H), P(i, w, H), P(i - 1, w, H)],
          [0, 1, 0],
          [
            [u, 40],
            [u1, 40],
            [u1, 40 + 2 * w],
            [u, 40 + 2 * w],
          ],
        );
        u = u1;
      }
      for (const [i, k] of [
        [0, -1],
        [h.q.length - 1, 1],
      ]) {
        const d = on[i].d2;
        const D = (p: number[]) => [p[0] + d[0] * k * e, p[1], p[2] + d[1] * k * e];
        f(
          [D(P(i, -w, h.bottom)), D(P(i, w, h.bottom)), D(P(i, w, H)), D(P(i, -w, H))],
          [d[0] * k, 0, d[1] * k],
          [
            [-w, h.bottom],
            [w, h.bottom],
            [w, H],
            [-w, H],
          ],
        );
      }
    }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute("uvh", new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute("skin", new THREE.Float32BufferAttribute(skin, 1));
  geometry.setIndex(ind);
  return geometry;
}
