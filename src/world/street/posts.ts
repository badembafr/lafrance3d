import type { V2 } from "../../shared/coordinates.ts";
import { Line, type Street } from "./network.ts";

/** Posts that keep cars off a sidewalk, `postRows` in a survey: along both curbs of a street given by its name, one side (`1`: on the right) or along a line. Only where a photo shows them. */
export interface PostRow {
  street?: string;
  side?: 1 | -1;
  pts?: V2[];
  /** From one post to the next, in meters. */
  every?: number;
}
const USUAL = 1.5;
/** From the curb to the middle of a post, in meters. */
const BEHIND = 0.36;

export function postsOf(rows: PostRow[], all: Street[]): V2[] {
  return rows.flatMap(({ street, side, pts, every = USUAL }) => {
    const lines = pts ? [{ axis: new Line(pts), aside: 0 }] : [];
    for (const r of all)
      if (street && r.name === street && r.road && r.pts.length > 1)
        for (const s of side ? [side] : [1, -1]) lines.push({ axis: new Line(r.pts), aside: s * (r.l / 2 + BEHIND) });
    return lines.flatMap(({ axis, aside }) =>
      Array.from({ length: Math.floor(axis.L / every) }, (_, k): V2 => {
        const q = axis.en((k + 0.5) * every);
        return [q.x - Math.sin(q.heading) * aside, q.z + Math.cos(q.heading) * aside];
      }),
    );
  });
}
