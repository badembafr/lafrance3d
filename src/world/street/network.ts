import type { Zone } from "../../data/zone.ts";
import { inFrame, type V2 } from "../../shared/coordinates.ts";
import { d2, projected } from "../../shared/geometry.ts";

export interface Street {
  pts: V2[];
  name: string | null;
  l: number;
  direction: string;
  doubled: boolean;
  road: boolean;
  /** As the BD TOPO names it, such as "Route à 2 chaussées". */
  nature?: string;
}
/** Streets on the ground, in scene coordinates. `l`: displayed width of the carriageway. */
export function streets(zone: Zone): Street[] {
  return zone.roads
    .filter((r) => r.level === 0)
    .map((r) => ({
      pts: r.pts.slice(),
      name: r.name,
      l: r.carriageway ?? Math.max(3.4, Math.min(18, (r.width ?? 4) + (r.direction === "Double sens" ? 1.6 : 1))),
      direction: r.direction,
      doubled: r.direction === "Double sens",
      road: !/Sentier|Escalier|empierr|Chemin/.test(r.nature),
      nature: r.nature,
    }));
}
export function closest(p: V2, rs: Street[]) {
  let m = { d: Infinity, q: p, heading: 0, r: rs[0] };
  for (const street of rs)
    for (let i = 1; i < street.pts.length; i++) {
      const k = projected(p, street.pts[i - 1], street.pts[i]);
      if (k.d < m.d) m = { ...k, r: street };
    }
  return m;
}

/** Realigns a two-way street on its real axis, surveyed on the photo: [x, z, offsets to the right of cars southbound and northbound, then of bikes]. The streets that join it follow. */
export function straighten(zone: Zone, name: string, axis: number[][]) {
  const key = (p: V2) => `${Math.round(p[0] * 10)},${Math.round(p[1] * 10)}`;
  const brandNew = new Map<string, V2>();
  const en = (y: number) => {
    let i = 1;
    while (i < axis.length - 1 && axis[i][1] < y) i++;
    const a = axis[i - 1];
    const b = axis[i];
    const k = Math.max(0, Math.min(1, (y - a[1]) / (b[1] - a[1])));
    return a.map((v, q) => v + (b[q] - v) * k);
  };
  const inside = (y: number) => y > axis[0][1] - 1 && y < axis[axis.length - 1][1] + 1;
  const R = zone.roads;
  for (const r of R)
    if (r.name === name && r.direction === "Double sens" && r.level === 0) {
      const P = r.pts.slice();
      if (!P.some((p) => inside(p[1]))) continue;
      for (const p of P)
        if (inside(p[1])) {
          const a = en(p[1]);
          if (Math.abs(a[0] - p[0]) < 6) brandNew.set(key(p), [a[0], p[1]]);
        }
      r.offsets = P.map((p) => en(p[1]).slice(2));
    }
  for (const r of R) r.pts = r.pts.map((p) => brandNew.get(key(p)) ?? p);
}

/** Continuous line, sampled every meter. */
export class Line {
  readonly p: V2[] = [];
  constructor(pts: V2[]) {
    for (let i = 1; i < pts.length; i++) {
      const L = d2(pts[i - 1], pts[i]);
      const n = Math.max(1, Math.round(L));
      for (let k = 0; k < n; k++)
        this.p.push([pts[i - 1][0] + ((pts[i][0] - pts[i - 1][0]) * k) / n, pts[i - 1][1] + ((pts[i][1] - pts[i - 1][1]) * k) / n]);
    }
    this.p.push(pts[pts.length - 1]);
    for (let t = 0; t < 6; t++)
      for (let i = 1; i < this.p.length - 1; i++)
        this.p[i] = [(this.p[i - 1][0] + 2 * this.p[i][0] + this.p[i + 1][0]) / 4, (this.p[i - 1][1] + 2 * this.p[i][1] + this.p[i + 1][1]) / 4];
  }
  get L() {
    return this.p.length - 1;
  }
  en(s: number) {
    const i = Math.max(0, Math.min(this.p.length - 2, Math.floor(s)));
    const f = s - i;
    const a = this.p[i];
    const b = this.p[i + 1];
    return { x: a[0] + (b[0] - a[0]) * f, z: a[1] + (b[1] - a[1]) * f, heading: Math.atan2(b[1] - a[1], b[0] - a[0]) };
  }
  /** Called hundreds of thousands of times while a district loads: no square root and no function call per point. */
  chainage([x, z]: V2) {
    let m = Infinity;
    let s = 0;
    for (let i = 0; i < this.p.length; i++) {
      const q = this.p[i];
      const d = (q[0] - x) * (q[0] - x) + (q[1] - z) * (q[1] - z);
      if (d < m) {
        m = d;
        s = i;
      }
    }
    return { s, d: Math.sqrt(m) };
  }
}

/** OpenStreetMap tram tracks, joined end to end in their direction of travel and limited to the loaded zone. */
/** `limits`: extends the tracks outside the zone, up to this scene rectangle [x min, z min, x max, z max]. */
export function tramTracks(zone: Pick<Zone, "osm" | "frame">, limits?: number[]): Line[] {
  const within = (p: V2) => (limits ? inFrame(p, { x0: limits[0], z0: limits[1], x1: limits[2], z1: limits[3] }) : inFrame(p, zone.frame, 1));
  let v = zone.osm.filter((o) => o.tags.railway === "tram" && o.pts.length > 1 && o.tags.oneway === "yes").map((o) => o.pts);
  for (let ok = true; ok; ) {
    ok = false;
    for (let i = 0; i < v.length && !ok; i++)
      for (let j = 0; j < v.length && !ok; j++)
        if (i !== j && d2(v[i][v[i].length - 1], v[j][0]) < 0.3) {
          const u = [...v[i], ...v[j].slice(1)];
          v = v.filter((_, k) => k !== i && k !== j);
          v.push(u);
          ok = true;
        }
  }
  return v
    .map((p) => {
      const l = new Line(p).p;
      const a = l.findIndex(within);
      let b = l.length - 1;
      while (b > a && !within(l[b])) b--;
      return a >= 0 && b - a > 60 ? new Line(l.slice(a, b + 1)) : null;
    })
    .filter((line): line is Line => !!line);
}
