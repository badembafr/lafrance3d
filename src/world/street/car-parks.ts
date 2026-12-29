import * as THREE from "three";
import type { V2 } from "../../shared/coordinates.ts";
import { cylinder } from "../helpers3d.ts";
import { type Kind, type ParkedCar, TINTS } from "../life/cars/traffic-cars.ts";
import type { Door } from "./gates.ts";
import { headroom, onRamp, type Ramp, rampHeight } from "./relief.ts";
import { type Furnished, furnish, placeIn, type Room } from "./rooms.ts";

/** A space for a car, the lane between two rows, the way in before the first space, in meters. */
const SPACE = { long: 5, wide: 2.45 };
const LANE = 5.6;
const ENTRY = 3.2;
/** Spaces in a row: at least, at most. Nobody knows what is really down there: a small car park, as under most blocks of flats. */
const ROW = { least: 2, most: 9 };
/** Share of the spaces that are taken. */
const TAKEN = 0.55;

/** Where the lane may be, on each side of the door, in meters: straight ahead first. */
const ASIDE = [0, -1, 1, -2, 2, -3.5, 3.5];
/** The largest car park that fits behind a ramp. `blocked`: water, street, another ramp, or ground too low to hide it. */
export function roomBehind(r: Ramp, blocked: (p: V2) => boolean): Room | null {
  const shape = { q: r.q, a: [-r.out[0], -r.out[1]] as V2 };
  const clear = (depth: number, [w0, w1]: [number, number]) => {
    for (let u = 0.6; u <= depth; u += 1.1)
      for (let w = w0; w <= w1 + 1e-6; w += (w1 - w0) / Math.ceil(w1 - w0)) if (blocked(placeIn(shape, u, w))) return false;
    return true;
  };
  const door = r.width / 2 - 0.25;
  const half = LANE / 2;
  let best: (Pick<Room, "sides" | "lane"> & { parking: { spaces: [boolean, boolean]; row: number } }) | null = null;
  let most = 0;
  for (const lane of ASIDE)
    for (const spaces of [
      [true, true],
      [true, false],
      [false, true],
    ] as [boolean, boolean][])
      for (let row = ROW.most; row >= ROW.least; row--) {
        const places = row * spaces.filter(Boolean).length;
        if (places <= most) break;
        const reach = (k: number) => half + (spaces[k] ? SPACE.long : 0.2);
        const sides: [number, number] = [Math.min(-door - 0.2, lane - reach(0)), Math.max(door + 0.2, lane + reach(1))];
        if (clear(ENTRY + row * SPACE.wide, sides)) [best, most] = [{ sides, lane, parking: { spaces, row } }, places];
      }
  return best && { ...shape, ...best, floor: r.floor, ceiling: r.floor + headroom(r), depth: ENTRY + best.parking.row * SPACE.wide + 0.4, door };
}

/** How far before the ramp somebody is expected, in meters: the gate has time to open for a car that does not stop. */
const COMES = 5;
/** What closes a car park: its door, or the gate that stands on the ramp. Only those who come for it make it move. */
export function closing(r: Ramp, room: Room, street: number): Door {
  const out = (s: number, w: number) => placeIn(room, -s, w);
  const half = r.width / 2;
  const approach = [out(r.length + COMES, -half - 1), out(r.length + COMES, half + 1), out(-7, half), out(-7, -half)];
  if (r.gate === undefined)
    return { a: out(-0.1, -room.door), b: out(-0.1, room.door), h: headroom(r), iron: 0, tint: 0x5d646a, move: "lift", y: r.floor, approach };
  const edge = half - 0.12;
  const posts = typeof r.gate === "number" ? [out(r.gate, -edge), out(r.gate, edge)] : r.gate;
  const [a, b] = [...posts].sort((p, q) => onRamp(r, ...q).w - onRamp(r, ...p).w);
  const { s } = onRamp(r, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
  // Its leaves turn toward the bottom: on the other side, they would scrape the slope.
  return {
    a,
    b,
    h: 0,
    iron: 1.9,
    tint: 0x39443f,
    move: "swing",
    y: rampHeight(r, s, street),
    approach,
    turns: 1,
  };
}

const random = (seed: number, k: number) => {
  const x = Math.sin(seed * 12.9898 + k * 78.233) * 43758.5453;
  return x - Math.floor(x);
};
/** The lower part of the walls is painted, one color per car park. */
const BANDS = [0x3f6f8c, 0x5f7f4a, 0xb4702c, 0x77578a, 0x8c4a3f];
const PAINT = 0xd9d8d0;

/** Middle of each space, and whether a car stands on it. */
function spacesOf(seed: number, lane: number, { spaces, row }: Parking) {
  return SIDES.filter((_, k) => spaces[k]).flatMap((side) =>
    Array.from({ length: row }, (_, i) => ({
      u: ENTRY + (i + 0.5) * SPACE.wide,
      w: lane + side * (LANE / 2 + SPACE.long / 2),
      side,
      taken: random(seed, side * 31 + i) < TAKEN,
      draw: [random(seed, side * 31 + i + 100), random(seed, side * 31 + i + 200)],
    })),
  );
}
const SIDES = [-1, 1] as const;
type Parking = NonNullable<Room["parking"]>;

export function furnishCarPark(room: Room, parking: Parking): Furnished {
  const { q, a, floor, depth, sides, lane } = room;
  const { spaces, row } = parking;
  const seed = q[0] * 7.1 + q[1] * 3.3;
  const { high, block, shape, glow, shell, finish } = furnish(room);
  const [width, middle] = [sides[1] - sides[0], (sides[0] + sides[1]) / 2];
  shell(0x77767a, 0x9b9a94, 0xc6c4bb, BANDS[Math.floor(random(seed, 5) * BANDS.length)]);
  for (let k = 0; k <= row; k += 2) block(0.28, 0.22, width, ENTRY + k * SPACE.wide, middle, high - 0.22, 0xa8a69e);
  const rows = SIDES.filter((_, k) => spaces[k]);
  // One pillar every two spaces, at the edge of the lane, and lines between the spaces.
  const solids: Furnished["solids"] = [];
  for (const side of rows) {
    for (let i = 0; i <= row; i += 2) {
      const [u, w] = [ENTRY + i * SPACE.wide, lane + side * (LANE / 2 + 0.45)];
      solids.push([u, w, 0.17, 0.17]);
      block(0.34, high, 0.34, u, w, 0, 0xc6c4bb);
      for (const [y, tint] of [
        [0.35, 0xd9b321],
        [0.55, 0x23221f],
        [0.75, 0xd9b321],
        [0.95, 0x23221f],
      ])
        block(0.355, 0.2, 0.355, u, w, y, tint);
    }
    for (let i = 0; i <= row; i++) block(0.09, 0.004, SPACE.long, ENTRY + i * SPACE.wide, lane + side * (LANE / 2 + SPACE.long / 2), 0, PAINT);
  }
  // An arrow each way in the lane.
  for (const way of [1, -1]) {
    const w = lane + way * 1.35;
    const u = ENTRY + row * SPACE.wide * (way > 0 ? 0.35 : 0.6);
    block(1.5, 0.004, 0.13, u - way * 0.3, w, 0, PAINT);
    shape(new THREE.CylinderGeometry(0.42, 0.42, 0.004, 3).rotateY((way * Math.PI) / 2), u + way * 0.75, w, 0.002, PAINT);
  }
  // Pipes under the ceiling, and the door to the stairs.
  for (const [r, w, color] of [
    [0.05, 1.9, 0xa33a2c],
    [0.075, -2, 0x8f9192],
  ])
    shape(cylinder(r, r, depth - 0.3, 0, 0, 0, 8).rotateZ(Math.PI / 2), depth - 0.15, lane + w, high - 0.3, color);
  block(0.05, Math.min(2.02, high - 0.1), 0.95, depth - 0.02, lane, 0, 0x4d5a63);
  block(0.09, 0.03, 0.16, depth - 0.05, lane + 0.32, 1.02, 0xb8bbbd);
  glow(0.03, 0.15, 0.32, depth - 0.03, lane + 0.8, high - 0.25, 0x2fbf6a);

  const heading = Math.atan2(a[1], a[0]);
  const cars = spacesOf(seed, lane, parking)
    .filter((s) => s.taken)
    .map(({ u, w, side, draw: [which, tint] }): ParkedCar => {
      const [x, z] = placeIn(room, u, w + side * 0.1);
      const kind: Kind = which < 0.5 ? "hatchback" : which < 0.75 ? "estate" : "sedan";
      // One in three has backed in.
      const turn = (which * 10) % 1 < 0.33 ? -1 : 1;
      return { x, y: floor, z, heading: heading + (turn * side * Math.PI) / 2, kind, tint: TINTS[Math.floor(tint * TINTS.length)] };
    });
  return { group: finish(), cars, solids };
}
