import proj4 from "proj4";

export type P = [number, number];

// Official definition of EPSG:2154 (RGF93 v1 / Lambert-93).
proj4.defs(
  "EPSG:2154",
  "+proj=lcc +lat_0=46.5 +lon_0=3 +lat_1=49 +lat_2=44 +x_0=700000 +y_0=6600000 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs",
);
const conv = proj4("EPSG:4326", "EPSG:2154");
export const toL93 = (lon: number, lat: number): P => conv.forward([lon, lat]) as P;
export const toWGS = (x: number, y: number): P => conv.inverse([x, y]) as P;

export interface Bounds {
  xmin: number;
  ymin: number;
  xmax: number;
  ymax: number;
}

/** Cell of the national grid that holds a point: a square of `side` meters, aligned on the multiples of `side`. */
export function tileAround([x, y]: P, side: number): Bounds {
  const xmin = Math.floor(x / side) * side;
  const ymin = Math.floor(y / side) * side;
  return { xmin, ymin, xmax: xmin + side, ymax: ymin + side };
}
export const inBounds = ([x, y]: P, e: Bounds) => x >= e.xmin && x < e.xmax && y >= e.ymin && y < e.ymax;

/** Scene origin: the nearest kilometer node. Coordinates stay short, therefore precise. */
export const originOf = (e: Bounds) => ({
  x: Math.round((e.xmin + e.xmax) / 2000) * 1000,
  y: Math.round((e.ymin + e.ymax) / 2000) * 1000,
});

/** Bounds in degrees that fully contain the Lambert-93 bounds. */
export function boundsWGS(bounds: Bounds) {
  const corners = [
    toWGS(bounds.xmin, bounds.ymin),
    toWGS(bounds.xmax, bounds.ymin),
    toWGS(bounds.xmax, bounds.ymax),
    toWGS(bounds.xmin, bounds.ymax),
  ];
  const lon = corners.map((c) => c[0]);
  const lat = corners.map((c) => c[1]);
  return { west: Math.min(...lon), south: Math.min(...lat), east: Math.max(...lon), north: Math.max(...lat) };
}

export const dist = (a: P, b: P) => Math.hypot(a[0] - b[0], a[1] - b[1]);

export function signedArea(a: P[]) {
  let s = 0;
  for (let i = 0; i < a.length; i++) {
    const p = a[i];
    const q = a[(i + 1) % a.length];
    s += p[0] * q[1] - q[0] * p[1];
  }
  return s / 2;
}

export function inRing(p: P, a: P[]) {
  let within = false;
  for (let i = 0, j = a.length - 1; i < a.length; j = i++) {
    const [xi, yi] = a[i];
    const [xj, yj] = a[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) within = !within;
  }
  return within;
}

/** Polygon = [outline, ...inner courtyards]. */
export const inPolygon = (p: P, poly: P[][]) => inRing(p, poly[0]) && !poly.slice(1).some((t) => inRing(p, t));

export function distSegment(p: P, a: P, b: P) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  return dist(p, [a[0] + t * dx, a[1] + t * dy]);
}

export function crossed(a: P, b: P, c: P, d: P) {
  const o = (p: P, q: P, r: P) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
}

/** Removes the closing point and merges sides aligned within `tolerance` meters. */
export function simplifyRing(ring: P[], tolerance = 0.25): P[] {
  const a = ring.slice();
  if (a.length > 1 && dist(a[0], a[a.length - 1]) < 0.01) a.pop();
  for (let change = true; change && a.length > 3; ) {
    change = false;
    for (let i = 0; i < a.length; i++) {
      const p = a[(i + a.length - 1) % a.length];
      const q = a[(i + 1) % a.length];
      if (distSegment(a[i], p, q) < tolerance) {
        a.splice(i, 1);
        change = true;
        break;
      }
    }
  }
  return a;
}

/** Polygons (in Lambert-93) of a GeoJSON geometry in degrees. */
export function polygons(g: any): P[][][] {
  const list = g?.type === "Polygon" ? [g.coordinates] : g?.type === "MultiPolygon" ? g.coordinates : [];
  return list.map((poly: any) => poly.map((an: any) => an.map((c: number[]) => toL93(c[0], c[1]))));
}
export function lines(g: any): P[][] {
  const list = g?.type === "LineString" ? [g.coordinates] : g?.type === "MultiLineString" ? g.coordinates : [];
  return list.map((l: any) => l.map((c: number[]) => toL93(c[0], c[1])));
}
export const truncate = (p: P): P => [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100];
