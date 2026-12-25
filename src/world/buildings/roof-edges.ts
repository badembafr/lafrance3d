import * as THREE from "three";
import { cylinder, parts } from "../helpers3d.ts";

/** Chimney stack surveyed on a photo or assumed on the ridge: place, heading, length, width, height above the roof, number of pots. */
export interface Chimney {
  x: number;
  z: number;
  heading: number;
  l: number;
  w: number;
  h: number;
  pots: number;
  tint?: string;
}
interface Edge {
  a: number[];
  b: number[];
  n: [number, number];
  g: [number, number];
  slope: number;
  t: number;
  e: number;
}

/**
 * Overhangs of pitched roofs. LiDAR and footprints stop the roof at the wall line; in reality it sticks out and shades the wall: rafters, verge, gutter, ridge tiles and chimneys.
 * `roofs`: triangles in meters. Returns the triangles added to the covering, the source vertex of each one (for its tint), and the wooden, zinc and brick parts.
 */
export function roofEdges(roofs: Float32Array, measured: Chimney[] = [], assumed = true) {
  const nT = roofs.length / 9;
  const P = (t: number, k: number) => [roofs[t * 9 + k * 3], roofs[t * 9 + k * 3 + 1], roofs[t * 9 + k * 3 + 2]];
  const plan: ([number, number, number, boolean] | null)[] = [];
  const G = new Map<number, number[]>();
  const key = (x: number, z: number) => (Math.floor(x / 2) + 4000) * 8192 + Math.floor(z / 2) + 4000;
  for (let t = 0; t < nT; t++) {
    const [a, b, c] = [P(t, 0), P(t, 1), P(t, 2)];
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(...n);
    if (l < 1e-4) {
      plan.push(null);
      continue;
    }
    n = n.map((q) => q / l);
    if (n[1] < 0) n = n.map((q) => -q);
    if (n[1] < 0.15) {
      plan.push(null);
      continue;
    }
    const gx = -n[0] / n[1];
    const gz = -n[2] / n[1];
    plan.push([gx, gz, a[1] - gx * a[0] - gz * a[2], n[1] < 0.978 && n[1] > 0.3]);
    for (let i = Math.floor(Math.min(a[0], b[0], c[0]) / 2); i <= Math.floor(Math.max(a[0], b[0], c[0]) / 2); i++)
      for (let j = Math.floor(Math.min(a[2], b[2], c[2]) / 2); j <= Math.floor(Math.max(a[2], b[2], c[2]) / 2); j++) {
        const k = key(i * 2, j * 2);
        (G.get(k) ?? G.set(k, []).get(k)!).push(t);
      }
  }
  /** Highest roof above a point, outside the triangle `except`. */
  const top = (x: number, z: number, except: number) => {
    let m = -1e9;
    for (const t of G.get(key(x, z)) ?? []) {
      if (t === except) continue;
      const o = t * 9;
      const x0 = roofs[o];
      const z0 = roofs[o + 2];
      const x1 = roofs[o + 3] - x0;
      const z1 = roofs[o + 5] - z0;
      const x2 = roofs[o + 6] - x0;
      const z2 = roofs[o + 8] - z0;
      const d = x1 * z2 - x2 * z1;
      if (Math.abs(d) < 1e-9) continue;
      const u = ((x - x0) * z2 - x2 * (z - z0)) / d;
      const v = (x1 * (z - z0) - (x - x0) * z1) / d;
      if (u < -0.01 || v < -0.01 || u + v > 1.01) continue;
      const p = plan[t];
      if (p) m = Math.max(m, p[0] * x + p[1] * z + p[2]);
    }
    return m;
  };
  const edges: Edge[] = [];
  const apexes: { a: number[]; b: number[]; t: number }[] = [];
  for (let t = 0; t < nT; t++) {
    const p = plan[t];
    if (!p?.[3]) continue;
    for (let k = 0; k < 3; k++) {
      const a = P(t, k);
      const b = P(t, (k + 1) % 3);
      const c = P(t, (k + 2) % 3);
      const ex = b[0] - a[0];
      const ez = b[2] - a[2];
      const l = Math.hypot(ex, ez);
      if (l < 0.15) continue;
      let n: [number, number] = [ez / l, -ex / l];
      if ((c[0] - a[0]) * n[0] + (c[2] - a[2]) * n[1] > 0) n = [-n[0], -n[1]];
      const slope = p[0] * n[0] + p[1] * n[1];
      let isFree = true;
      let apex = 0;
      for (const s of [0.12, 0.5, 0.88]) {
        const x = a[0] + ex * s + n[0] * 0.09;
        const z = a[2] + ez * s + n[1] * 0.09;
        const y = a[1] + (b[1] - a[1]) * s;
        const h = top(x, z, t);
        if (h > y - 0.6) {
          isFree = false;
          if (slope > 0.1 && h < y + 0.09 * slope - 0.012 && h > y - 0.2) apex++;
        }
      }
      if (apex === 3) {
        if (a[0] < b[0] || (a[0] === b[0] && a[2] < b[2])) apexes.push({ a, b, t });
        continue;
      }
      if (!isFree) continue;
      const e = slope < -0.1 ? 0.36 : slope > 0.1 ? 0.14 : 0.24;
      const y = (a[1] + b[1]) / 2;
      if (top(a[0] + ex * 0.5 + n[0] * (e + 0.12), a[2] + ez * 0.5 + n[1] * (e + 0.12), t) > y - 0.9) continue;
      edges.push({ a, b, n, g: [p[0], p[1]], slope, t, e });
    }
  }
  const V = new Map<string, Edge[]>();
  const kv = (p: number[]) => `${Math.round(p[0] * 25)},${Math.round(p[2] * 25)},${Math.round(p[1] * 4)}`;
  for (const q of edges)
    for (const p of [q.a, q.b]) {
      const k = kv(p);
      (V.get(k) ?? V.set(k, []).get(k)!).push(q);
    }
  const roof: number[] = [];
  const src: number[] = [];
  const wood: number[] = [];
  const zinc: number[] = [];
  const quad = (l: number[], a: number[], b: number[], c: number[], d: number[]) => {
    l.push(...a, ...b, ...c, ...a, ...c, ...d);
  };
  /** A corner of a roof edge: where the two shifted lines meet, at the height of the face that carries it. */
  const corner = (q: Edge, p: number[]): { p: number[]; alone: boolean } => {
    const o = V.get(kv(p))!.find((r) => r !== q && Math.abs(r.n[0] * q.n[0] + r.n[1] * q.n[1]) < 0.985);
    const m = V.get(kv(p))!.some((r) => r !== q);
    let dx = q.n[0] * q.e;
    let dz = q.n[1] * q.e;
    if (o) {
      const d = q.n[0] * o.n[1] - q.n[1] * o.n[0];
      if (Math.abs(d) > 0.2) {
        dx = (q.e * o.n[1] - q.n[1] * o.e) / d;
        dz = (q.n[0] * o.e - q.e * o.n[0]) / d;
      }
    }
    const s = Math.hypot(dx, dz);
    if (s > 0.9) {
      dx *= 0.9 / s;
      dz *= 0.9 / s;
    }
    return { p: [p[0] + dx, p[1] + dx * q.g[0] + dz * q.g[1], p[2] + dz], alone: !m };
  };
  const EP = 0.12;
  const bottom = (p: number[], d = EP) => [p[0], p[1] - d, p[2]];
  for (const q of edges) {
    const A = corner(q, q.a);
    const B = corner(q, q.b);
    const direction = (q.b[0] - q.a[0]) * -q.n[1] + (q.b[2] - q.a[2]) * q.n[0] > 0;
    const [a, b, a2, b2] = direction ? [q.b, q.a, B.p, A.p] : [q.a, q.b, A.p, B.p];
    quad(roof, a, a2, b2, b);
    for (let k = 0; k < 6; k++) src.push(q.t * 3);
    quad(wood, a2, bottom(a2), bottom(b2), b2);
    quad(wood, bottom(a), bottom(b), bottom(b2), bottom(a2));
    if ((direction ? B : A).alone) quad(wood, a, bottom(a), bottom(a2), a2);
    if ((direction ? A : B).alone) quad(wood, b2, bottom(b2), bottom(b), b);
    const l = Math.hypot(q.b[0] - q.a[0], q.b[2] - q.a[2]);
    if (q.slope < -0.12 && Math.abs(q.a[1] - q.b[1]) < 0.05 * l + 0.02 && l > 0.5) {
      const r = 0.068;
      const pt = (p: number[], k: number) => {
        const t = (k / 6) * Math.PI;
        const o = r * (1 - Math.cos(t));
        return [p[0] + q.n[0] * o, p[1] - 0.035 - Math.sin(t) * r, p[2] + q.n[1] * o];
      };
      for (let k = 0; k < 6; k++) quad(zinc, pt(a2, k), pt(a2, k + 1), pt(b2, k + 1), pt(b2, k));
    }
  }
  // Ridges and hips: a row of half-round tiles
  for (const f of apexes) {
    const l = Math.hypot(f.b[0] - f.a[0], f.b[2] - f.a[2]);
    const n = [(f.b[2] - f.a[2]) / l, -(f.b[0] - f.a[0]) / l];
    const r = 0.115;
    const pt = (p: number[], k: number) => {
      const t = (k / 4) * Math.PI;
      return [p[0] + n[0] * Math.cos(t) * r, p[1] - 0.035 + Math.sin(t) * r * 0.95, p[2] + n[1] * Math.cos(t) * r];
    };
    for (let k = 0; k < 4; k++) {
      quad(roof, pt(f.a, k), pt(f.b, k), pt(f.b, k + 1), pt(f.a, k + 1));
      for (let i = 0; i < 6; i++) src.push(f.t * 3);
    }
  }
  // Chimneys: those surveyed on photos, then one near an end of long ridges, assumed
  const S = measured.slice();
  if (assumed)
    for (const f of apexes) {
      const l = Math.hypot(f.b[0] - f.a[0], f.b[2] - f.a[2]);
      if (l < 3.4 || Math.abs(f.a[1] - f.b[1]) > 0.12 * l) continue;
      const h = Math.abs(Math.sin(f.a[0] * 12.9898 + f.a[2] * 78.233) * 43758.5453) % 1;
      const s = h < 0.5 ? 0.14 + h * 0.2 : 0.96 - h * 0.2;
      const x = f.a[0] + (f.b[0] - f.a[0]) * s;
      const z = f.a[2] + (f.b[2] - f.a[2]) * s;
      if (h > 0.82 || S.some((q) => Math.hypot(q.x - x, q.z - z) < 8)) continue;
      S.push({
        x,
        z,
        heading: Math.atan2(f.b[2] - f.a[2], f.b[0] - f.a[0]),
        l: 0.55 + 0.7 * ((h * 7) % 1),
        w: 0.42,
        h: 0.85 + 0.35 * ((h * 13) % 1),
        pots: 1 + Math.floor(((h * 7) % 1) * 3.4),
      });
    }
  const bricks: [THREE.BufferGeometry, number][] = [];
  for (const s of S) {
    const y = top(s.x, s.z, -1);
    if (y < -1e8) continue;
    const c = s.tint ? parseInt(s.tint.slice(1), 16) : 0x8a6250;
    const place = (geometry: THREE.BufferGeometry) => geometry.rotateY(-s.heading).translate(s.x, y, s.z);
    bricks.push(
      [place(new THREE.BoxGeometry(s.l, s.h + 1.1, s.w).translate(0, (s.h - 1.1) / 2, 0)), c],
      [place(new THREE.BoxGeometry(s.l + 0.1, 0.09, s.w + 0.1).translate(0, s.h - 0.16, 0)), 0x77706a],
      [place(new THREE.BoxGeometry(s.l + 0.06, 0.05, s.w + 0.06).translate(0, s.h + 0.02, 0)), 0x8d8880],
      [place(new THREE.BoxGeometry(s.l + 0.5, 0.05, s.w + 0.55).translate(0, 0.02, 0)), 0x6f7375],
    );
    for (let k = 0; k < s.pots; k++)
      bricks.push([
        place(cylinder(0.105, 0.085, 0.34, (k - (s.pots - 1) / 2) * Math.min(0.3, s.l / s.pots), s.h + 0.04, 0, 10)),
        k % 3 === 2 ? 0x6d6a66 : 0x9a5a3e,
      ]);
  }
  const flat = (l: number[], c: number): [THREE.BufferGeometry, number][] => {
    if (!l.length) return [];
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(l, 3));
    geometry.computeVertexNormals();
    return [[geometry, c]];
  };
  const everything = [...flat(wood, 0x5d5249), ...flat(zinc, 0x8f9496), ...bricks];
  return {
    roof: Float32Array.from(roof),
    src,
    parts: everything.length ? parts(everything) : null,
    edges: edges.length,
    apexes: apexes.length,
    chimneys: S.length,
  };
}
