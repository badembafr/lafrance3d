import clip from "polygon-clipping";
import { ShapeUtils, Vector2 } from "three";
import { dist, inPolygon, type P, signedArea, simplifyRing } from "./geo.ts";
import type { PointCloud } from "./point-cloud.ts";

/** Plane z = a.u + b.v + c in the building frame, clamped to the measured altitudes. */
interface Plan {
  a: number;
  b: number;
  c: number;
  min: number;
  max: number;
}
export interface Mesh {
  pos: number[];
  normals: number[];
  uv: number[];
}
/** Wall panel: ends (scene), foot, top left and top right heights, start and length of the whole facade. */
export interface Panel {
  a: P;
  b: P;
  ground: number;
  hA: number;
  hB: number;
  s: number;
  L: number;
}
export interface Building3D {
  roof: Mesh;
  wall: Mesh;
  panels: Panel[];
  source: "lidar" | "bdtopo" | "none";
  plans: number;
  ridge: number;
}

const STRIDE = 0.5;
type T3 = [number, number, number];
/** One slope of the roof, in the building frame: its outline, and the triangles that are drawn. */
interface Face {
  id: number;
  shapes: [number, number][][][];
  triangles: T3[][];
}
/** Lower than this, a step between two slopes is covered like them, in meters. */
const FOLD = 0.8;
/** On either side of an edge, this far from it, in meters. */
const BESIDE = 0.03;

/** Height of a face at a point, as it is drawn; `null` beside it. */
function heightOn({ triangles }: Face, [u, v]: P) {
  for (const [a, b, c] of triangles) {
    const d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
    if (Math.abs(d) < 1e-9) continue;
    const p = ((b[1] - c[1]) * (u - c[0]) + (c[0] - b[0]) * (v - c[1])) / d;
    const q = ((c[1] - a[1]) * (u - c[0]) + (a[0] - c[0]) * (v - c[1])) / d;
    if (p > -1e-6 && q > -1e-6 && p + q < 1 + 1e-6) return p * a[2] + q * b[2] + (1 - p - q) * c[2];
  }
  return null;
}
/** The highest face over a point. */
function highest(faces: Face[], p: P, except?: Face) {
  let found: { face: Face; h: number } | null = null;
  for (const face of faces) {
    if (face === except) continue;
    const h = heightOn(face, p);
    if (h !== null && !(found && found.h >= h)) found = { face, h };
  }
  return found;
}

function leastSquares(pts: T3[]): Plan {
  let su = 0;
  let sv = 0;
  let sz = 0;
  const n = pts.length;
  for (const p of pts) {
    su += p[0];
    sv += p[1];
    sz += p[2];
  }
  const mu = su / n;
  const mv = sv / n;
  const mz = sz / n;
  let uu = 0;
  let uv = 0;
  let vv = 0;
  let uz = 0;
  let vz = 0;
  let min = Infinity;
  let max = -Infinity;
  for (const [u0, v0, z0] of pts) {
    const u = u0 - mu;
    const v = v0 - mv;
    const z = z0 - mz;
    uu += u * u;
    uv += u * v;
    vv += v * v;
    uz += u * z;
    vz += v * z;
    if (z0 < min) min = z0;
    if (z0 > max) max = z0;
  }
  const d = uu * vv - uv * uv;
  const a = d > 1e-6 ? (uz * vv - vz * uv) / d : 0;
  const b = d > 1e-6 ? (vz * uu - uz * uv) / d : 0;
  return { a, b, c: mz - a * mu - b * mv, min, max };
}
const top = (p: Plan, u: number, v: number) => Math.max(p.min - 0.7, Math.min(p.max + 0.7, p.a * u + p.b * v + p.c));
const median = (t: number[]) => t.sort((a, b) => a - b)[t.length >> 1];

/** Main axes of the building: the roof grid aligns on them, so that steps are straight. */
function orientation(an: P[]) {
  let c = 0;
  let s = 0;
  for (let i = 0; i < an.length; i++) {
    const a = an[i];
    const b = an[(i + 1) % an.length];
    const l = dist(a, b);
    const t = 4 * Math.atan2(b[1] - a[1], b[0] - a[0]);
    c += l * Math.cos(t);
    s += l * Math.sin(t);
  }
  return Math.atan2(s, c) / 4;
}

/** A straight wall of this many cells is real; shorter offsets, of a meter or so, are the laser hesitating over an overhanging roof. */
const STRAIGHT = 6;
/**
 * A wall that rises above a lower roof is straight, while the laser gives back a staircase of half meters: each row of cells steps down one or two cells too early or too late.
 * Follows such a wall row after row, finds the line most rows agree on, and moves the others onto it. `rise` is how much the first cell stands above the second.
 */
export function straighten(faces: Int32Array, nx: number, ny: number, rise: (k: number, q: number) => number) {
  for (const [rows, columns, next, down] of [
    [ny, nx, 1, nx],
    [nx, ny, nx, 1],
  ]) {
    const walls: { side: number; first: number; at: number[] }[] = [];
    for (let j = 0; j < rows; j++)
      for (let i = 0; i + 1 < columns; i++) {
        const k = j * down + i * next;
        const step = faces[k] === faces[k + next] ? 0 : rise(k, k + next);
        if (Math.abs(step) < 0.8) continue;
        const side = Math.sign(step);
        const wall = walls.find((w) => w.side === side && w.first + w.at.length === j && Math.abs(w.at[w.at.length - 1] - i) <= 3);
        if (wall) wall.at.push(i);
        else walls.push({ side, first: j, at: [i] });
      }
    for (const { first, at } of walls) {
      if (at.length < STRAIGHT) continue;
      const votes = new Map<number, number>();
      for (const i of at) votes.set(i, (votes.get(i) ?? 0) + 1);
      const [line, count] = [...votes].sort((p, q) => q[1] - p[1])[0];
      if (count < at.length * 0.35) continue;
      for (let r = 0; r < at.length; ) {
        let end = r;
        while (end < at.length && at[end] === at[r]) end++;
        const off = Math.abs(at[r] - line);
        if (off && off <= 3 && (off <= 2 || end - r < STRAIGHT))
          for (let n = r; n < end; n++) {
            const row = (first + n) * down;
            const face = faces[row + (at[n] < line ? at[n] : at[n] + 1) * next];
            for (let i = Math.min(at[n], line) + 1; i <= Math.max(at[n], line); i++) faces[row + i * next] = face;
          }
        r = end;
      }
    }
  }
}

export function modelRoof(
  polyL93: P[][],
  pointCloud: PointCloud,
  ground: (x: number, y: number) => number,
  fallback: number | null,
  origin: { x: number; y: number },
): Building3D {
  const roof: Mesh = { pos: [], normals: [], uv: [] };
  const wall: Mesh = { pos: [], normals: [], uv: [] };
  const open = (an: P[]) => (dist(an[0], an[an.length - 1]) < 0.01 ? an.slice(0, -1) : an);
  const rings = polyL93
    .map(open)
    .filter((a) => a.length > 2)
    .map((a, i) => (signedArea(a) > 0 === (i === 0) ? a : a.slice().reverse()));
  const panels: Panel[] = [];
  const empty: Building3D = { roof, wall, panels, source: "none", plans: 0, ridge: 0 };
  if (!rings.length) return empty;
  const ang = orientation(rings[0]);
  const co = Math.cos(ang);
  const si = Math.sin(ang);
  const [ox, oy] = rings[0][0];
  const local = ([x, y]: P): P => [(x - ox) * co + (y - oy) * si, -(x - ox) * si + (y - oy) * co];
  const world = ([u, v]: P): P => [ox + u * co - v * si, oy + u * si + v * co];
  const poly = rings.map((a) => simplifyRing(a, 0.12).map(local));
  const U = poly[0].map((p) => p[0]);
  const V = poly[0].map((p) => p[1]);
  const u0 = Math.min(...U) - STRIDE;
  const v0 = Math.min(...V) - STRIDE;
  const nx = Math.ceil((Math.max(...U) + STRIDE - u0) / STRIDE);
  const ny = Math.ceil((Math.max(...V) + STRIDE - v0) / STRIDE);
  const N = nx * ny;
  const cu = (k: number) => u0 + ((k % nx) + 0.5) * STRIDE;
  const cv = (k: number) => v0 + (Math.floor(k / nx) + 0.5) * STRIDE;
  const minGround = Math.min(...rings[0].map((p) => ground(...p)).filter((z) => !Number.isNaN(z)));
  if (!Number.isFinite(minGround)) return empty;

  // Median altitude of the "building" points of each inner cell, more than 40 cm from the edge.
  const X = rings[0].map((p) => p[0]);
  const Y = rings[0].map((p) => p[1]);
  const packages: number[][] = Array.from({ length: N }, () => []);
  for (const i of pointCloud.inside(Math.min(...X), Math.min(...Y), Math.max(...X), Math.max(...Y))) {
    if (pointCloud.c[i] !== 6) continue;
    const [u, v] = local([pointCloud.x[i] + pointCloud.e.xmin, pointCloud.y[i] + pointCloud.e.ymin]);
    const a = Math.floor((u - u0) / STRIDE);
    const b = Math.floor((v - v0) / STRIDE);
    if (a >= 0 && b >= 0 && a < nx && b < ny && pointCloud.z[i] > minGround + 1.8) packages[b * nx + a].push(pointCloud.z[i]);
  }
  const z = new Float32Array(N).fill(NaN);
  let within = 0;
  let known = 0;
  for (let k = 0; k < N; k++) {
    const p: P = [cu(k), cv(k)];
    if (!inPolygon(p, poly)) continue;
    within++;
    if (!packages[k].length) continue;
    if (
      ![
        [0.4, 0],
        [-0.4, 0],
        [0, 0.4],
        [0, -0.4],
      ].every(([a, b]) => inPolygon([p[0] + a, p[1] + b], poly))
    )
      continue;
    z[k] = median(packages[k]);
    known++;
  }

  const plans: Plan[] = [];
  const lab = new Int32Array(N).fill(-1);
  const neighbors = (k: number) => {
    const a = k % nx;
    const r: number[] = [];
    if (a) r.push(k - 1);
    if (a < nx - 1) r.push(k + 1);
    if (k >= nx) r.push(k - nx);
    if (k < N - nx) r.push(k + nx);
    return r;
  };
  let source: Building3D["source"] = "lidar";
  if (known < 6 || known < within * 0.25) {
    if (fallback == null) return empty;
    source = "bdtopo";
    plans.push({ a: 0, b: 0, c: minGround + fallback, min: minGround + fallback, max: minGround + fallback });
    lab.fill(0);
  } else {
    // Local slope (2.5 m window), then growth of flat regions starting from the most regular cells.
    const loc: ((Plan & { r: number }) | null)[] = Array(N).fill(null);
    for (let k = 0; k < N; k++)
      if (!Number.isNaN(z[k])) {
        const pts: T3[] = [];
        const a = k % nx;
        const b = Math.floor(k / nx);
        for (let j = Math.max(0, b - 2); j <= Math.min(ny - 1, b + 2); j++)
          for (let i = Math.max(0, a - 2); i <= Math.min(nx - 1, a + 2); i++) {
            const q = j * nx + i;
            if (Math.abs(z[q] - z[k]) < 1.3) pts.push([cu(q), cv(q), z[q]]);
          }
        if (pts.length < 5) continue;
        const p = leastSquares(pts);
        let r = 0;
        for (const [u, v, h] of pts) r += (p.a * u + p.b * v + p.c - h) ** 2;
        loc[k] = { ...p, r: Math.sqrt(r / pts.length) };
      }
    const order = [...loc.keys()].filter((k) => loc[k]).sort((a, b) => loc[a]!.r - loc[b]!.r);
    for (const g of order) {
      if (lab[g] !== -1 || loc[g]!.r > 0.2) continue;
      let plan: Plan = loc[g]!;
      const limbs = [g];
      const pts: T3[] = [[cu(g), cv(g), z[g]]];
      const id = plans.length;
      lab[g] = id;
      let redo = 24;
      for (let t = 0; t < limbs.length; t++)
        for (const q of neighbors(limbs[t])) {
          if (lab[q] !== -1 || Number.isNaN(z[q])) continue;
          const u = cu(q);
          const v = cv(q);
          const n = loc[q];
          if (Math.abs(plan.a * u + plan.b * v + plan.c - z[q]) > 0.28 || (n && n.r < 0.15 && Math.hypot(n.a - plan.a, n.b - plan.b) > 0.28))
            continue;
          lab[q] = id;
          limbs.push(q);
          pts.push([u, v, z[q]]);
          if (pts.length >= redo) {
            plan = leastSquares(pts);
            redo = Math.ceil(redo * 1.6);
          }
        }
      if (limbs.length < 12) {
        for (const m of limbs) lab[m] = -1;
        loc[g]!.r = 1;
        continue;
      }
      plan = leastSquares(pts);
      if (Math.hypot(plan.a, plan.b) < 0.06) {
        const m = median(pts.map((p) => p[2]));
        plan = { a: 0, b: 0, c: m, min: m, max: m };
      }
      plans.push(plan);
    }
    if (!plans.length) {
      const m = median([...z].filter((v) => !Number.isNaN(v)));
      plans.push({ a: 0, b: 0, c: m, min: m, max: m });
      for (let k = 0; k < N; k++) if (!Number.isNaN(z[k])) lab[k] = 0;
    }
    // Each remaining cell joins the nearest face, then the limits between faces are smoothed.
    let front = [...lab.keys()].filter((k) => lab[k] >= 0);
    while (front.length) {
      const s: number[] = [];
      for (const k of front)
        for (const q of neighbors(k))
          if (lab[q] < 0) {
            lab[q] = lab[k];
            s.push(q);
          }
      front = s;
    }
    for (let turn = 0; turn < 3; turn++) {
      const front = lab.slice();
      for (let k = 0; k < N; k++) {
        const a = k % nx;
        const b = Math.floor(k / nx);
        const votes = new Map<number, number>();
        for (let j = Math.max(0, b - 1); j <= Math.min(ny - 1, b + 1); j++)
          for (let i = Math.max(0, a - 1); i <= Math.min(nx - 1, a + 1); i++) {
            const l = front[j * nx + i];
            votes.set(l, (votes.get(l) ?? 0) + 1);
          }
        const [m, c] = [...votes].sort((p, q) => q[1] - p[1])[0];
        if (c >= 5) lab[k] = m;
      }
    }
  }

  straighten(lab, nx, ny, (k, q) => {
    const [u, v] = [(cu(k) + cu(q)) / 2, (cv(k) + cv(q)) / 2];
    return inPolygon([u, v], poly) ? top(plans[lab[k]], u, v) - top(plans[lab[q]], u, v) : 0;
  });

  // Two faces that cross near their limit form a ridge, a valley or a hip: they are cut on their true intersection.
  const edges = new Map<string, { n: number; nearby: number }>();
  for (let k = 0; k < N; k++)
    for (const q of [k % nx < nx - 1 ? k + 1 : -1, k < N - nx ? k + nx : -1])
      if (q >= 0 && lab[k] !== lab[q]) {
        const [i, j] = lab[k] < lab[q] ? [lab[k], lab[q]] : [lab[q], lab[k]];
        const c = `${i},${j}`;
        const o = edges.get(c) ?? { n: 0, nearby: 0 };
        edges.set(c, o);
        const u = (cu(k) + cu(q)) / 2;
        const v = (cv(k) + cv(q)) / 2;
        const p = plans[i];
        const r = plans[j];
        o.n++;
        if (Math.abs((p.a - r.a) * u + (p.b - r.b) * v + p.c - r.c) < 0.6) o.nearby++;
      }
  /** For each face: its neighbors along an edge, with the direction (+1 if this face is the lower one on its side). */
  const creases = new Map<number, Map<number, number>>();
  const centroid = (id: number) => {
    let u = 0;
    let v = 0;
    let n = 0;
    for (let k = 0; k < N; k++)
      if (lab[k] === id) {
        u += cu(k);
        v += cv(k);
        n++;
      }
    return [u / n, v / n] as P;
  };
  const gap = (i: number, j: number, u: number, v: number) => (plans[j].a - plans[i].a) * u + (plans[j].b - plans[i].b) * v + plans[j].c - plans[i].c;
  for (const [c, o] of edges) {
    const [i, j] = c.split(",").map(Number);
    if (o.nearby < o.n * 0.6 || Math.hypot(plans[i].a - plans[j].a, plans[i].b - plans[j].b) < 0.15) continue;
    const s1 = Math.sign(gap(i, j, ...centroid(i)));
    const s2 = Math.sign(gap(j, i, ...centroid(j)));
    if (s1 !== s2 || !s1) continue; // a clear edge is needed
    for (const [p, q] of [
      [i, j],
      [j, i],
    ])
      (creases.get(p) ?? creases.set(p, new Map()).get(p)!).set(q, s1);
  }
  /** The face that covers a point: the one of its cell, or the one it was cut against. */
  const headcount = (u: number, v: number) => {
    let id = lab[Math.max(0, Math.min(ny - 1, Math.floor((v - v0) / STRIDE))) * nx + Math.max(0, Math.min(nx - 1, Math.floor((u - u0) / STRIDE)))];
    for (const [q, s] of creases.get(id) ?? [])
      if (gap(id, q, u, v) * s < 0 && Math.abs(gap(id, q, u, v)) < 0.9) {
        id = q;
        break;
      }
    return id;
  };

  const pose = (m: Mesh, pts: T3[], uvs?: P[]) => {
    const w = pts.map(([u, v, h]): T3 => {
      const q = world([u, v]);
      return [q[0] - origin.x, h, -(q[1] - origin.y)];
    });
    for (let i = 1; i + 1 < w.length; i++) {
      const [a, b, c] = [w[0], w[i], w[i + 1]];
      const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      const L = Math.hypot(...n);
      if (L < 1e-6) continue;
      for (const [k, p] of [
        [0, a],
        [i, b],
        [i + 1, c],
      ] as [number, T3][]) {
        m.pos.push(...p);
        m.normals.push(n[0] / L, n[1] / L, n[2] / L);
        m.uv.push(...(uvs ? uvs[k] : [p[0], p[2]]));
      }
    }
  };

  // Roof faces: union of the cells of each face, cut by the exact footprint.
  const bounds = poly.map((a) => [...a, a[0]]) as [number, number][][];
  const presents = new Set(lab);
  const faces: Face[] = [];
  for (const id of presents) {
    const bands: [number, number][][][] = [];
    const links = creases.get(id);
    const keep = new Uint8Array(N);
    for (let k = 0; k < N; k++) if (lab[k] === id) keep[k] = 1;
    // The face extends one meter over its neighbors along an edge, then it is cut at the intersection.
    if (links)
      for (let t = 0; t < 2; t++) {
        const addition: number[] = [];
        for (let k = 0; k < N; k++) if (keep[k]) for (const q of neighbors(k)) if (!keep[q] && links.has(lab[q])) addition.push(q);
        for (const q of addition) keep[q] = 1;
      }
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; ) {
        if (!keep[j * nx + i]) {
          i++;
          continue;
        }
        let f = i;
        while (f < nx && keep[j * nx + f]) f++;
        const a = u0 + i * STRIDE;
        const b = u0 + f * STRIDE;
        const c = v0 + j * STRIDE;
        const d = v0 + (j + 1) * STRIDE;
        bands.push([
          [
            [a, c],
            [b, c],
            [b, d],
            [a, d],
            [a, c],
          ],
        ]);
        i = f;
      }
    let shapes: [number, number][][][];
    try {
      shapes = clip.intersection([bounds], presents.size === 1 ? [bounds] : clip.union(bands[0], ...bands.slice(1))) as any;
      if (links)
        for (const [q, s] of links) {
          const A = (plans[q].a - plans[id].a) * s;
          const B = (plans[q].b - plans[id].b) * s;
          const C = (plans[q].c - plans[id].c) * s;
          const g = Math.hypot(A, B);
          const n: P = [A / g, B / g];
          const o: P = [(-C / g) * n[0], (-C / g) * n[1]];
          const G = 500;
          const t: P = [-n[1], n[0]];
          const corner = (e: number, f: number): [number, number] => [o[0] + t[0] * e * G + n[0] * f * G, o[1] + t[1] * e * G + n[1] * f * G];
          // Only cut near the neighbor: elsewhere the two planes may cross again.
          const zone: [number, number][][][] = [];
          for (let k = 0; k < N; k++)
            if (
              keep[k] &&
              (lab[k] === q || neighbors(k).some((w) => lab[w] === q) || neighbors(k).some((w) => neighbors(w).some((y) => lab[y] === q)))
            ) {
              const a = cu(k) - STRIDE / 2;
              const b = cv(k) - STRIDE / 2;
              zone.push([
                [
                  [a, b],
                  [a + STRIDE, b],
                  [a + STRIDE, b + STRIDE],
                  [a, b + STRIDE],
                  [a, b],
                ],
              ]);
            }
          if (zone.length && shapes.length)
            shapes = clip.difference(
              shapes,
              clip.difference(clip.union(zone[0], ...zone.slice(1)), [[corner(-1, 0), corner(1, 0), corner(1, 1), corner(-1, 1), corner(-1, 0)]]),
            ) as any;
        }
    } catch {
      shapes = [bounds];
    }
    faces.push({ id, shapes, triangles: [] });
  }
  // Between faces that were cut, slivers belong to nobody: the face of their place takes them, and no hole is left.
  try {
    const slivers = clip.difference([bounds], ...faces.map((f) => f.shapes)) as [number, number][][][];
    for (const s of slivers) {
      const around = s[0].slice(1).reduce((sum, p, i) => sum + dist(s[0][i], p), 0);
      if (Math.abs(signedArea(s[0])) < 0.002 * around) continue; // thinner than 4 mm
      const [u, v] = [0, 1].map((k) => s[0].slice(1).reduce((sum, p) => sum + p[k], 0) / (s[0].length - 1));
      faces.push({ id: headcount(u, v), shapes: [s], triangles: [] });
    }
  } catch {
    // Too thin to be cut: nobody will see them.
  }
  for (const { id, shapes, triangles } of faces)
    for (const f of shapes) {
      const an = f.map((r) => r.slice(0, -1).map((p) => new Vector2(p[0], p[1])));
      if (ShapeUtils.isClockWise(an[0])) an[0].reverse();
      for (const t of an.slice(1)) if (!ShapeUtils.isClockWise(t)) t.reverse();
      const all = an.flat();
      for (const corners of ShapeUtils.triangulateShape(an[0], an.slice(1))) {
        const triangle = corners.map((k): T3 => [all[k].x, all[k].y, top(plans[id], all[k].x, all[k].y)]);
        triangles.push(triangle);
        pose(roof, triangle);
      }
    }

  // Steps between two faces: from the edge of the higher one down to the other, as they are really drawn.
  for (const high of faces)
    for (const f of high.shapes)
      for (const ring of f)
        for (let i = 1; i < ring.length; i++) {
          const [a, b] = [ring[i - 1], ring[i]];
          const l = dist(a, b);
          if (l < 0.02) continue;
          const d: P = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
          const at = (s: number, aside: number): P => [a[0] + d[0] * s - d[1] * aside, a[1] + d[1] * s + d[0] * aside];
          const side = heightOn(high, at(l / 2, BESIDE)) === null ? -1 : 1;
          const n = Math.max(1, Math.round(l / 0.25));
          const beside = (k: number) => {
            const p = at(((k + 0.5) * l) / n, -side * BESIDE);
            const own = heightOn(high, at(((k + 0.5) * l) / n, side * BESIDE));
            const low = own === null || !inPolygon(p, poly) ? null : highest(faces, p, high);
            return low && low.h < own! - 0.03 ? low.face : null;
          };
          for (let k = 0, end = 0; k < n; k = end) {
            const low = beside(k);
            end = k + 1;
            if (!low) continue;
            while (end < n && beside(end) === low) end++;
            const [s, e] = [(k * l) / n, (end * l) / n];
            const near = (t: number) => Math.max(0.01, Math.min(l - 0.01, t));
            const [h0, h1] = [s, e].map((t) => heightOn(high, at(near(t), side * BESIDE)) ?? top(plans[high.id], ...at(t, 0)));
            const [l0, l1] = [s, e].map((t) => heightOn(low, at(near(t), -side * BESIDE)) ?? top(plans[low.id], ...at(t, 0)));
            const [A, B] = [at(s, 0), at(e, 0)];
            const quad: T3[] = [
              [...A, Math.min(h0, l0)],
              [...B, Math.min(h1, l1)],
              [...B, h1],
              [...A, h0],
            ];
            // It looks away from the higher face. A small one is a fold of the roof, not a piece of wall.
            const out = side > 0 ? quad : [quad[1], quad[0], quad[3], quad[2]];
            if (Math.max(h0 - l0, h1 - l1) < FOLD) pose(roof, out);
            else pose(wall, out, Array(4).fill([0, -9]));
          }
        }

  // Outer walls: from the ground to the edge of the roof, as it is really drawn.
  let ridge = 0;
  for (const p of presents) ridge = Math.max(ridge, plans[p].max - minGround);
  for (const an of poly) {
    for (let i = 0; i < an.length; i++) {
      const a = an[i];
      const b = an[(i + 1) % an.length];
      const L = dist(a, b);
      if (L < 0.02) continue;
      const d: P = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
      const n = Math.max(1, Math.round(L / 0.2));
      const above = (s: number) => {
        const t = Math.max(0.01, Math.min(L - 0.01, s));
        return highest(faces, [a[0] + d[0] * t - d[1] * BESIDE, a[1] + d[1] * t + d[0] * BESIDE]);
      };
      const samples = Array.from({ length: n }, (_, k) => above(((k + 0.5) * L) / n));
      const raise = (k: number, f: number, id: number) => {
        const [s, e] = [(k * L) / n, (f * L) / n];
        const P = (t: number): P => [a[0] + d[0] * t, a[1] + d[1] * t];
        const end = (t: number) => {
          const q = above(t);
          return q?.face.id === id ? q.h : top(plans[id], ...P(t));
        };
        const [hA, hB] = [end(s), end(e)];
        // Bent at the edge of the roof, the wall bends with it.
        let [worst, where] = [0.12, 0];
        for (let m = k + 1; m < f - 1; m++) {
          const off = Math.abs((samples[m]?.h ?? hA) - (hA + ((hB - hA) * (m + 0.5 - k)) / (f - k)));
          if (off > worst) [worst, where] = [off, m];
        }
        if (where) {
          raise(k, where, id);
          raise(where, f, id);
        } else panels.push({ a: world(P(s)), b: world(P(e)), ground: minGround, hA: hA - minGround, hB: hB - minGround, s, L });
      };
      const idAt = (k: number) => samples[k]?.face.id ?? lab[0];
      for (let k = 0, f = 0; k < n; k = f) {
        f = k + 1;
        while (f < n && idAt(f) === idAt(k)) f++;
        raise(k, f, idAt(k));
      }
    }
  }
  return { roof, wall, panels, source, plans: presents.size, ridge };
}

/** Removes from a sheet of triangles (x, y, z) what lies above convex quads [x, z]: set-back terraces under a flat roof. */
export function hollowOut(pos: number[], holes: P[][]): number[] {
  const r: number[] = [];
  const inside = (q: T3, a: P, b: P, s: number) => ((b[0] - a[0]) * (q[2] - a[1]) - (b[1] - a[1]) * (q[0] - a[0])) * s;
  const cut = (l: T3[], a: P, b: P, s: number): [T3[], T3[]] => {
    const d: T3[] = [];
    const h: T3[] = [];
    l.forEach((p, i) => {
      const q = l[(i + 1) % l.length];
      const x = inside(p, a, b, s);
      const y = inside(q, a, b, s);
      (x >= 0 ? d : h).push(p);
      if ((x > 0 && y < 0) || (x < 0 && y > 0)) {
        const k = x / (x - y);
        const m = p.map((v, j) => v + (q[j] - v) * k) as T3;
        d.push(m);
        h.push(m);
      }
    });
    return [d, h];
  };
  const push = (l: T3[], k: number): void => {
    if (l.length < 3) return;
    if (k === holes.length) {
      for (let i = 1; i + 1 < l.length; i++) r.push(...l[0], ...l[i], ...l[i + 1]);
      return;
    }
    const t = holes[k];
    const s = Math.sign(signedArea(t));
    let rest = l;
    t.forEach((a, i) => {
      const [d, h] = cut(rest, a, t[(i + 1) % t.length], s);
      push(h, k + 1);
      rest = d;
    });
  };
  for (let i = 0; i < pos.length; i += 9)
    push(
      [0, 3, 6].map((k) => [pos[i + k], pos[i + k + 1], pos[i + k + 2]] as T3),
      0,
    );
  return r;
}
