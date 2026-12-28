import * as THREE from "three";
import type { V2 } from "../../shared/coordinates.ts";
import { cylinder } from "../helpers3d.ts";
import type { Door } from "./gates.ts";
import { type Furnished, furnish, placeIn, type Room } from "./rooms.ts";

/** A garage one can enter, `workshops` in a survey: middle of its door on the facade, a point in front of it, then how large it is inside. */
export interface WorkshopSurvey {
  name: string;
  door: V2;
  toward: V2;
  width: number;
  height: number;
  depth: number;
  /** Distance from the axis of the door to the walls on its two sides, looking in. */
  sides: [number, number];
}
const BEHIND = 0.2;
/** Height of the wall above the door. */
const LINTEL = 0.4;
export function workshopRoom({ door, toward, width, height, depth, sides }: WorkshopSurvey, ground: (x: number, z: number) => number): Room {
  const l = Math.hypot(toward[0] - door[0], toward[1] - door[1]);
  const a: V2 = [(door[0] - toward[0]) / l, (door[1] - toward[1]) / l];
  const floor = ground(door[0] - a[0] * 0.6, door[1] - a[1] * 0.6) + 0.02;
  // Its front wall stands behind the facade, which is never quite straight.
  const q: V2 = [door[0] + a[0] * BEHIND, door[1] + a[1] * BEHIND];
  return { q, a, floor, ceiling: floor + height + LINTEL, depth, sides: [-sides[0], sides[1]], lane: 0, door: width / 2 };
}
/** Its door rolls up for who stands in front of it, or drives to it. */
export function workshopDoor(room: Room): Door {
  const at = (u: number, w: number) => placeIn(room, u, w);
  const wide = room.door + 0.6;
  const approach = [at(-6, -wide), at(-6, wide), at(7, wide), at(7, -wide)];
  return {
    a: at(0.1, -room.door),
    b: at(0.1, room.door),
    h: room.ceiling - room.floor - LINTEL,
    iron: 0,
    tint: 0x9aa1a7,
    move: "lift",
    y: room.floor,
    approach,
  };
}

const BLUE = 0x2a5b9e;
const RED = 0xa82a22;
const STEEL = 0x8d9297;
const RUBBER = 0x19191a;

/** Two lifts, one of them busy, tools along the walls: what every garage has. */
export function furnishWorkshop(room: Room): Furnished {
  const { depth, sides, floor, a, door } = room;
  const { high, block, shape, glow, shell, finish } = furnish(room, 0.7);
  const solids: Furnished["solids"] = [];
  shell(0x87898c, 0xb5b4ae, 0xd3d2cb, 0x3b5f86);
  const solid = (l: number, h: number, thick: number, u: number, w: number, color: number) => {
    block(l, h, thick, u, w, 0, color);
    solids.push([u, w, l / 2, thick / 2]);
  };
  for (const k of [-1, 1]) block(BEHIND, high, 0.08, -BEHIND / 2, k * (door + 0.04), 0, 0xd3d2cb);
  block(0.1 + BEHIND, LINTEL, door * 2, 0.05 - BEHIND / 2, 0, high - LINTEL, 0xd3d2cb);
  // The bay in front of the door, then the one beside it, on the larger side.
  const beside = (sides[1] > -sides[0] ? 1 : -1) * 4.4;
  const middle = Math.min(4.9, depth - 3.6);
  for (const [w, wide] of [
    [0, 1.85],
    [beside, 1.6],
  ]) {
    for (const k of [-1, 1]) {
      solid(0.32, 2.9, 0.26, middle, w + k * wide, BLUE);
      block(0.7, 0.03, 0.5, middle, w + k * wide, 0, 0x2b2d30);
      block(0.34, 0.12, 0.28, middle, w + k * wide, 1.42, 0xd9b321);
    }
    for (const k of [-1, 1]) block(5.2, 0.004, 0.08, middle, w + k * (wide - 0.36), 0, 0xd9b321);
  }
  // Arms under the car that is up.
  for (const k of [-1, 1]) for (const e of [-1, 1]) block(0.12, 0.1, 1.05, middle + e * 0.85, beside + k * 0.95, 1.22, 0x2b2d30);
  // Workbench, tools on their panel, drawers.
  const end = depth - 0.42;
  const bench = -Math.sign(beside) * Math.min(1.9, Math.abs(sides[beside > 0 ? 0 : 1]) - 1.6);
  solid(0.7, 0.86, 2.6, end, bench, STEEL);
  block(0.76, 0.05, 2.7, end, bench, 0.86, 0x8a6a45);
  block(0.03, 0.95, 2.4, depth - 0.03, bench, 1.2, 0x3a4148);
  for (let k = 0; k < 11; k++)
    block(0.03, 0.18 + ((k * 7) % 5) * 0.09, 0.05, depth - 0.06, bench - 1.05 + k * 0.21, 1.36 + ((k * 3) % 4) * 0.06, k % 3 ? 0xb9bdc0 : 0xc9782a);
  block(0.22, 0.2, 0.2, end - 0.1, bench + 0.9, 0.91, BLUE);
  solid(0.5, 1.02, 0.72, end, bench + Math.sign(beside) * 1.95, RED);
  for (let k = 0; k < 5; k++) block(0.02, 0.02, 0.6, end - 0.255, bench + Math.sign(beside) * 1.95, 0.16 + k * 0.18, 0xd8d8d6);
  // Tires on two shelves, drums, a jack.
  const rack = (beside > 0 ? sides[0] : sides[1]) + Math.sign(beside) * 0.36;
  solid(3, 0.05, 0.6, 3.4, rack, STEEL);
  block(3, 0.05, 0.6, 3.4, rack, 0.95, STEEL);
  for (const u of [1.92, 4.88]) block(0.05, 1.75, 0.6, u, rack, 0, STEEL);
  for (let k = 0; k < 18; k++)
    shape(new THREE.TorusGeometry(0.235, 0.085, 8, 18).rotateY(Math.PI / 2), 2.12 + (k % 9) * 0.32, rack, k < 9 ? 0.37 : 1.32, RUBBER);
  for (const [u, w, color] of [
    [depth - 0.5, beside + Math.sign(beside) * 0.9, BLUE],
    [depth - 0.55, beside + Math.sign(beside) * 0.2, 0x2f3133],
  ]) {
    shape(cylinder(0.29, 0.29, 0.88, 0, 0, 0, 16), u, w, 0, color);
    shape(cylinder(0.3, 0.3, 0.03, 0, 0, 0, 16), u, w, 0.42, 0x55595c);
    solids.push([u, w, 0.29, 0.29]);
  }
  block(1.1, 0.13, 0.32, 1.7, -Math.sign(beside) * (door + 0.75), 0, RED);
  block(0.05, 0.85, 0.05, 1.2, -Math.sign(beside) * (door + 0.75), 0.05, 0x2f3133);
  glow(0.06, 0.05, 1.2, end - 0.1, bench, high - 0.9);

  const [x, z] = placeIn(room, middle, beside);
  const heading = Math.atan2(a[1], a[0]);
  return { group: finish(), cars: [{ x, y: floor + 1.32, z, heading, kind: "hatchback", tint: 0x8d2f2a }], solids };
}
