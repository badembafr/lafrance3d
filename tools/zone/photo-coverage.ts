import { crossed, dist, inPolygon, type P, signedArea, simplifyRing } from "./geo.ts";

export interface Building {
  id: string;
  polys: P[][][];
  [k: string]: unknown;
}
export interface PhotoView {
  id: string;
  p: P;
  az: number | null;
  fov: number;
  date: string;
}
export interface Facade {
  id: string;
  bat: string;
  a: P;
  b: P;
  n: P;
  length: number;
  /** Share of the facade seen from a street, from 0 to 1. */
  street: number;
  state: "good" | "partial" | "none";
  /** Share of the facade seen close and head-on by at least one photo. */
  part: number;
  photos: { id: string; part: number }[];
  /** Where to stand to photograph it, if it is missing. */
  from: P | null;
}

const RANGE = 40;
const MESH_DATA = 20;

/** Spatial index of the walls, to know whether a building hides the view. */
export class Walls {
  private cells = new Map<string, Set<number>>();
  private walls: [P, P][] = [];
  constructor(builds: Building[]) {
    for (const building of builds)
      for (const poly of building.polys)
        for (const an of poly)
          for (let i = 0; i < an.length; i++) {
            const a = an[i];
            const c = an[(i + 1) % an.length];
            if (dist(a, c) < 0.01) continue;
            const k = this.walls.push([a, c]) - 1;
            for (const key of this.traverse(a, c)) (this.cells.get(key) ?? this.cells.set(key, new Set()).get(key)!).add(k);
          }
  }
  private *traverse(a: P, b: P) {
    for (let x = Math.floor(Math.min(a[0], b[0]) / MESH_DATA); x <= Math.floor(Math.max(a[0], b[0]) / MESH_DATA); x++)
      for (let y = Math.floor(Math.min(a[1], b[1]) / MESH_DATA); y <= Math.floor(Math.max(a[1], b[1]) / MESH_DATA); y++) yield `${x},${y}`;
  }
  isFree(a: P, b: P) {
    for (const key of this.traverse(a, b)) for (const k of this.cells.get(key) ?? []) if (crossed(a, b, ...this.walls[k])) return false;
    return true;
  }
}

/** Points every `step` meters along a line. */
export function milestones(line: P[], stride: number): P[] {
  const r: P[] = [];
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i];
    const b = line[i + 1];
    const n = Math.max(1, Math.ceil(dist(a, b) / stride));
    for (let k = 0; k < n; k++) r.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  if (line.length) r.push(line[line.length - 1]);
  return r;
}

const angleGap = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);
/** Azimuth in degrees from north, clockwise. */
export const azimuth = (a: P, b: P) => (Math.atan2(b[0] - a[0], b[1] - a[1]) * 180) / Math.PI;

export function analyzeFacades(builds: Building[], axes: P[][], photos: PhotoView[], within: (p: P) => boolean): Facade[] {
  const walls = new Walls(builds);
  const boxes = builds.map((building) => {
    const pts = building.polys.flatMap((p) => p[0]);
    return {
      b: building,
      x0: Math.min(...pts.map((p) => p[0])),
      x1: Math.max(...pts.map((p) => p[0])),
      y0: Math.min(...pts.map((p) => p[1])),
      y1: Math.max(...pts.map((p) => p[1])),
    };
  });
  const occupied = (p: P) =>
    boxes.some((o) => p[0] >= o.x0 && p[0] <= o.x1 && p[1] >= o.y0 && p[1] <= o.y1 && o.b.polys.some((q) => inPolygon(p, q)));
  const streets = axes.flatMap((l) => milestones(l, 4));
  const output: Facade[] = [];

  for (const bat of builds)
    bat.polys.forEach((poly, ip) => {
      let an = simplifyRing(poly[0]);
      if (an.length < 3) return;
      if (signedArea(an) < 0) an = an.reverse(); // counterclockwise: the outside is on the right
      an.forEach((a, i) => {
        const b = an[(i + 1) % an.length];
        const L = dist(a, b);
        const middle: P = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        if (L < 2 || !within(middle)) return;
        const n: P = [(b[1] - a[1]) / L, -(b[0] - a[0]) / L];
        const nb = Math.max(1, Math.round(L / 2));
        // Points 30 cm in front of the wall; those touching a neighboring building are party walls.
        const ahead: P[] = [];
        for (let k = 0; k < nb; k++) {
          const t = (k + 0.5) / nb;
          const s: P = [a[0] + (b[0] - a[0]) * t + n[0] * 0.3, a[1] + (b[1] - a[1]) * t + n[1] * 0.3];
          if (!occupied(s)) ahead.push(s);
        }
        if (ahead.length / nb < 0.2) return;

        const sees = (o: P, s: P, minCos: number) => {
          const d = dist(o, s);
          return d > 2 && d < RANGE && ((o[0] - s[0]) * n[0] + (o[1] - s[1]) * n[1]) / d > minCos && walls.isFree(o, s);
        };
        const nearbyStreets = streets.filter((r) => dist(r, middle) < RANGE + L / 2);
        const seenFromStreet = ahead.filter((s) => nearbyStreets.some((r) => sees(r, s, 0.17)));
        if (seenFromStreet.length / nb < 0.2) return;

        const coverings = new Set<number>();
        const useful: { id: string; part: number }[] = [];
        for (const ph of photos) {
          if (dist(ph.p, middle) > RANGE + L / 2) continue;
          if (ph.az === null && ph.fov < 360) continue;
          let c = 0;
          seenFromStreet.forEach((s, k) => {
            if (ph.fov < 360 && angleGap(azimuth(ph.p, s), ph.az!) > ph.fov / 2) return;
            if (!sees(ph.p, s, 0.5)) return; // 60° off-axis at most
            c++;
            coverings.add(k);
          });
          if (c) useful.push({ id: ph.id, part: +(c / seenFromStreet.length).toFixed(2) });
        }
        const dates = new Map(photos.map((p) => [p.id, p.date]));
        useful.sort((x, y) => y.part - x.part || dates.get(y.id)!.localeCompare(dates.get(x.id)!));
        const part = coverings.size / seenFromStreet.length;
        const state = part >= 0.8 ? "good" : part >= 0.25 ? "partial" : "none";
        let from: P | null = null;
        if (state !== "good") {
          const note = (r: P) =>
            Math.abs(dist(r, middle) - 12) + 30 * (1 - ((r[0] - middle[0]) * n[0] + (r[1] - middle[1]) * n[1]) / dist(r, middle));
          const frontMiddle: P = [middle[0] + n[0] * 0.3, middle[1] + n[1] * 0.3];
          from = nearbyStreets.filter((r) => sees(r, frontMiddle, 0.17)).sort((x, y) => note(x) - note(y))[0] ?? null;
        }
        output.push({
          id: `${bat.id}/${ip}-${i}`,
          bat: bat.id,
          a,
          b,
          n,
          length: +L.toFixed(1),
          street: +(seenFromStreet.length / nb).toFixed(2),
          state,
          part: +part.toFixed(2),
          photos: useful.slice(0, 6),
          from,
        });
      });
    });
  return output;
}

/** About one photo every `step` meters along the streets: the most recent first. */
export function space<T extends { p: P; date: string; fov: number }>(photos: T[], stride: number): T[] {
  const kept: T[] = [];
  const tri = [...photos].sort((a, b) => b.date.slice(0, 4).localeCompare(a.date.slice(0, 4)) || b.fov - a.fov || a.p[0] - b.p[0]);
  for (const p of tri) if (kept.every((g) => dist(g.p, p.p) >= stride)) kept.push(p);
  return kept;
}
