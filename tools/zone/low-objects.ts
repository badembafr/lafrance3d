import { distSegment, type P } from "./geo.ts";
import type { PointCloud } from "./point-cloud.ts";

/**
 * What the LiDAR sees between the ground and 3 m (class 1): parked cars, low walls and fences.
 * Positions, lengths and heights are measured; the car model and the wall material are chosen.
 */
const G = 0.25;
export interface Vehicle {
  x: number;
  y: number;
  heading: number;
  L: number;
  h: number;
  note: number;
}
/** Do two 4.1 × 1.8 m rectangles touch? (separating axes) */
const overlaps = (a: Vehicle, b: Vehicle) => {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  for (const t of [a.heading, a.heading + Math.PI / 2, b.heading, b.heading + Math.PI / 2]) {
    const e = (v: Vehicle) => Math.abs(Math.cos(v.heading - t)) * 2.05 + Math.abs(Math.sin(v.heading - t)) * 0.88;
    if (Math.abs(dx * Math.cos(t) + dy * Math.sin(t)) > e(a) + e(b)) return false;
  }
  return true;
};
export interface LowWall {
  a: P;
  b: P;
  h: number;
}
export function lowObjects(
  pointCloud: PointCloud,
  ground: (x: number, y: number) => number,
  built: (x: number, y: number) => boolean,
  roads: { pts: number[][]; width?: number | null; nature?: string }[],
  shelters: P[],
  drivable: (p: P) => boolean,
  green: (x: number, y: number) => boolean = () => false,
) {
  const bounds = pointCloud.e;
  const l = Math.ceil((bounds.xmax - bounds.xmin) / G);
  const h = Math.ceil((bounds.ymax - bounds.ymin) / G);
  const top = new Float32Array(l * h);
  const taken = new Uint8Array(l * h);
  const pts: number[] = [];
  for (let i = 0; i < pointCloud.x.length; i++) {
    if (pointCloud.c[i] !== 1) continue;
    const x = pointCloud.x[i] + bounds.xmin;
    const y = pointCloud.y[i] + bounds.ymin;
    const d = pointCloud.z[i] - ground(x, y);
    if (!(d > 0.35 && d < 3.2) || built(x, y)) continue;
    pts.push(i, d);
    const k = Math.floor(pointCloud.y[i] / G) * l + Math.floor(pointCloud.x[i] / G);
    top[k] = Math.max(top[k], d);
  }
  const thick = new Uint8Array(l * h);
  for (let j = 1; j < h - 1; j++)
    for (let i = 1; i < l - 1; i++)
      if (top[j * l + i] && top[j * l + i] < 2.8) for (let q = -1; q <= 1; q++) for (let p = -1; p <= 1; p++) thick[(j + q) * l + i + p] = 1;
  const lu = (x: number, y: number) => {
    const i = Math.floor(x / G);
    const j = Math.floor(y / G);
    return i < 0 || j < 0 || i >= l || j >= h ? 0 : thick[j * l + i];
  };
  // Template of a car: solid inside, empty on its sides and at both ends.
  const within: P[] = [];
  const edge: P[] = [];
  for (let u = -2; u <= 2.01; u += 0.25) for (let v = -0.75; v <= 0.76; v += 0.25) within.push([u, v]);
  for (let u = -1.9; u <= 1.91; u += 0.38) for (const v of [-1.35, 1.35]) edge.push([u, v]);
  for (const u of [-2.75, 2.75]) for (const v of [-0.6, 0, 0.6]) edge.push([u, v]);
  const noteA = (x: number, y: number, a: number) => {
    const c = Math.cos(a);
    const s = Math.sin(a);
    let q = 0;
    let b = 0;
    let r = 0;
    for (const [u, v] of within) {
      q += lu(x + u * c - v * s, y + u * s + v * c);
      if (++r === 24 && q < 12) return 0;
    }
    for (const [u, v] of edge) b += lu(x + u * c - v * s, y + u * s + v * c);
    return q / within.length - 0.55 * (b / edge.length);
  };
  const candidates: Vehicle[] = [];
  const map = new Int8Array(Math.ceil(l / 8) * Math.ceil(h / 8));
  const here = (i: number, j: number) => {
    const k = (j >> 3) * Math.ceil(l / 8) + (i >> 3);
    if (!map[k]) map[k] = drivable([bounds.xmin + ((i >> 3) * 8 + 4) * G, bounds.ymin + ((j >> 3) * 8 + 4) * G]) ? 1 : -1;
    return map[k] > 0;
  };
  for (let j = 8; j < h - 8; j += 2)
    for (let i = 8; i < l - 8; i += 2) {
      if (!thick[j * l + i]) continue;
      const x = (i + 0.5) * G;
      const y = (j + 0.5) * G;
      if (!here(i, j)) continue;
      let best = 0;
      let heading = 0;
      for (let k = 0; k < 24; k++) {
        const a = (k * Math.PI) / 24;
        const n = noteA(x, y, a);
        if (n > best) {
          best = n;
          heading = a;
        }
      }
      if (best > 0.52) candidates.push({ x, y, heading, L: 0, h: 0, note: best });
    }
  const P2 = pts.length / 2;
  const choose = (candidates: Vehicle[]) => {
    candidates.sort((a, b) => b.note - a.note);
    const vehicles: Vehicle[] = [];
    for (const c of candidates) {
      if (vehicles.some((v) => overlaps(c, v))) continue;
      const co = Math.cos(c.heading);
      const si = Math.sin(c.heading);
      const hs: number[] = [];
      let u0 = 9;
      let u1 = -9;
      let v0 = 9;
      let v1 = -9;
      for (let k = 0; k < P2; k++) {
        const i = pts[k * 2];
        const dx = pointCloud.x[i] - c.x;
        const dy = pointCloud.y[i] - c.y;
        if (dx * dx + dy * dy > 11) continue;
        const u = dx * co + dy * si;
        const v = -dx * si + dy * co;
        if (Math.abs(v) < 1.05 && Math.abs(u) < 3) {
          hs.push(pts[k * 2 + 1]);
          if (Math.abs(u) < 2.9) {
            u0 = Math.min(u0, u);
            u1 = Math.max(u1, u);
          }
          v0 = Math.min(v0, v);
          v1 = Math.max(v1, v);
        }
      }
      // A real vehicle fills its whole width and mostly shows its smooth top; a wall or a bush does not.
      const bin: number[][] = Array.from({ length: 9 }, () => []);
      const side = [0, 0, 0];
      for (let k = 0; k < P2; k++) {
        const i = pts[k * 2];
        const dx = pointCloud.x[i] - c.x;
        const dy = pointCloud.y[i] - c.y;
        const u = dx * co + dy * si;
        const v = -dx * si + dy * co;
        if (Math.abs(u) < 2.2 && Math.abs(v) < 0.95) {
          bin[Math.floor((u + 2.2) / 0.49)]?.push(pts[k * 2 + 1]);
          side[v < -0.32 ? 0 : v > 0.32 ? 2 : 1]++;
        }
      }
      const early = side[0] + side[1] + side[2];
      if (early < 16 || Math.min(...side) / early < 0.13) continue;
      let upper = 0;
      for (const b of bin) {
        b.sort((p, q) => p - q);
        const m = b[Math.floor(b.length * 0.9)];
        for (const v of b) if (v > m - 0.28) upper++;
      }
      if (upper / early < 0.62) continue;
      {
        let g = 0;
        let q = 0;
        for (let u = -1.8; u < 1.9; u += 0.6)
          for (let v = -0.6; v < 0.7; v += 0.6) {
            q++;
            if (green(c.x + u * co - v * si + bounds.xmin, c.y + u * si + v * co + bounds.ymin)) g++;
          }
        if (g / q > 0.4) continue;
      }
      if (bin.filter((b) => b.length > 1).length < 7) continue;
      hs.sort((a, b) => a - b);
      if (hs.length < 18) continue;
      const p95 = hs[Math.floor(hs.length * 0.95)];
      const mi = hs[hs.length >> 1];
      if (p95 < 1.25 || p95 > 2.75 || mi < 0.6 || v1 - v0 < 1.1 || (p95 > 2.02 && (c.note < 0.72 || upper / early < 0.86))) continue;
      c.h = p95;
      c.L = Math.min(5.8, u1 - u0);
      vehicles.push(c);
    }
    return vehicles;
  };
  // Second pass: in a parking lot cars are parallel; the main orientation around decides.
  const un = choose(candidates.map((c) => ({ ...c })));
  const vehicles = choose(
    candidates.map((c) => {
      const near = un.filter((v) => Math.hypot(v.x - c.x, v.y - c.y) < 11);
      if (near.length < 3) return { ...c };
      let m = 0;
      let dom = 0;
      for (const p of near) {
        let s = 0;
        for (const q of near) s += q.note * Math.max(0, 1 - Math.abs(Math.sin(p.heading - q.heading)) * 4);
        if (s > m) {
          m = s;
          dom = p.heading;
        }
      }
      const n = noteA(c.x, c.y, dom);
      return n > 0.45 ? { ...c, heading: dom, note: n + 0.15 } : { ...c };
    }),
  );
  for (const v of vehicles) {
    const { x, y, heading } = v;
    let m = noteA(x, y, heading);
    for (const a of [-0.13, -0.065, 0, 0.065, 0.13])
      for (const u of [-0.25, 0, 0.25])
        for (const w of [-0.25, 0, 0.25]) {
          const X = x + u;
          const Y = y + w;
          const n = noteA(X, Y, heading + a);
          if (n > m + 0.004) {
            m = n;
            v.x = X;
            v.y = Y;
            v.heading = heading + a;
          }
        }
  }
  // Lane axis: a car in the middle of the road was moving on the day of the survey; it is not kept.
  const axis = (p: P) => {
    let m = 1e9;
    for (const r of roads) {
      if (/sentier|escalier|cyclable|bac|pi[ée]ton/i.test(r.nature ?? "")) continue;
      for (let k = 1; k < r.pts.length; k++)
        m = Math.min(m, distSegment(p, r.pts[k - 1] as P, r.pts[k] as P) - Math.max(0, ((r.width || 5) - 5) / 2));
    }
    return m;
  };
  const parked = vehicles.map((v) => ({ ...v, x: v.x + bounds.xmin, y: v.y + bounds.ymin }));
  const rollOn = parked.filter((v) => axis([v.x, v.y]) < 2.1);
  const fixed = parked.filter((v) => axis([v.x, v.y]) >= 2.1 && !(v.h > 2.02 && shelters.some((p) => Math.hypot(p[0] - v.x, p[1] - v.y) < 14)));
  // Walls and fences: thin bands, at least 2.5 m long, away from vehicles.
  for (const v of vehicles) {
    const co = Math.cos(v.heading);
    const si = Math.sin(v.heading);
    for (let u = -2.6; u <= 2.6; u += 0.2)
      for (let w = -1.15; w <= 1.15; w += 0.2) {
        const i = Math.floor((v.x + u * co - w * si) / G);
        const j = Math.floor((v.y + u * si + w * co) / G);
        if (i >= 0 && j >= 0 && i < l && j < h) taken[j * l + i] = 1;
      }
  }
  const solid = (x: number, y: number) => {
    const i = Math.floor(x / G);
    const j = Math.floor(y / G);
    if (i < 1 || j < 1 || i >= l - 1 || j >= h - 1) return false;
    for (let q = -1; q <= 1; q++)
      for (let p = -1; p <= 1; p++) {
        const k = (j + q) * l + i + p;
        if (top[k] > 0.5 && !taken[k]) return true;
      }
    return false;
  };
  const lowWalls: LowWall[] = [];
  const attempts: { x: number; y: number; a: number; L0: number; L1: number; n: number }[] = [];
  for (let j = 2; j < h - 2; j++)
    for (let i = 2; i < l - 2; i++) {
      const k0 = j * l + i;
      if (top[k0] < 0.5 || taken[k0]) continue;
      const x = (i + 0.5) * G;
      const y = (j + 0.5) * G;
      let best = { n: 0, a: 0, L0: 0, L1: 0 };
      for (let k = 0; k < 36; k++) {
        const a = (k * Math.PI) / 36;
        const c = Math.cos(a);
        const s = Math.sin(a);
        const goTo = (g: number) => {
          let d = 0;
          let hole = 0;
          let good = 0;
          let end = 0;
          while (hole < 4 && d < 40) {
            d += G;
            if (solid(x + g * c * d, y + g * s * d)) {
              good++;
              hole = 0;
              end = d;
            } else hole++;
          }
          return { end, good };
        };
        const p = goTo(1);
        const q = goTo(-1);
        const L = p.end + q.end;
        if (L < 2.5) continue;
        let thick = 0;
        let _t = 0;
        for (let d = -q.end; d <= p.end; d += 0.5) {
          _t++;
          if (solid(x + c * d - s * 0.95, y + s * d + c * 0.95)) thick++;
          if (solid(x + c * d + s * 0.95, y + s * d - c * 0.95)) thick++;
        }
        const n = L * ((p.good + q.good) / (L / G)) - thick * 0.45;
        if (n > best.n) best = { n, a, L0: -q.end, L1: p.end };
      }
      if (best.n > 2.2) attempts.push({ x, y, ...best });
    }
  attempts.sort((a, b) => b.n - a.n);
  for (const s of attempts) {
    if (taken[Math.floor(s.y / G) * l + Math.floor(s.x / G)]) continue;
    const c = Math.cos(s.a);
    const q = Math.sin(s.a);
    let isFree = 0;
    let t = 0;
    for (let d = s.L0; d <= s.L1; d += G) {
      t++;
      const i = Math.floor((s.x + c * d) / G);
      const j = Math.floor((s.y + q * d) / G);
      if (i >= 0 && j >= 0 && i < l && j < h && !taken[j * l + i]) isFree++;
    }
    if (isFree / t < 0.75) continue;
    // Centers the band on its points and measures its height.
    let sv = 0;
    let nb = 0;
    const hs: number[] = [];
    for (let k = 0; k < P2; k++) {
      const i = pts[k * 2];
      const dx = pointCloud.x[i] - s.x;
      const dy = pointCloud.y[i] - s.y;
      const u = dx * c + dy * q;
      const v = -dx * q + dy * c;
      if (u > s.L0 - 0.2 && u < s.L1 + 0.2 && Math.abs(v) < 0.5) {
        sv += v;
        nb++;
        hs.push(pts[k * 2 + 1]);
      }
    }
    if (nb < 8) continue;
    const v = sv / nb;
    hs.sort((a, b) => a - b);
    const ht = hs[Math.floor(hs.length * 0.85)];
    const X = s.x - q * v + bounds.xmin;
    const Y = s.y + c * v + bounds.ymin;
    const m = (s.L0 + s.L1) / 2;
    if (
      Math.min(axis([X + c * m, Y + q * m]), axis([X + c * s.L0, Y + q * s.L0]), axis([X + c * s.L1, Y + q * s.L1])) < 2.6 ||
      (s.L1 - s.L0 < 6 && drivable([X + c * m, Y + q * m]))
    )
      continue;
    let stuck = 0;
    for (let f = 0; f <= 8; f++) {
      const d = s.L0 + ((s.L1 - s.L0) * f) / 8;
      const x = X + c * d;
      const y = Y + q * d;
      if (built(x + 0.6, y) || built(x - 0.6, y) || built(x, y + 0.6) || built(x, y - 0.6)) stuck++;
    }
    if (stuck > 4) continue;
    lowWalls.push({ a: [X + c * s.L0, Y + q * s.L0], b: [X + c * s.L1, Y + q * s.L1], h: Math.min(2.6, Math.max(0.5, ht)) });
    for (let d = s.L0 - 0.3; d <= s.L1 + 0.3; d += 0.12)
      for (let w = -0.6; w <= 0.6; w += 0.12) {
        const i = Math.floor((s.x + c * d - q * w) / G);
        const j = Math.floor((s.y + q * d + c * w) / G);
        if (i >= 0 && j >= 0 && i < l && j < h) taken[j * l + i] = 1;
      }
  }
  return { parked: fixed, moving: rollOn, lowWalls };
}
