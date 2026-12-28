import clip from "polygon-clipping";
import { dist, distSegment, inPolygon, type P } from "./geo.ts";

/** Structures surveyed by hand on the aerial photo and the street photos: zones/<zone>/structures.json. Scene coordinates, x east, z south. */
type V = [number, number];
export interface RetainingWall {
  name: string;
  pts: V[];
  mat: string;
  tint: string;
  keep?: string;
  gate?: boolean;
  top?: number[];
  bottom?: number[];
}
/** One leaf that turns: its hinge, and where its other end is when it is closed, then open. */
export interface LockGate {
  hinge: V;
  closed: V;
  open: V;
}
/** Chamber of a lock between its lower and upper gates, and the level of its water when the district opens. */
export interface Chamber {
  name: string;
  level: number;
  down: LockGate;
  up: LockGate;
}
export interface Structures {
  lock?: {
    trim: number;
    aval: number;
    upstream: number;
    pier: V[];
    chambers: Chamber[];
    cabin: { building: string };
  };
  earthworks?: { poly: V[] }[];
  retainingWalls?: RetainingWall[];
  surfaces?: { s: string; poly: V[] }[];
  /** Parts of buildings that the map leaves out, such as the floors above a covered passage: they look like the building they belong to. */
  annexes?: { name: string; like: string; height: number; poly: V[] }[];
  [k: string]: unknown;
}
export interface Reach {
  poly: P[][];
  z: number;
  /** Rank of the lock chamber, whose level changes. */
  chamber?: number;
}
type O2 = { x: number; y: number };
const unit = (a: V, b: V): V => {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
};
export const toMap = (l: V[], o: O2): P[] => l.map(([x, z]) => [x + o.x, o.y - z]);

/** How far the ends of a gate are pushed out to cut the water from bank to bank: into the bank, then into the lock wall. */
const CUT = { bank: 5, pier: 2 };
/** Ends of a gate line that surely reach the land on both sides. */
const across = ({ hinge, closed }: LockGate): [V, V] => {
  const u = unit(hinge, closed);
  return [
    [closed[0] + u[0] * CUT.bank, closed[1] + u[1] * CUT.bank],
    [hinge[0] - u[0] * CUT.pier, hinge[1] - u[1] * CUT.pier],
  ];
};

/** Water surfaces by level: lower reach first, then upper reach, then each chamber between its gates. The central lock wall is cut out of them. */
export function reaches(water: P[][][], structures: Structures, o: O2): Reach[] {
  const e = structures.lock!;
  const u = clip.union(water[0] as any, ...(water.slice(1) as any));
  const close = (l: V[]) => [[...toMap(l, o), toMap(l.slice(0, 1), o)[0]]] as any;
  const without = clip.difference(u, close(e.pier));
  const between = e.chambers.map(({ down, up }) => close([...across(down), ...across(up).reverse()]));
  const outside = clip.difference(without, ...between) as unknown as P[][][];
  // Upstream or downstream: the side of the lock on which the closest bank of this piece lies.
  const middle = (g: (c: Chamber) => LockGate): V => {
    const l = e.chambers.map((c) => g(c).hinge);
    return [l.reduce((s, p) => s + p[0], 0) / l.length, l.reduce((s, p) => s + p[1], 0) / l.length];
  };
  const [low, high] = [middle((c) => c.down), middle((c) => c.up)];
  const flow = unit(low, high);
  const center: V = [(low[0] + high[0]) / 2, (low[1] + high[1]) / 2];
  const level = (poly: P[][]) => {
    const near = poly[0].map(([x, y]): V => [x - o.x - center[0], o.y - y - center[1]]).sort((p, q) => Math.hypot(...p) - Math.hypot(...q))[0];
    return near[0] * flow[0] + near[1] * flow[1] > 0 ? e.upstream : e.aval;
  };
  const large = (m: P[][][]) => m.filter((p) => area(p[0]) > 4);
  return [
    ...large(outside)
      .map((poly): Reach => ({ poly, z: level(poly) }))
      .sort((p, q) => p.z - q.z),
    ...between.flatMap((quad, chamber) =>
      large(clip.intersection(without, quad) as unknown as P[][][]).map((poly): Reach => ({ poly, z: e.chambers[chamber].level, chamber })),
    ),
  ];
}
const area = (a: P[]) =>
  Math.abs(
    a.reduce((s, p, i) => {
      const q = a[(i + 1) % a.length];
      return s + p[0] * q[1] - q[0] * p[1];
    }, 0) / 2,
  );

/** Basin edges: [ax, az, bx, bz, water level, top of the lock wall or 0, lowest level], land on the left going from a to b (top view, z down). The gates have no quay. */
export function quays(B: Reach[], structures: Structures | null, o: O2): number[][] {
  const e = structures?.lock;
  const pier = e ? toMap([...e.pier, e.pier[0]], o) : null;
  const doors: [P, P][] = e ? e.chambers.flatMap(({ down, up }) => [down, up].map((g) => toMap(across(g), o) as [P, P])) : [];
  const r: number[][] = [];
  const inWater = (p: P) => B.some((b) => inPolygon(p, b.poly));
  for (const b of B)
    for (const an of b.poly)
      for (let i = 1; i < an.length; i++) {
        let a = an[i - 1];
        let c = an[i];
        const l = dist(a, c);
        if (l < 0.05) continue;
        const m: P = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2];
        if (doors.some(([p, q]) => distSegment(m, p, q) < 0.3 && distSegment(a, p, q) < 0.4 && distSegment(c, p, q) < 0.4)) continue;
        const n: P = [-(c[1] - a[1]) / l, (c[0] - a[0]) / l];
        const g = inWater([m[0] + n[0] * 0.12, m[1] + n[1] * 0.12]);
        const d = inWater([m[0] - n[0] * 0.12, m[1] - n[1] * 0.12]);
        if (g && d) continue;
        if (g) [a, c] = [c, a];
        const onPier = pier?.some((p, k) => k > 0 && distSegment(m, pier[k - 1], p) < 0.12);
        const lowest = b.chamber === undefined ? [] : [e!.aval];
        r.push([a[0] - o.x, o.y - a[1], c[0] - o.x, o.y - c[1], b.z, onPier ? e!.trim : 0, ...lowest].map((v) => Math.round(v * 100) / 100));
      }
  return r;
}

/** Terrain cleared of a bridge deck: each point takes the relief next to it, on each side along the waterway. */
export function erase(alt: (x: number, y: number) => number, structures: Structures, o: O2, axis: V): (x: number, y: number) => number {
  const L = (structures.earthworks ?? []).map((t) => [toMap(t.poly, o)]);
  if (!L.length) return alt;
  const d: P = [axis[0], -axis[1]];
  return (x, y) => {
    const p = L.find((q) => inPolygon([x, y], q));
    if (!p) return alt(x, y);
    const goTo = (s: number) => {
      for (let k = 0.5; k < 40; k += 0.5) {
        const q: P = [x + d[0] * k * s, y + d[1] * k * s];
        if (!inPolygon(q, p)) return { k, v: alt(q[0] + d[0] * s, q[1] + d[1] * s) };
      }
      return { k: 99, v: NaN };
    };
    const a = goTo(1);
    const b = goTo(-1);
    if (Number.isNaN(a.v)) return b.v;
    if (Number.isNaN(b.v)) return a.v;
    return (a.v * b.k + b.v * a.k) / (a.k + b.k);
  };
}

export interface Wall {
  p: number[][];
  side: number;
  name: string;
  mat: string;
  tint: string;
  keep?: string;
  gate?: boolean;
}
/** Retaining walls: at each meter, soil level at the top and at the bottom. `side`: 1 if the bottom is on the left. */
export function supports(alt: (x: number, y: number) => number, structures: Structures, o: O2): Wall[] {
  return (structures.retainingWalls ?? []).map((s) => {
    const q: V[] = [];
    const rank: number[] = [];
    for (let i = 1; i < s.pts.length; i++) {
      const [a, b] = [s.pts[i - 1], s.pts[i]];
      const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1])));
      for (let k = 0; k < n; k++) {
        rank.push(i - 1 + k / n);
        q.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
      }
    }
    q.push(s.pts[s.pts.length - 1]);
    rank.push(s.pts.length - 1);
    const dit = (l: number[], r: number) => {
      const i = Math.min(l.length - 2, Math.floor(r));
      return l[i] + (l[i + 1] - l[i]) * (r - i);
    };
    const lu = q.map((p, i) => {
      const u = unit(q[Math.max(0, i - 1)], q[Math.min(q.length - 1, i + 1)]);
      const n: V = [u[1], -u[0]];
      const m = (c: number) => {
        const v: number[] = [];
        for (const e of [1.5, 2, 2.5])
          for (const f of [-0.5, 0.5]) {
            const h = alt(p[0] + n[0] * e * c + u[0] * f + o.x, o.y - p[1] - n[1] * e * c - u[1] * f);
            if (!Number.isNaN(h)) v.push(h);
          }
        v.sort((a, b) => a - b);
        return v[v.length >> 1] ?? NaN;
      };
      return [m(1), m(-1)];
    });
    const side = lu.reduce((t, [g, d]) => t + (g - d || 0), 0) < 0 ? 1 : -1;
    const smoothed = (k: number) => {
      const v = lu.map((l) => l[k]);
      for (let i = 0; i < v.length; i++) if (Number.isNaN(v[i])) v[i] = v[i - 1] ?? v.find((x) => !Number.isNaN(x)) ?? 33;
      const m = v.map((_, i) => {
        const w = v.slice(Math.max(0, i - 2), i + 3).sort((a, b) => a - b);
        return w[w.length >> 1];
      });
      return m.map((_, i) => {
        const w = m.slice(Math.max(0, i - 2), i + 3);
        return w.reduce((a, b) => a + b) / w.length;
      });
    };
    const G = smoothed(0);
    const D = smoothed(1);
    return {
      p: q.map((p, i) =>
        [p[0], p[1], s.top ? dit(s.top, rank[i]) : Math.max(G[i], D[i]), s.bottom ? dit(s.bottom, rank[i]) : Math.min(G[i], D[i])].map(
          (v) => Math.round(v * 100) / 100,
        ),
      ),
      side,
      name: s.name,
      mat: s.mat,
      tint: s.tint,
      keep: s.keep,
      gate: s.gate,
    };
  });
}
/** Position of a point relative to a wall: distance and side (1 = on the left). */
export function nearWall(x: number, z: number, m: Wall): { d: number; g: number; i: number; f: number } {
  let r = { d: Infinity, g: 1, i: 0, f: 0 };
  for (let i = 1; i < m.p.length; i++) {
    const [ax, az] = m.p[i - 1];
    const [bx, bz] = m.p[i];
    const dx = bx - ax;
    const dz = bz - az;
    const l2 = dx * dx + dz * dz || 1;
    const t = ((x - ax) * dx + (z - az) * dz) / l2;
    const f = Math.max(0, Math.min(1, t));
    if ((t < -0.02 && i === 1) || (t > 1.02 && i === m.p.length - 1)) continue;
    const d = Math.hypot(x - ax - f * dx, z - az - f * dz);
    if (d < r.d) r = { d, g: (x - ax) * dz - (z - az) * dx > 0 ? 1 : -1, i, f };
  }
  return r;
}
