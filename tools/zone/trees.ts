import { center, connect, trunk } from "../../src/data/branches.ts";
import { inPolygon, type P } from "./geo.ts";
import type { PointCloud } from "./point-cloud.ts";

/** A detected tree: Lambert-93 position, ground altitude, height, canopy radius and base (meters). */
export interface Tree {
  x: number;
  y: number;
  ground: number;
  h: number;
  r: number;
  base: number;
}

/** Local maxima of the high vegetation, then cells shared between neighboring trees. */
export function detectTrees(pointCloud: PointCloud, ground: (x: number, y: number) => number): Tree[] {
  const stride = 0.5;
  const l = pointCloud.l * 2;
  const h = pointCloud.h * 2;
  const H = new Float32Array(l * h);
  const bottom = new Float32Array(l * h).fill(Infinity);
  for (let i = 0; i < pointCloud.x.length; i++)
    if (pointCloud.c[i] === 5 || pointCloud.c[i] === 4) {
      const a = Math.min(l - 1, Math.floor(pointCloud.x[i] / stride));
      const b = Math.min(h - 1, Math.floor(pointCloud.y[i] / stride));
      const g = ground(pointCloud.x[i] + pointCloud.e.xmin, pointCloud.y[i] + pointCloud.e.ymin);
      if (Number.isNaN(g)) continue;
      const k = b * l + a;
      const z = pointCloud.z[i] - g;
      if (z > H[k]) H[k] = z;
      if (z > 1.5 && z < bottom[k]) bottom[k] = z;
    }
  let S = H; // two-pass 3 x 3 smoothing: one canopy = one maximum
  for (let t = 0; t < 3; t++) {
    const R = new Float32Array(l * h);
    for (let b = 1; b < h - 1; b++)
      for (let a = 1; a < l - 1; a++) {
        let s = 0;
        for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) s += S[(b + j) * l + a + i];
        R[b * l + a] = s / 9;
      }
    S = R;
  }
  const pics: number[] = [];
  for (let k = 0; k < S.length; k++) if (S[k] > 3) pics.push(k);
  pics.sort((a, b) => S[b] - S[a]);
  const lab = new Int32Array(l * h).fill(-1);
  const trees: { k: number; cells: number[] }[] = [];
  for (const g of pics) {
    const a = g % l;
    const b = Math.floor(g / l);
    const r = Math.min(8, Math.round((1.2 + 0.12 * S[g]) / stride));
    let nearest = -1;
    let dm = Infinity;
    for (let j = -r; j <= r; j++)
      for (let i = -r; i <= r; i++) {
        const d = i * i + j * j;
        const q = (b + j) * l + a + i;
        if (d <= r * r && d < dm && a + i >= 0 && a + i < l && b + j >= 0 && b + j < h && lab[q] >= 0) {
          dm = d;
          nearest = lab[q];
        }
      }
    if (nearest < 0) {
      nearest = trees.length;
      trees.push({ k: g, cells: [] });
    }
    lab[g] = nearest;
    trees[nearest].cells.push(g);
  }
  const res: Tree[] = [];
  for (const { cells } of trees) {
    if (cells.length < 8) continue; // under 2 m²: a pole, a cable or a lone branch
    let sx = 0;
    let sy = 0;
    let hm = 0;
    const b: number[] = [];
    for (const k of cells) {
      sx += k % l;
      sy += Math.floor(k / l);
      hm = Math.max(hm, H[k]);
      if (bottom[k] < Infinity) b.push(bottom[k]);
    }
    const x = pointCloud.e.xmin + (sx / cells.length + 0.5) * stride;
    const y = pointCloud.e.ymin + (sy / cells.length + 0.5) * stride;
    const g = ground(x, y);
    b.sort((p, q) => p - q);
    res.push({
      x: +x.toFixed(2),
      y: +y.toFixed(2),
      ground: +g.toFixed(2),
      h: +hm.toFixed(1),
      r: +Math.sqrt((cells.length * stride * stride) / Math.PI).toFixed(1),
      base: +Math.min(b[Math.floor(b.length * 0.2)] ?? hm * 0.3, hm * 0.5).toFixed(1),
    });
  }
  return res;
}

/** Hand-surveyed shrub bed: outline, extreme heights, tuft radius and spacing. Output: [x, z, height, radius]; `high`: soil of the bed above the ground. */
interface FlowerBed {
  name?: string;
  poly: P[];
  h: [number, number];
  ra: number;
  stride: number;
  top?: number;
}
function plant(m: FlowerBed): number[][] {
  const xs = m.poly.map((p) => p[0]);
  const zs = m.poly.map((p) => p[1]);
  const r: number[][] = [];
  const al = (a: number, b: number, c: number) => {
    let h = Math.imul(a, 374761393) + Math.imul(b, 668265263) + Math.imul(c, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  // height by large patches of species, then variation from tuft to tuft
  for (let j = Math.floor(Math.min(...zs) / m.stride); j * m.stride < Math.max(...zs); j++)
    for (let i = Math.floor(Math.min(...xs) / m.stride); i * m.stride < Math.max(...xs); i++) {
      const x = (i + 0.5 + (al(i, j, 1) - 0.5) * 0.8 + (j % 2) * 0.5) * m.stride;
      const z = (j + 0.5 + (al(i, j, 2) - 0.5) * 0.8) * m.stride;
      if (!inPolygon([x, z], [m.poly])) continue;
      const g = al(Math.floor(x / 2.3), Math.floor(z / 2.3), 3) * 0.6 + al(i, j, 4) * 0.4;
      r.push([x, z, m.h[0] + (m.h[1] - m.h[0]) * g, m.ra * (0.82 + 0.36 * al(i, j, 5))]);
    }
  return r;
}
/** Strip of `l` meters around a line. */
function band(pts: P[], l: number): P[] {
  const n = pts.map((_p, i): P => {
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(pts.length - 1, i + 1)];
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(-(b[1] - a[1]) / d) * (l / 2), ((b[0] - a[0]) / d) * (l / 2)];
  });
  return [...pts.map((p, i): P => [p[0] + n[i][0], p[1] + n[i][1]]), ...pts.map((p, i): P => [p[0] - n[i][0], p[1] - n[i][1]]).reverse()];
}

/** Hedges and bushes: 1 m cells covered with low vegetation (0.7 to 3 m), outside canopies. [x, y, ground, height] */
export function detectBushes(
  pointCloud: PointCloud,
  ground: (x: number, y: number) => number,
  trees: Tree[],
  forbidden: (x: number, y: number) => boolean,
): number[][] {
  const m = new Float32Array(pointCloud.l * pointCloud.h);
  const c = new Uint16Array(pointCloud.l * pointCloud.h);
  const r: number[][] = [];
  for (let i = 0; i < pointCloud.x.length; i++)
    if (pointCloud.c[i] === 4 || pointCloud.c[i] === 5) {
      const k = Math.floor(pointCloud.y[i]) * pointCloud.l + Math.floor(pointCloud.x[i]);
      const z = pointCloud.z[i] - ground(pointCloud.x[i] + pointCloud.e.xmin, pointCloud.y[i] + pointCloud.e.ymin);
      if (Number.isNaN(z) || z < 0.4) continue;
      c[k]++;
      if (z > m[k]) m[k] = z;
    }
  for (let b = 0; b < pointCloud.h; b++)
    for (let a = 0; a < pointCloud.l; a++) {
      const k = b * pointCloud.l + a;
      const x = pointCloud.e.xmin + a + 0.5;
      const y = pointCloud.e.ymin + b + 0.5;
      if (c[k] < 4 || m[k] < 0.7 || m[k] > 3) continue;
      if (trees.some((tree) => Math.hypot(tree.x - x, tree.y - y) < tree.r * 0.75) || forbidden(x, y)) continue;
      r.push([x, y, ground(x, y), m[k]]);
    }
  return r;
}

/**
 * Real canopies: LiDAR vegetation cells around each tree, shared between neighbors, then connected into branches.
 * Output: number of cells per tree, cell size, and for each cell x, height, z on one byte (±1.6 radius; 0 to the tree height) then its parent on two bytes.
 */
export function canopies(
  pointCloud: PointCloud,
  ground: (x: number, y: number) => number,
  trees: Tree[],
): { n: number[]; v: number[]; q: string; p: string } {
  const Q: number[] = [];
  const Pa: number[] = [];
  const nb: number[] = [];
  const vs: number[] = [];
  const range = (tree: Tree) => Math.min(8.5, Math.max(1.5, tree.r * 1.5));
  trees.forEach((tree, i) => {
    const R = range(tree);
    const maxi = 260 + 17 * tree.r * tree.r;
    const nbh = trees.filter((tree2, j) => j !== i && Math.hypot(tree2.x - tree.x, tree2.y - tree.y) < R + range(tree2));
    const bottom = tree.base > 2 ? Math.min(tree.base * 0.8, 2.6) : 0.5;
    const pts: number[] = [];
    for (const k of pointCloud.inside(tree.x - R, tree.y - R, tree.x + R, tree.y + R)) {
      const c = pointCloud.c[k];
      if (c !== 3 && c !== 4 && c !== 5) continue;
      const x = pointCloud.x[k] + pointCloud.e.xmin;
      const y = pointCloud.y[k] + pointCloud.e.ymin;
      const d = Math.hypot(x - tree.x, y - tree.y);
      if (d > R) continue;
      const z = pointCloud.z[k] - ground(x, y);
      if (Number.isNaN(z) || z < bottom || z > tree.h + 0.4) continue;
      if (nbh.some((tree2) => Math.hypot(x - tree2.x, y - tree2.y) / tree2.r < d / tree.r)) continue;
      pts.push(x - tree.x, z, tree.y - y);
    }
    let v = Math.min(0.62, Math.max(0.36, 0.3 + tree.r * 0.05));
    let C: number[][] = [];
    for (;;) {
      const m = new Map<string, number[]>();
      for (let k = 0; k < pts.length; k += 3) {
        const c = `${Math.floor(pts[k] / v)},${Math.floor(pts[k + 1] / v)},${Math.floor(pts[k + 2] / v)}`;
        const a = m.get(c);
        if (a) {
          a[0] += pts[k];
          a[1] += pts[k + 1];
          a[2] += pts[k + 2];
          a[3]++;
        } else m.set(c, [pts[k], pts[k + 1], pts[k + 2], 1]);
      }
      C = [...m.values()].map((a) => [a[0] / a[3], a[1] / a[3], a[2] / a[3]]);
      if (C.length <= maxi) break;
      v *= 1.08;
    }
    // isolated cells: cable, bird, edge of a neighbor
    C = C.filter(
      (a) => C.filter((b) => b !== a && Math.abs(a[0] - b[0]) < 1.3 && Math.abs(a[1] - b[1]) < 1.3 && Math.abs(a[2] - b[2]) < 1.3).length > 1,
    );
    // clumps detached from the canopy (remains of a felled neighbor, ivy on a cable): with no branch to hold them they would float
    {
      const g = C.map((_, k) => k);
      const root = (k: number): number => {
        let r = k;
        while (g[r] !== r) r = g[r];
        g[k] = r;
        return r;
      };
      const link = Math.max(1.25, 2.3 * v);
      for (let a = 0; a < C.length; a++)
        for (let b = a + 1; b < C.length; b++) if (Math.hypot(C[a][0] - C[b][0], C[a][1] - C[b][1], C[a][2] - C[b][2]) < link) g[root(a)] = root(b);
      const t = new Map<number, number>();
      C.forEach((_, k) => {
        t.set(root(k), (t.get(root(k)) ?? 0) + 1);
      });
      const s = Math.max(6, C.length * 0.07);
      C = C.filter((_, k) => t.get(root(k))! >= s);
    }
    if (C.length < 24) {
      nb.push(0);
      vs.push(0);
      return;
    }
    const e = 1.6 * Math.max(1, tree.r) + 0.5;
    const c8 = (x: number) => Math.max(1, Math.min(255, Math.round((x / e) * 127) + 128));
    const oct = C.map(([x, y, z]) => [c8(x), Math.max(1, Math.min(255, Math.round((y / tree.h) * 250))), c8(z)]);
    for (const o of oct) Q.push(...o);
    nb.push(C.length);
    vs.push(+v.toFixed(2));
    const q = Float32Array.from(oct.flatMap(([a, b, c]) => [((a - 128) / 127) * e, (b / 250) * tree.h, ((c - 128) / 127) * e]));
    const m = center(q);
    for (const p of connect(trunk(tree.h, tree.base, m[0], m[1], i * 0.618), q)) Pa.push(p & 255, p >> 8);
  });
  return { n: nb, v: vs, q: Buffer.from(Q).toString("base64"), p: Buffer.from(Pa).toString("base64") };
}

/** Shrubs of the flower beds and of the clipped hedges, planted one by one: `[x, height of the ground, z, height, radius]`, in game coordinates. */
export function shrubsOf(
  { flowerBeds = [], hedges = [] }: { flowerBeds?: FlowerBed[]; hedges?: { type: string; pts: P[]; l: number; h: number }[] },
  ground: (x: number, z: number) => number,
): number[][] {
  const low = hedges
    .filter((h) => h.type === "shrubs")
    .map((h): FlowerBed => ({ poly: band(h.pts, h.l * 0.82), h: [h.h * 0.86, h.h * 1.08], ra: 0.36, stride: 0.36 }));
  return [...flowerBeds, ...low]
    .flatMap((m) => plant(m).map(([x, z, h, r]) => [x, ground(x, z) + (m.top ?? 0), z, h, r]))
    .filter((p) => !Number.isNaN(p[1]));
}
