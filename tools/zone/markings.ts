import sharp from "sharp";
import type { P } from "./geo.ts";

interface Lane {
  pts: P[];
  width: number;
}
/** Road paint surveyed on the aerial photo: strokes lighter than the tarmac and narrower than 90 cm (crossings, center lines, zebras). Returns segments [ax, ay, bx, by, width, kind], in meters from the north-west corner; kind: 0 white, 1 yellow, 2 pedestrian crossing band. */
export async function markings(photo: string, e: { xmin: number; ymin: number; xmax: number; ymax: number }, lanes: Lane[]): Promise<number[][]> {
  const m0 = await sharp(photo).metadata();
  const W = m0.width! * 2;
  const H = m0.height! * 2;
  const px = W / (e.xmax - e.xmin);
  const { data } = await sharp(photo).removeAlpha().resize(W, H, { kernel: "cubic" }).blur(0.7).raw().toBuffer({ resolveWithObject: true });
  const n = W * H;
  const L = new Uint8Array(n);
  const S = new Uint8Array(n);
  for (let k = 0, o = 0; k < n; k++, o += 3) {
    const a = data[o];
    const b = data[o + 1];
    const c = data[o + 2];
    const mi = Math.min(a, b, c);
    L[k] = mi;
    S[k] = Math.max(a, b, c) - mi;
  }
  // Carriageways, pulled in by 40 cm at the edge: the light curb is not paint
  const R = new Uint8Array(n);
  for (const { pts, width } of lanes)
    for (let i = 1; i < pts.length; i++) {
      const w = (width / 2 - 0.4) * px;
      const ax = (pts[i - 1][0] - e.xmin) * px;
      const ay = (e.ymax - pts[i - 1][1]) * px;
      const bx = (pts[i][0] - e.xmin) * px;
      const by = (e.ymax - pts[i][1]) * px;
      const dx = bx - ax;
      const dy = by - ay;
      const l2 = dx * dx + dy * dy || 1;
      for (let y = Math.max(0, Math.floor(Math.min(ay, by) - w)); y <= Math.min(H - 1, Math.max(ay, by) + w); y++)
        for (let x = Math.max(0, Math.floor(Math.min(ax, bx) - w)); x <= Math.min(W - 1, Math.max(ax, bx) + w); x++) {
          const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2));
          if ((x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2 < w * w) R[y * W + x] = 1;
        }
    }
  const disque = (r: number) => {
    const l: number[] = [];
    for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r + 0.5) l.push(y * W + x);
    return l;
  };
  const D = disque(4);
  const margin = 9;
  const inside = (k: number) => {
    const x = k % W;
    const y = (k / W) | 0;
    return x > margin && y > margin && x < W - margin && y < H - margin;
  };
  const near = new Uint8Array(n);
  for (let k = 0; k < n; k++) if (R[k] && inside(k)) for (const d of D) near[k + d] = 1;
  const er = new Uint8Array(n);
  const ou = new Uint8Array(n);
  for (let k = 0; k < n; k++)
    if (near[k] && inside(k)) {
      let m = 255;
      for (const d of D) if (L[k + d] < m) m = L[k + d];
      er[k] = m;
    }
  for (let k = 0; k < n; k++)
    if (R[k] && inside(k)) {
      let m = 0;
      for (const d of D) if (er[k + d] > m) m = er[k + d];
      ou[k] = m;
    }
  // Large light patches: white car bodies, discarded with their surroundings
  const thick = new Uint8Array(n);
  const G = disque(8);
  for (let k = 0; k < n; k++) if (R[k] && ou[k] > 158 && inside(k)) for (const d of G) thick[k + d] = 1;
  const F = new Uint8Array(n);
  for (let k = 0; k < n; k++)
    if (R[k] && !thick[k] && inside(k)) {
      const c = (L[k] - ou[k]) / (ou[k] + 22);
      const a = Math.min(1, Math.max(0, (c - 0.13) / 0.17)) * Math.min(1, Math.max(0, (52 - S[k]) / 16));
      F[k] = Math.round(a * 255);
    }
  // Each patch becomes one or more straight strokes; the parallel bands of a crossing are put back in step.
  const seen = new Uint8Array(n);
  const strokes: Stroke[] = [];
  for (let k0 = 0; k0 < n; k0++) {
    if (seen[k0] || F[k0] < 90) continue;
    const l = [k0];
    seen[k0] = 1;
    let x0 = 1e9;
    let x1 = 0;
    let y0 = 1e9;
    let y1 = 0;
    for (let q = 0; q < l.length; q++) {
      const k = l[q];
      const x = k % W;
      const y = (k / W) | 0;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
      for (const d of [1, -1, W, -W, W + 1, W - 1, -W + 1, -W - 1])
        if (!seen[k + d] && F[k + d] >= 90) {
          seen[k + d] = 1;
          l.push(k + d);
        }
    }
    if (l.length < 22 || Math.hypot(x1 - x0, y1 - y0) < 8) continue;
    let ja = 0;
    for (const k of l) ja += (data[k * 3] + data[k * 3 + 1]) / 2 - data[k * 3 + 2];
    ja /= l.length;
    for (const t of cutout(l.map((k) => [k % W, (k / W) | 0, F[k] / 255] as Pix))) strokes.push({ ...t, yellow: ja > 17 });
  }
  const ground = (x: number, y: number) => {
    const i = Math.round(x);
    const j = Math.round(y);
    return i >= 0 && j >= 0 && i < W && j < H && R[j * W + i] === 1;
  };
  const r = regularize(strokes, px, ground);
  const m = (v: number) => Math.round(v * 100) / 100;
  return r.map((t) => [m(t.a[0] / px), m(t.a[1] / px), m(t.b[0] / px), m(t.b[1] / px), m(t.w), t.yellow ? 1 : t.pedestrian ? 2 : 0]);
}
type Pix = [number, number, number];
interface Stroke {
  a: P;
  b: P;
  w: number;
  yellow?: boolean;
  pedestrian?: boolean;
}
/** Main axis of a weighted point cloud: center, direction, useful length and mean width. */
function axis(l: Pix[]) {
  let s = 0;
  let x = 0;
  let y = 0;
  for (const [a, b, w] of l) {
    s += w;
    x += a * w;
    y += b * w;
  }
  x /= s;
  y /= s;
  let xx = 0;
  let yy = 0;
  let xy = 0;
  for (const [a, b, w] of l) {
    xx += (a - x) ** 2 * w;
    yy += (b - y) ** 2 * w;
    xy += (a - x) * (b - y) * w;
  }
  const an = 0.5 * Math.atan2(2 * xy, xx - yy);
  const d: P = [Math.cos(an), Math.sin(an)];
  const t = l.map(([a, b]) => (a - x) * d[0] + (b - y) * d[1]).sort((p, q) => p - q);
  const c = Math.min(3, Math.floor(l.length * 0.012));
  const t0 = t[c] - 0.5;
  const t1 = t[t.length - 1 - c] + 0.5;
  const u = l.map(([a, b]) => -(a - x) * d[1] + (b - y) * d[0]);
  return { x, y, d, t0, t1, L: t1 - t0, w: s / (t1 - t0), e: Math.max(...u) - Math.min(...u) };
}
function cutout(l: Pix[]): Stroke[] {
  const done = (q: ReturnType<typeof axis>): Stroke => ({
    a: [q.x + q.d[0] * q.t0, q.y + q.d[1] * q.t0],
    b: [q.x + q.d[0] * q.t1, q.y + q.d[1] * q.t1],
    w: q.w / 10,
  });
  const everything = axis(l);
  if (everything.L > everything.w * 1.9 && everything.e < everything.w * 1.75 + 1.5) return [done(everything)];
  const r: Stroke[] = [];
  let rest = l;
  for (let turn = 0; turn < 60 && rest.length > 16; turn++) {
    let best: { l: Pix[]; q: ReturnType<typeof axis> } | null = null;
    for (let k = 0; k < 60; k++) {
      const an = (k * Math.PI) / 60;
      const c = Math.cos(an);
      const s = Math.sin(an);
      const tub = new Map<number, number>();
      for (const [x, y, w] of rest) {
        const q = Math.round(-x * s + y * c);
        tub.set(q, (tub.get(q) ?? 0) + w);
      }
      let q0 = 0;
      let v0 = 0;
      for (const q of tub.keys()) {
        const v = (tub.get(q - 1) ?? 0) + tub.get(q)! + (tub.get(q + 1) ?? 0);
        if (v > v0) {
          v0 = v;
          q0 = q;
        }
      }
      if (best && v0 < best.q.L * 0.8) continue;
      const pr = rest
        .filter(([x, y]) => Math.abs(-x * s + y * c - q0) < 1.9)
        .map((p) => [p[0] * c + p[1] * s, p] as [number, Pix])
        .sort((a, b) => a[0] - b[0]);
      let i0 = 0;
      for (let i = 1; i <= pr.length; i++)
        if (i === pr.length || pr[i][0] - pr[i - 1][0] > 3.2) {
          const run = pr.slice(i0, i).map((v) => v[1]);
          i0 = i;
          if (run.length < 9) continue;
          const q = axis(run);
          if (q.L > run.length * 1.4) continue;
          if (!best || q.L > best.q.L) best = { l: run, q };
        }
    }
    if (!best || best.q.L < 8) break;
    let q = best.q;
    const inside = (p: Pix, e: number, m: number) => {
      const t = (p[0] - q.x) * q.d[0] + (p[1] - q.y) * q.d[1];
      return t > q.t0 - m && t < q.t1 + m && Math.abs(-(p[0] - q.x) * q.d[1] + (p[1] - q.y) * q.d[0]) < e;
    };
    q = axis(rest.filter((p) => inside(p, 2.6, 0.6)));
    if (q.L < 8) break;
    r.push(done(q));
    const av = rest.length;
    rest = rest.filter((p) => !inside(p, Math.max(2, q.w / 2 + 1.1), 1));
    if (rest.length === av) break;
  }
  return r;
}
/** Crossings put back in step with their paint, aligned strokes joined, smudges discarded. */
function regularize(l: Stroke[], px: number, road: (x: number, y: number) => boolean): Stroke[] {
  const dir = (t: Stroke): P => {
    const L = Math.hypot(t.b[0] - t.a[0], t.b[1] - t.a[1]) || 1;
    return [(t.b[0] - t.a[0]) / L, (t.b[1] - t.a[1]) / L];
  };
  const long = (t: Stroke) => Math.hypot(t.b[0] - t.a[0], t.b[1] - t.a[1]) / px;
  const midpoint = (t: Stroke): P => [(t.a[0] + t.b[0]) / 2, (t.a[1] + t.b[1]) / 2];
  const cos = (a: P, b: P) => Math.abs(a[0] * b[0] + a[1] * b[1]);
  const wide = l.filter((t) => t.w > 0.27 && t.w < 1 && long(t) > 1.3 && long(t) < 5);
  const g = wide.map((_, i) => i);
  const root = (k: number): number => {
    let r = k;
    while (g[r] !== r) r = g[r];
    g[k] = r;
    return r;
  };
  const outputs: Stroke[] = [];
  wide.forEach((t, i) => {
    wide.forEach((u, j) => {
      if (j <= i || cos(dir(t), dir(u)) < 0.965) return;
      const a = midpoint(t);
      const b = midpoint(u);
      const d = dir(t);
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const v = Math.abs(dx * d[0] + dy * d[1]) / px;
      const e = Math.abs(-dx * d[1] + dy * d[0]) / px;
      if (e > 0.6 && e < 2.5 && v < 1.2) g[root(i)] = root(j);
    });
  });
  const groups = new Map<number, Stroke[]>();
  wide.forEach((t, i) => {
    (groups.get(root(i)) ?? groups.set(root(i), []).get(root(i))!).push(t);
  });
  const taken = new Set<Stroke>();
  const med = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1];
  const zones: { c: P; r: number }[] = [];
  for (const G of groups.values()) {
    if (G.length < 3) continue;
    let cx = 0;
    let sy = 0;
    for (const t of G) {
      const d = dir(t);
      const a = 2 * Math.atan2(d[1], d[0]);
      cx += Math.cos(a) * long(t);
      sy += Math.sin(a) * long(t);
    }
    const an = Math.atan2(sy, cx) / 2;
    const v: P = [Math.cos(an), Math.sin(an)];
    const u: P = [-v[1], v[0]];
    const pos = G.map((t) => {
      const m = midpoint(t);
      return { s: (m[0] * u[0] + m[1] * u[1]) / px, c: (m[0] * v[0] + m[1] * v[1]) / px, L: long(t) };
    }).sort((a, b) => a.s - b.s);
    const ec = pos
      .slice(1)
      .map((p, i) => p.s - pos[i].s)
      .filter((e) => e > 0.7 && e < 1.45);
    if (!ec.length) continue;
    let p0 = med(ec);
    const k = [0];
    for (let i = 1; i < pos.length; i++) k.push(k[i - 1] + Math.max(1, Math.round((pos[i].s - pos[i - 1].s) / p0)));
    const fit = (y: number[]) => {
      const n = k.length;
      const mx = k.reduce((a, b) => a + b) / n;
      const my = y.reduce((a, b) => a + b) / n;
      let a = 0;
      let b = 0;
      k.forEach((q, i) => {
        a += (q - mx) * (y[i] - my);
        b += (q - mx) ** 2;
      });
      const e = b ? a / b : 0;
      return [my - e * mx, e];
    };
    const [s0, ps] = fit(pos.map((p) => p.s));
    const [c0, pc] = fit(pos.map((p) => p.c));
    p0 = ps;
    const L = Math.min(4, Math.max(2.4, med(pos.map((p) => p.L)) + 0.25));
    const center = (q: number): P => {
      const s = s0 + ps * q;
      const c = c0 + pc * q;
      return [(u[0] * s + v[0] * c) * px, (u[1] * s + v[1] * c) * px];
    };
    let a = 0;
    let b = k[k.length - 1];
    while (a > -9 && road(...center(a - 1))) a--;
    while (b < a + 40 && road(...center(b + 1))) b++;
    for (let q = a; q <= b; q++) {
      const m = center(q);
      const h = (L * px) / 2;
      outputs.push({ a: [m[0] - v[0] * h, m[1] - v[1] * h], b: [m[0] + v[0] * h, m[1] + v[1] * h], w: 0.5, pedestrian: true });
    }
    const A = center(a);
    const B = center(b);
    zones.push({ c: [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2], r: Math.hypot(A[0] - B[0], A[1] - B[1]) / 2 / px + L / 2 });
    for (const t of G) taken.add(t);
  }
  // Lines: joining aligned pieces
  let finals = l.filter((t) => !taken.has(t) && t.w < 0.75 && long(t) > 0.75);
  for (let ok = true; ok; ) {
    ok = false;
    finals.sort((a, b) => long(b) - long(a));
    outer: for (let i = 0; i < finals.length; i++)
      for (let j = i + 1; j < finals.length; j++) {
        const t = finals[i];
        const u = finals[j];
        const d = dir(t);
        if (cos(d, dir(u)) < (long(u) > 1.5 ? 0.994 : 0.97)) continue;
        const s = [t.a, t.b, u.a, u.b].map((p) => ((p[0] - t.a[0]) * d[0] + (p[1] - t.a[1]) * d[1]) / px);
        const e = [u.a, u.b].map((p) => Math.abs(-(p[0] - t.a[0]) * d[1] + (p[1] - t.a[1]) * d[0]) / px);
        if (Math.max(...e) > 0.24) continue;
        const L = s[1];
        const u0 = Math.min(s[2], s[3]);
        const u1 = Math.max(s[2], s[3]);
        const hole = Math.max(u0 - L, -u1);
        if (hole > 1.05) continue;
        const q = [t.a, t.b, u.a, u.b];
        const a = q[s.indexOf(Math.min(...s))];
        const b = q[s.indexOf(Math.max(...s))];
        finals[i] = { a, b, w: (t.w * long(t) + u.w * long(u)) / (long(t) + long(u)), yellow: t.yellow };
        finals.splice(j, 1);
        ok = true;
        break outer;
      }
  }
  const nearTo = (t: Stroke) =>
    finals.some((u) => u !== t && long(u) > 1.6 && [u.a, u.b].some((p) => [t.a, t.b].some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 3.4 * px)));
  finals = finals.filter(
    (t) =>
      (long(t) > 1.5 || (long(t) > 0.9 && t.w < 0.4 && nearTo(t))) &&
      !zones.some((z) => Math.hypot(midpoint(t)[0] - z.c[0], midpoint(t)[1] - z.c[1]) / px < z.r && long(t) < 3.2),
  );
  for (const t of finals) outputs.push({ ...t, w: t.w > 0.36 ? 0.5 : Math.min(0.2, Math.max(0.11, t.w - 0.07)) });
  return outputs;
}
