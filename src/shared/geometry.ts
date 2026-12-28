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
