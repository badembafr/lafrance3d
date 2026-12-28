import type { Composition } from "./buildings.ts";

/** Height of a ground floor that takes up a slope: lower, no door fits; higher, it looks like a hangar. In meters. */
export const LOWEST = 2.35;
export const HIGHEST = 4.3;
/** Below this, nobody sees that a street climbs. */
const FLAT = 0.22;
/** Height of the street above the foot of a facade, at a distance along it. */
export type Rise = (u: number) => number;

/**
 * How high the street is in front of a facade, above the lowest corner of its building: the lowest point, then what each bay adds to it.
 * Without this, a street that climbs buries doors and shop windows.
 */
export function risesAlong(rise: Rise, bays: number, span: number, from: number, to: number, top: number): { foot: number; more: number[] } {
  // The highest point in front of each bay: nothing may be buried.
  const each = Array.from({ length: bays }, (_, i) => Math.max(...[0.2, 0.5, 0.8].map((k) => rise(Math.min(to - 0.05, (i + k) * span)))));
  const lowest = Math.min(...each, rise(from + 0.1), rise(to - 0.1));
  const highest = Math.max(...each);
  // Flat, or a facade that looks onto a bank higher than itself.
  if (highest < FLAT || lowest > top - 2.6) return { foot: 0, more: [] };
  const foot = lowest < FLAT ? 0 : lowest;
  return { foot, more: each.map((v) => Math.max(0, v - foot)) };
}

type Rects = NonNullable<Composition["rects"]>;
const isGlass = (kind: string) => kind === "a" || kind === "h";
/** What stands on the pavement, and not above it. */
const LOW = 1.3;
/** The lowest door, and the least that stays above it for a name. */
const DOOR = 2.12;
const BAND = 0.45;
/** Wider than this, a part belongs to the whole facade: it stays level. */
const WHOLE = 8;

/**
 * A survey counts its heights from the lowest corner of the building. Where the street is higher, its ground floor goes up:
 * each door starts from the pavement in front of it, all of them stop at the same height, and the floors above make room.
 */
export function raiseGroundFloor(rects: Rects, rise: Rise, top: number): Rects {
  const doors = rects.filter(([kind, , , y0, y1]) => isGlass(kind) && y0 < LOW && y1 > 1.7);
  if (!doors.length) return rects;
  const street = Math.max(...doors.map(([, a, b]) => rise((a + b) / 2)));
  if (street < FLAT) return rects;
  const lintel = Math.max(...doors.map((r) => r[4]));
  const upstairs = rects.filter(([kind, , , y0]) => isGlass(kind) && y0 > lintel + 0.2).map((r) => r[3]);
  const floor = Math.max(lintel + 0.1, Math.min(top - 0.5, ...upstairs) - 0.3);
  const door = Math.min(lintel, Math.max(DOOR, (lintel * (floor - street)) / floor));
  const knots = [
    [0, street],
    [lintel, street + door],
    [floor, Math.max(floor, street + door + BAND)],
    [top, top],
  ];
  if (knots[2][1] > top - 1) return rects;
  const raised = (y: number) => {
    const i = Math.max(
      1,
      knots.findIndex(([from]) => y < from),
    );
    const [[a, va], [b, vb]] = y >= top ? [knots[2], knots[3]] : [knots[i - 1], knots[i]];
    return va + ((y - a) * (vb - va)) / (b - a);
  };
  return rects.map(([kind, a, b, y0, y1, ...more]) => {
    // Along the pavement, a sill follows the slope.
    const here = b - a < WHOLE ? Math.max(0, street - rise((a + b) / 2)) : 0;
    const at = (y: number) => (y <= 0 ? y : raised(y) - (y < LOW ? here : 0));
    return [kind, a, b, at(y0), at(y1), ...more];
  });
}
