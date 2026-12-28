import clip from "polygon-clipping";
import { ShapeUtils, Vector2 } from "three";
import type { Bounds, P } from "./geo.ts";
import { quays, type Reach, type Structures } from "./structures.ts";

/** Whole centimeters, each value stored as the difference with the previous one on the same axis: compact JSON that any host can serve. */
export const centimeters = (v: number[], n = 3) => {
  const r = v.map((x) => Math.round(x * 100));
  return r.map((x, i) => (i < n ? x : x - r[i - n]));
};

/** The part of a polygon that lies in the zone. */
export function cropped(poly: P[][], e: Bounds): P[][] {
  const c = [
    [
      [e.xmin, e.ymin],
      [e.xmax, e.ymin],
      [e.xmax, e.ymax],
      [e.xmin, e.ymax],
      [e.xmin, e.ymin],
    ],
  ];
  return (clip.intersection([poly as any], [c as any]) as any)[0] ?? poly;
}

/** What the game draws of the water: still reaches, chambers of the lock whose level moves, and the edges of both. */
export function waterOf(basins: Reach[], structures: Structures | null, o: { x: number; y: number }, bounds: Bounds) {
  const inside = basins.map((b) => ({ ...b, poly: cropped(b.poly, bounds) }));
  const triangles = (l: Reach[]) => {
    const pos: number[] = [];
    for (const b of l) {
      const an = b.poly.map((r) => r.slice(0, -1).map((p) => new Vector2(p[0] - o.x, p[1] - o.y)));
      const all = an.flat();
      for (const t of ShapeUtils.triangulateShape(an[0], an.slice(1))) {
        const [p, q, r] = t.map((k) => all[k]);
        const direction = (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x) > 0 ? [p, q, r] : [p, r, q];
        for (const s of direction) pos.push(s.x, b.z, -s.y);
      }
    }
    return centimeters(pos);
  };
  return {
    water: triangles(inside.filter((b) => b.chamber === undefined)),
    chambers: (structures?.lock?.chambers ?? []).map((_, k) => triangles(inside.filter((b) => b.chamber === k))),
    quays: quays(inside, structures, o),
  };
}
