import type { V2 } from "./coordinates.ts";

export const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
/** Brings an angle back between half a turn left and half a turn right. */
export const wrapAngle = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));
export const d2 = (a: V2, b: V2) => Math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2); // several times faster than Math.hypot

/** Point of segment [a, b] closest to p, its distance, and the heading of the segment. */
export function projected(p: V2, a: V2, b: V2) {
  const ex = b[0] - a[0];
  const ey = b[1] - a[1];
  const u = clamp(((p[0] - a[0]) * ex + (p[1] - a[1]) * ey) / (ex * ex + ey * ey || 1), 0, 1);
  const q: V2 = [a[0] + u * ex, a[1] + u * ey];
  return { q, t: u, d: d2(p, q), heading: Math.atan2(ey, ex) };
}

export function inRing([x, y]: V2, ring: V2[]) {
  let within = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) within = !within;
  }
  return within;
}

/** Polygon = [outline, ...inner courtyards]. */
export const inPolygon = (p: V2, polygon: V2[][]) => inRing(p, polygon[0]) && !polygon.slice(1).some((hole) => inRing(p, hole));

/** Direction and left normal at each point, with the miter stretch at corners. */
export function miters(l: number[][]) {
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

/**
 * Closest point of a line: its distance `d`, the rank `i` of the stretch that holds it, how far along this stretch it is, `f`, from 0 to 1, and the side of the line where
 * `p` stands: 1 on its left, -1 on its right. `past`: how far `p` is beyond an end of the line, along it.
 */
export function besideLine(p: V2, line: number[][]) {
  let found = { d: Infinity, side: 1, i: 0, f: 0, past: 0 };
  const last = line.length - 1;
  /** Left of a stretch, as a unit vector. */
  const left = (i: number): V2 => {
    const [dx, dz] = [line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]];
    const l = Math.hypot(dx, dz) || 1;
    return [dz / l, -dx / l];
  };
  for (let i = 1; i <= last; i++) {
    const [ax, az] = line[i - 1];
    const [dx, dz] = [line[i][0] - ax, line[i][1] - az];
    const l2 = dx * dx + dz * dz || 1;
    const t = ((p[0] - ax) * dx + (p[1] - az) * dz) / l2;
    const f = clamp(t, 0, 1);
    const [ox, oz] = [p[0] - ax - f * dx, p[1] - az - f * dz];
    const d = Math.hypot(ox, oz);
    if (d >= found.d) continue;
    // At a corner, one stretch alone may see the point on the wrong side: both decide.
    const n = left(i);
    const other = t < 0 && i > 1 ? left(i - 1) : t > 1 && i < last ? left(i + 1) : [0, 0];
    const past = (t < 0 && i === 1 ? -t : t > 1 && i === last ? t - 1 : 0) * Math.sqrt(l2);
    found = { d, side: ox * (n[0] + other[0]) + oz * (n[1] + other[1]) > 0 ? 1 : -1, i, f, past };
  }
  return found;
}

/** Smallest convex outline that holds every point. */
export function hull(points: V2[]): V2[] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (l: V2[]) => {
    const kept: V2[] = [];
    for (const p of l) {
      for (let n = kept.length; n > 1; n = kept.length) {
        const [a, b] = [kept[n - 2], kept[n - 1]];
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break;
        kept.pop();
      }
      kept.push(p);
    }
    return kept.slice(0, -1);
  };
  return [...half(sorted), ...half(sorted.reverse())];
}
/** How far a point may go along `u`, a unit vector, before it meets the segment `a`-`b`. A segment that starts from the point itself does not stop it. */
export function untilWall(p: V2, u: V2, a: V2, b: V2) {
  const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
  const cross = u[0] * dz - u[1] * dx;
  if (Math.abs(cross) < 1e-6) return Number.POSITIVE_INFINITY;
  const [px, pz] = [a[0] - p[0], a[1] - p[1]];
  const far = (px * dz - pz * dx) / cross;
  const share = (px * u[1] - pz * u[0]) / cross;
  return far > 0.02 && share >= 0 && share <= 1 ? far : Number.POSITIVE_INFINITY;
}
