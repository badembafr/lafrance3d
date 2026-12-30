import type { Bounds, P } from "./geo.ts";

const holds = (e: Bounds, [x, y]: P) => x >= e.xmin && x <= e.xmax && y >= e.ymin && y <= e.ymax;
const same = (a: Bounds, b: Bounds) => a.xmin === b.xmin && a.ymin === b.ymin && a.xmax === b.xmax && a.ymax === b.ymax;

/**
 * A building astride the side of a district is drawn whole, once: by the district that holds its first corner, as `joined` expects,
 * or else by the first one that holds any corner. The surroundings leave it out: without an owner, nobody would draw it.
 */
export function drawnBy(outline: P[], here: Bounds, others: Bounds[]) {
  if (holds(here, outline[0])) return true;
  const beside = others.filter((e) => !same(e, here));
  if (beside.some((e) => holds(e, outline[0]))) return false;
  const first = [here, ...beside].sort((a, b) => a.xmin - b.xmin || a.ymin - b.ymin).find((e) => outline.some((p) => holds(e, p)));
  return first === here;
}
