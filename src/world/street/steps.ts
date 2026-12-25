import { clamp, projected } from "../../shared/geometry.ts";
import type { Step } from "../structures.ts";

/** Side of a cell, and length of the slope that leads onto an edge, in meters. */
const CELL = 4;
const RAMP = 0.22;

/** Height that low edges add to the ground: wheels and feet climb them smoothly instead of hitting a wall. */
export function steps(list: Step[]): (x: number, z: number) => number {
  const cells = new Map<string, Step[]>();
  for (const s of list) {
    const reach = s.half + RAMP;
    for (let i = Math.floor((Math.min(s.a[0], s.b[0]) - reach) / CELL); i <= (Math.max(s.a[0], s.b[0]) + reach) / CELL; i++)
      for (let j = Math.floor((Math.min(s.a[1], s.b[1]) - reach) / CELL); j <= (Math.max(s.a[1], s.b[1]) + reach) / CELL; j++) {
        const key = `${i},${j}`;
        cells.set(key, [...(cells.get(key) ?? []), s]);
      }
  }
  if (!cells.size) return () => 0;
  return (x, z) => {
    let top = 0;
    for (const s of cells.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`) ?? []) {
      const { d } = projected([x, z], s.a, s.b);
      top = Math.max(top, s.h * clamp((s.half + RAMP - d) / RAMP, 0, 1));
    }
    return top;
  };
}
