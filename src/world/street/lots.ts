import type { V2 } from "../../shared/coordinates.ts";
import { d2, inRing } from "../../shared/geometry.ts";

/** Bays side by side: ends of the first and of the last painted line, on the side of the wall, and what one line measures from there, `[x, z]` in meters. */
interface Bays {
  from: V2;
  to: V2;
  line: V2;
  bays: number;
}
/** A car park in a yard, seen from the sky: `lots` in a survey. */
export interface LotSurvey {
  name: string;
  poly: V2[];
  /** Its ground: `worn-tarmac` when nothing is said. */
  s?: string;
  rows: Bays[];
}
/** Width of a painted line, in meters. */
const PAINT = 0.1;
/** A car seen by the laser belongs to a bay whose middle is this close, in meters. */
const NEAR = 3.2;
/** Four drivers in five go in nose first. */
const NOSE_FIRST = 0.8;

const at = ({ from, to, line, bays }: Bays, k: number, along: number): V2 => [
  from[0] + ((to[0] - from[0]) * k) / bays + line[0] * along,
  from[1] + ((to[1] - from[1]) * k) / bays + line[1] * along,
];
export const groundOf = ({ s = "worn-tarmac", poly }: LotSurvey) => ({ s, poly });
/** One line on each side of every bay. */
export const paintOf = ({ rows }: LotSurvey) =>
  rows.flatMap((row) => Array.from({ length: row.bays + 1 }, (_, k) => ({ pts: [at(row, k, 0), at(row, k, 1)], w: PAINT })));

/** The laser counts the cars of a yard well and turns them badly: each one goes in the closest free bay, and is gone when there is none. `cars`: [x, z, heading, height]. */
export function parkInBays(lots: LotSurvey[], cars: number[][]): number[][] {
  const free = lots.flatMap(({ rows }) =>
    rows.flatMap((row) =>
      Array.from({ length: row.bays }, (_, k) => ({ p: at(row, k + 0.5, 0.5), heading: Math.atan2(-row.line[1], -row.line[0]), taken: false })),
    ),
  );
  return cars.flatMap((car, k) => {
    const p: V2 = [car[0], car[1]];
    if (!lots.some(({ poly }) => inRing(p, poly))) return [car];
    const bay = free.filter((b) => !b.taken && d2(b.p, p) < NEAR).sort((a, b) => d2(a.p, p) - d2(b.p, p))[0];
    if (!bay) return [];
    bay.taken = true;
    const backed = (k * 0.618) % 1 > NOSE_FIRST;
    return [[...bay.p, bay.heading + (backed ? Math.PI : 0), ...car.slice(3)]];
  });
}
