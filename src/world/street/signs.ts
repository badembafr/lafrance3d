import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { applyLighting } from "../../rendering/atmosphere.ts";
import type { V2 } from "../../shared/coordinates.ts";
import { cylinder, type Pose, parts, repeat, text } from "../helpers3d.ts";

/** French traffic signs, drawn after the decree of 24 November 1967. */
type Drawing = (context: CanvasRenderingContext2D, L: number) => void;
type Shape = "disc" | "square" | "triangle" | "octogone" | "band";
const BLUE = "#1449a0";
const RED = "#c1121f";
const BLACK = "#101112";
const WHITE = "#f7f7f4";
const backdrop = (context: CanvasRenderingContext2D, L: number, c: string) => {
  context.fillStyle = c;
  context.fillRect(0, 0, L, L);
};
const stroke = (context: CanvasRenderingContext2D, w: number, p: [number, number][], close = false) => {
  context.lineWidth = w;
  context.lineCap = context.lineJoin = "round";
  context.beginPath();
  p.forEach((q, i) => {
    i ? context.lineTo(q[0], q[1]) : context.moveTo(q[0], q[1]);
  });
  if (close) context.closePath();
  context.stroke();
};
const solid = (context: CanvasRenderingContext2D, p: [number, number][]) => {
  context.beginPath();
  p.forEach((q, i) => {
    i ? context.lineTo(q[0], q[1]) : context.moveTo(q[0], q[1]);
  });
  context.closePath();
  context.fill();
};
const circle = (context: CanvasRenderingContext2D, a: number, b: number, r: number, solid = true) => {
  context.beginPath();
  context.arc(a, b, r, 0, 7);
  solid ? context.fill() : context.stroke();
};
const rrect = (context: CanvasRenderingContext2D, a: number, b: number, l: number, h: number, r: number) => {
  context.beginPath();
  context.roundRect(a, b, l, h, r);
  context.fill();
};
function bike(context: CanvasRenderingContext2D, cx: number, cy: number, s: number) {
  const P = (a: number, b: number): [number, number] => [cx + a * s, cy + b * s];
  context.lineWidth = s * 0.075;
  for (const a of [-0.31, 0.31]) circle(context, cx + a * s, cy + 0.14 * s, s * 0.185, false);
  stroke(context, s * 0.07, [P(-0.31, 0.14), P(-0.14, -0.15), P(0.18, -0.15), P(-0.03, 0.14), P(-0.14, -0.15)]);
  stroke(context, s * 0.07, [P(-0.31, 0.14), P(-0.03, 0.14)]);
  stroke(context, s * 0.07, [P(0.31, 0.14), P(0.15, -0.27), P(0.25, -0.29)]);
  stroke(context, s * 0.08, [P(-0.21, -0.22), P(-0.08, -0.22)]);
}
function pedestrian(context: CanvasRenderingContext2D, cx: number, cy: number, s: number) {
  const P = (a: number, b: number): [number, number] => [cx + a * s, cy + b * s];
  circle(context, cx + 0.03 * s, cy - 0.4 * s, s * 0.085);
  stroke(context, s * 0.13, [P(0.01, -0.22), P(-0.02, 0.04)]);
  stroke(context, s * 0.075, [P(-0.02, 0.06), P(0.14, 0.2), P(0.17, 0.42)]);
  stroke(context, s * 0.075, [P(-0.02, 0.06), P(-0.09, 0.24), P(-0.2, 0.4)]);
  stroke(context, s * 0.06, [P(0.02, -0.24), P(0.14, -0.08), P(0.25, -0.05)]);
  stroke(context, s * 0.06, [P(0, -0.24), P(-0.14, -0.12), P(-0.17, 0.02)]);
}
function triangle(context: CanvasRenderingContext2D, L: number, inverse = false) {
  const y = (v: number) => (inverse ? L - v : v);
  backdrop(context, L, RED);
  context.fillStyle = WHITE;
  solid(context, [
    [L * 0.5, y(L * 0.27)],
    [L * 0.815, y(L * 0.815)],
    [L * 0.185, y(L * 0.815)],
  ]);
  context.lineWidth = L * 0.02;
  context.strokeStyle = WHITE;
}
function disc(context: CanvasRenderingContext2D, L: number, edge: string, center: string) {
  backdrop(context, L, edge);
  context.fillStyle = center;
  circle(context, L / 2, L / 2, L * 0.37);
  context.strokeStyle = WHITE;
  context.lineWidth = L * 0.015;
  circle(context, L / 2, L / 2, L * 0.485, false);
}
function square(context: CanvasRenderingContext2D, L: number) {
  backdrop(context, L, BLUE);
  context.strokeStyle = WHITE;
  context.lineWidth = L * 0.022;
  context.beginPath();
  context.roundRect(L * 0.035, L * 0.035, L * 0.93, L * 0.93, L * 0.06);
  context.stroke();
  context.fillStyle = WHITE;
}
const speed =
  (n: number): Drawing =>
  (context, L) => {
    disc(context, L, RED, WHITE);
    context.fillStyle = BLACK;
    text(context, String(n), L / 2, L * 0.53, L * 0.46, L * 0.62, "700 {}px 'Arial Narrow', Arial, sans-serif");
  };

const TYPES: Record<string, [Shape, number, Drawing]> = {
  noEntry: [
    "disc",
    0.65,
    (context, L) => {
      backdrop(context, L, RED);
      context.strokeStyle = WHITE;
      context.lineWidth = L * 0.02;
      circle(context, L / 2, L / 2, L * 0.48, false);
      context.fillStyle = WHITE;
      context.fillRect(L * 0.15, L * 0.41, L * 0.7, L * 0.18);
    },
  ],
  oneWay: [
    "square",
    0.5,
    (context, L) => {
      square(context, L);
      solid(context, [
        [L * 0.5, L * 0.12],
        [L * 0.77, L * 0.42],
        [L * 0.6, L * 0.42],
        [L * 0.6, L * 0.88],
        [L * 0.4, L * 0.88],
        [L * 0.4, L * 0.42],
        [L * 0.23, L * 0.42],
      ]);
    },
  ],
  v30: ["disc", 0.65, speed(30)],
  v50: ["disc", 0.65, speed(50)],
  v20: ["disc", 0.65, speed(20)],
  pedestrian: [
    "square",
    0.6,
    (context, L) => {
      square(context, L);
      solid(context, [
        [L * 0.5, L * 0.12],
        [L * 0.89, L * 0.85],
        [L * 0.11, L * 0.85],
      ]);
      context.fillStyle = context.strokeStyle = BLACK;
      pedestrian(context, L * 0.5, L * 0.55, L * 0.46);
      for (let i = 0; i < 5; i++) context.fillRect(L * (0.21 + i * 0.125), L * 0.765, L * 0.075, L * 0.05);
    },
  ],
  tram: [
    "triangle",
    0.72,
    (context, L) => {
      triangle(context, L);
      context.fillStyle = BLACK;
      rrect(context, L * 0.33, L * 0.555, L * 0.34, L * 0.155, L * 0.03);
      context.fillRect(L * 0.37, L * 0.72, L * 0.07, L * 0.03);
      context.fillRect(L * 0.56, L * 0.72, L * 0.07, L * 0.03);
      context.fillRect(L * 0.27, L * 0.755, L * 0.46, L * 0.018);
      context.strokeStyle = BLACK;
      stroke(context, L * 0.014, [
        [L * 0.45, L * 0.55],
        [L * 0.52, L * 0.5],
        [L * 0.47, L * 0.46],
        [L * 0.55, L * 0.46],
      ]);
      context.fillStyle = WHITE;
      for (let i = 0; i < 4; i++) context.fillRect(L * (0.355 + i * 0.077), L * 0.585, L * 0.055, L * 0.055);
    },
  ],
  stop: [
    "octogone",
    0.65,
    (context, L) => {
      backdrop(context, L, RED);
      context.strokeStyle = context.fillStyle = WHITE;
      context.lineWidth = L * 0.025;
      context.beginPath();
      for (let k = 0; k < 8; k++) {
        const a = (k + 0.5) * (Math.PI / 4);
        context.lineTo(L / 2 + Math.cos(a) * L * 0.505, L / 2 + Math.sin(a) * L * 0.505);
      }
      context.closePath();
      context.stroke();
      text(context, "STOP", L / 2, L * 0.53, L * 0.36, L * 0.78);
    },
  ],
  giveWay: ["triangle", 0.72, (context, L) => triangle(context, L, true)],
  danger: [
    "triangle",
    0.72,
    (context, L) => {
      triangle(context, L);
      context.fillStyle = BLACK;
      solid(context, [
        [L * 0.465, L * 0.36],
        [L * 0.535, L * 0.36],
        [L * 0.52, L * 0.64],
        [L * 0.48, L * 0.64],
      ]);
      circle(context, L * 0.5, L * 0.73, L * 0.036);
    },
  ],
  parking: [
    "square",
    0.5,
    (context, L) => {
      square(context, L);
      text(context, "P", L / 2, L * 0.54, L * 0.74, L * 0.7, "700 {}px Arial, sans-serif");
    },
  ],
  bus: [
    "square",
    0.5,
    (context, L) => {
      square(context, L);
      rrect(context, L * 0.14, L * 0.14, L * 0.72, L * 0.72, L * 0.02);
      context.fillStyle = BLACK;
      rrect(context, L * 0.2, L * 0.34, L * 0.6, L * 0.29, L * 0.04);
      circle(context, L * 0.34, L * 0.64, L * 0.055);
      circle(context, L * 0.67, L * 0.64, L * 0.055);
      context.fillStyle = WHITE;
      for (let i = 0; i < 4; i++) context.fillRect(L * (0.245 + i * 0.125), L * 0.385, L * 0.1, L * 0.1);
    },
  ],
  deadEnd: [
    "square",
    0.5,
    (context, L) => {
      square(context, L);
      context.fillRect(L * 0.42, L * 0.34, L * 0.16, L * 0.54);
      context.fillStyle = RED;
      context.strokeStyle = WHITE;
      context.lineWidth = L * 0.02;
      context.fillRect(L * 0.22, L * 0.18, L * 0.56, L * 0.17);
      context.strokeRect(L * 0.22, L * 0.18, L * 0.56, L * 0.17);
    },
  ],
  meet: [
    "square",
    0.6,
    (context, L) => {
      square(context, L);
      context.fillStyle = context.strokeStyle = WHITE;
      pedestrian(context, L * 0.27, L * 0.36, L * 0.42);
      bike(context, L * 0.68, L * 0.34, L * 0.36);
      rrect(context, L * 0.5, L * 0.66, L * 0.34, L * 0.12, L * 0.03);
      rrect(context, L * 0.56, L * 0.58, L * 0.2, L * 0.1, L * 0.03);
      circle(context, L * 0.57, L * 0.79, L * 0.035);
      circle(context, L * 0.77, L * 0.79, L * 0.035);
      context.fillStyle = RED;
      circle(context, L * 0.25, L * 0.77, L * 0.13);
      context.fillStyle = WHITE;
      circle(context, L * 0.25, L * 0.77, L * 0.095);
      context.fillStyle = BLACK;
      text(context, "20", L * 0.25, L * 0.78, L * 0.13, L * 0.16);
    },
  ],
  cyclable: [
    "disc",
    0.6,
    (context, L) => {
      backdrop(context, L, BLUE);
      context.strokeStyle = WHITE;
      context.lineWidth = L * 0.022;
      circle(context, L / 2, L / 2, L * 0.475, false);
      bike(context, L * 0.5, L * 0.52, L * 0.72);
    },
  ],
  exceptBikes: [
    "band",
    0.5,
    (context, L) => {
      backdrop(context, L, WHITE);
      context.strokeStyle = context.fillStyle = BLACK;
      context.lineWidth = L * 0.02;
      context.strokeRect(L * 0.02, L * 0.02, L * 0.96, L * 0.46);
      text(context, "SAUF", L * 0.3, L * 0.26, L * 0.2, L * 0.44);
      bike(context, L * 0.74, L * 0.25, L * 0.36);
    },
  ],
  metal: [
    "square",
    1,
    (context, L) => {
      backdrop(context, L, "#8e9396");
      for (let k = 0; k < 260; k++) {
        context.fillStyle = `rgba(${k % 2 ? "255,255,255" : "40,45,48"},.05)`;
        context.fillRect(((k * 97) % 256) * (L / 256), ((k * 57) % 256) * (L / 256), L * 0.16, L * 0.05);
      }
    },
  ],
};
export type Signal = Exclude<keyof typeof TYPES, "metal">;
const NAMES = Object.keys(TYPES);
const COL = 8;
const CORD = Math.ceil(NAMES.length / COL);
const PX = 256;
let mat: THREE.MeshStandardMaterial | null = null;
const geos = new Map<string, THREE.BufferGeometry>();
function atlas() {
  const canvas = document.createElement("canvas");
  canvas.width = COL * PX;
  canvas.height = CORD * PX;
  const context = canvas.getContext("2d")!;
  NAMES.forEach((n, i) => {
    context.save();
    context.translate((i % COL) * PX, Math.floor(i / COL) * PX);
    context.beginPath();
    context.rect(0, 0, PX, PX);
    context.clip();
    TYPES[n][2](context, PX);
    // Aging: dust at the bottom, dull veil, small scratches
    if (n !== "metal") {
      const g = context.createLinearGradient(0, 0, 0, PX);
      g.addColorStop(0, "rgba(90,86,78,.10)");
      g.addColorStop(0.25, "rgba(120,115,105,.02)");
      g.addColorStop(1, "rgba(80,72,60,.16)");
      context.fillStyle = g;
      context.fillRect(0, 0, PX, PX);
      context.strokeStyle = "rgba(255,255,255,.20)";
      for (let k = 0; k < 5; k++) {
        const a = ((k * 71 + i * 37) % 200) + 20;
        const b = ((k * 113 + i * 59) % 200) + 20;
        context.lineWidth = 0.7;
        context.beginPath();
        context.moveTo(a, b);
        context.lineTo(a + 14 + ((k * 7) % 12), b + 5);
        context.stroke();
      }
    }
    context.restore();
  });
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}
/** Stamped sheet metal: face, 2.5 cm rim and galvanized back with its two rails. Front facing +x, center at the origin. */
function geometry(n: string) {
  const already = geos.get(n);
  if (already) return already;
  const [f, l] = TYPES[n];
  const h = f === "band" ? l / 2 : l;
  const i = NAMES.indexOf(n);
  const m = NAMES.indexOf("metal");
  const s = new THREE.Shape();
  const r = l / 2;
  if (f === "disc") s.absarc(0, 0, r, 0, Math.PI * 2);
  else if (f === "octogone") {
    for (let k = 0; k < 8; k++) {
      const a = (k + 0.5) * (Math.PI / 4);
      const q = r / Math.cos(Math.PI / 8);
      k ? s.lineTo(Math.cos(a) * q, Math.sin(a) * q) : s.moveTo(Math.cos(a) * q, Math.sin(a) * q);
    }
    s.closePath();
  } else if (f === "triangle") {
    const inv = n === "giveWay" ? -1 : 1;
    const P: V2[] = [
      [0, 0.5 * l * inv],
      [-0.5 * l, -0.38 * l * inv],
      [0.5 * l, -0.38 * l * inv],
    ];
    const e = 0.09;
    P.forEach((p, k) => {
      const a = P[(k + 2) % 3];
      const b = P[(k + 1) % 3];
      const A = p.map((v, q) => v + (a[q] - v) * e);
      const B = p.map((v, q) => v + (b[q] - v) * e);
      k ? s.lineTo(A[0], A[1]) : s.moveTo(A[0], A[1]);
      s.quadraticCurveTo(p[0], p[1], B[0], B[1]);
    });
    s.closePath();
  } else {
    const c = 0.035;
    const a = l / 2;
    const b = h / 2;
    s.moveTo(-a + c, -b);
    s.lineTo(a - c, -b);
    s.quadraticCurveTo(a, -b, a, -b + c);
    s.lineTo(a, b - c);
    s.quadraticCurveTo(a, b, a - c, b);
    s.lineTo(-a + c, b);
    s.quadraticCurveTo(-a, b, -a, b - c);
    s.lineTo(-a, -b + c);
    s.quadraticCurveTo(-a, -b, -a + c, -b);
  }
  const uv = (geometry: THREE.BufferGeometry, k: number, z: number) => {
    const p = geometry.attributes.position;
    const u = new Float32Array(p.count * 2);
    for (let q = 0; q < p.count; q++) {
      const a = Math.max(0.004, Math.min(0.996, (p.getX(q) / l) * z + 0.5));
      const b = Math.max(
        0.004,
        Math.min(
          0.996,
          f === "band" && k === i
            ? 0.75 + (p.getY(q) / l) * z
            : (p.getY(q) / l) * z + (f === "triangle" && k === i ? (n === "giveWay" ? 0.44 : 0.56) : 0.5),
        ),
      );
      u[q * 2] = ((k % COL) + a) / COL;
      u[q * 2 + 1] = 1 - (Math.floor(k / COL) + 1 - b) / CORD;
    }
    geometry.setAttribute("uv", new THREE.BufferAttribute(u, 2));
    return geometry;
  };
  const face = uv(new THREE.ShapeGeometry(s, 20), i, 1);
  const back = uv(new THREE.ShapeGeometry(s, 20).rotateY(Math.PI).translate(0, 0, -0.024), m, 0.9);
  const pts = s.getPoints(20);
  const P: number[] = [];
  const N: number[] = [];
  for (let k = 0; k < pts.length; k++) {
    const a = pts[k];
    const b = pts[(k + 1) % pts.length];
    const d = a.distanceTo(b);
    if (d < 1e-5) continue;
    const nx = (b.y - a.y) / d;
    const ny = -(b.x - a.x) / d;
    for (const [q, z] of [
      [a, 0],
      [a, -0.024],
      [b, -0.024],
      [a, 0],
      [b, -0.024],
      [b, 0],
    ] as [THREE.Vector2, number][]) {
      P.push(q.x, q.y, z);
      N.push(nx, ny, 0);
    }
  }
  const rim = new THREE.BufferGeometry();
  rim.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
  rim.setAttribute("normal", new THREE.Float32BufferAttribute(N, 3));
  uv(rim, m, 0.3);
  const rails = (f === "band" ? [0] : [-0.24 * l, 0.2 * l]).map((y) =>
    uv(new THREE.BoxGeometry(l * (f === "triangle" ? 0.42 : 0.7), 0.035, 0.022).translate(0, y, -0.035), m, 0.5),
  );
  const geometry2 = mergeGeometries(
    [face, back, rim, ...rails].map((geometry) => {
      const geometry3 = geometry.index ? geometry.toNonIndexed() : geometry;
      for (const a of Object.keys(geometry3.attributes)) if (!/position|normal|uv/.test(a)) geometry3.deleteAttribute(a);
      return geometry3;
    }),
  )!.rotateY(Math.PI / 2);
  geos.set(n, geometry2);
  return geometry2;
}
export interface Mat {
  p: V2;
  y: number;
  heading: number /** Bottom of the first sign, 2.3 m by default. */;
  bottom?: number;
  r?: number;
  l: { n: Signal; heading: number }[];
}
/** Draws the poles and all their signs, one call per type of sign. */
export function erect(mats: Mat[], metal: THREE.Material): THREE.Group {
  const group = new THREE.Group();
  if (!mats.length) return group;
  mat ??= applyLighting(new THREE.MeshStandardMaterial({ map: atlas(), roughness: 0.36, metalness: 0 }));
  const material = mat;
  const by = new Map<string, Pose[]>();
  const posts: (Pose & { h: number; r: number })[] = [];
  for (const m of mats) {
    let y = m.bottom ?? 2.3;
    const h = (n: string) => (TYPES[n][0] === "band" ? TYPES[n][1] / 2 : TYPES[n][1]);
    for (const s of m.l.slice().reverse()) {
      const e = h(s.n);
      const c = y + e / 2;
      (by.get(s.n) ?? by.set(s.n, []).get(s.n)!).push({
        x: m.p[0] + Math.cos(s.heading) * (0.055 + (m.r ?? 0.03)),
        y: m.y + c,
        z: m.p[1] + Math.sin(s.heading) * (0.055 + (m.r ?? 0.03)),
        heading: s.heading,
      });
      y += e + 0.05;
    }
    posts.push({ x: m.p[0], y: m.y, z: m.p[1], h: y + 0.02, r: (m.r ?? 0.03) / 0.03 });
  }
  for (const [n, l] of by) group.add(repeat(geometry(n), material, l));
  const instances = repeat(parts([[cylinder(0.03, 0.03, 1, 0, 0, 0, 14), 0x7f858a]]), metal, posts);
  const matrix = new THREE.Matrix4();
  posts.forEach((p, i) => {
    instances.setMatrixAt(i, matrix.makeScale(p.r, p.h, p.r).setPosition(p.x, p.y, p.z));
  });
  group.add(
    instances,
    repeat(
      parts([[cylinder(0.034, 0.028, 0.03, 0, 0, 0, 14), 0x2b2e30]]),
      metal,
      posts.map((p) => ({ ...p, y: p.y + p.h, e: p.r })),
    ),
  );
  group.add(
    repeat(
      parts([[cylinder(0.075, 0.05, 0.025, 0, 0, 0, 14), 0x6b6f72]]),
      metal,
      posts.map((p) => ({ ...p, y: p.y - 0.005, e: p.r })),
    ),
  );
  return group;
}
