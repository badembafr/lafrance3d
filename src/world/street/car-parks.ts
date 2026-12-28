import * as THREE from "three";
import { Obstacles } from "../../game/obstacles.ts";
import { applyLighting, shared, TUBES } from "../../rendering/lighting.ts";
import type { V2 } from "../../shared/coordinates.ts";
import { box, cylinder, parts } from "../helpers3d.ts";
import { type Kind, type ParkedCar, parkedCars, TINTS } from "../life/cars/traffic-cars.ts";
import type { Door } from "./gates.ts";
import { headroom, type Ramp, rampHeight } from "./relief.ts";

/** A space for a car, the lane between two rows, the way in before the first space, in meters. */
const SPACE = { long: 5, wide: 2.45 };
const LANE = 5.6;
const ENTRY = 3.2;
/** Spaces in a row: at least, at most. Nobody knows what is really down there: a small car park, as under most blocks of flats. */
const ROW = { least: 2, most: 9 };
/** Share of the spaces that are taken. */
const TAKEN = 0.55;
/** Under this height above the floor, somebody is in the car park; above, they walk over it. */
const DOWN = 1.6;
/** Nobody sees the inside from further away. */
const SEEN = 48;

/** Underground car park behind the door of a ramp: `u` meters from the door, `w` from its axis. Its inside is invented. */
export interface Room {
  q: V2;
  /** The way in. */
  a: V2;
  floor: number;
  ceiling: number;
  depth: number;
  /** Its walls, on each side of the axis. */
  sides: [number, number];
  /** Middle of the lane, on the same scale, and whether there are spaces on each side of it. */
  lane: number;
  spaces: [boolean, boolean];
  /** Spaces in a row. */
  row: number;
  /** Half the width of the door. */
  door: number;
}
const placeIn = ({ q, a }: Pick<Room, "q" | "a">, u: number, w: number): V2 => [q[0] + a[0] * u - a[1] * w, q[1] + a[1] * u + a[0] * w];
const inside = ({ q, a, depth, sides }: Room, x: number, z: number) => {
  const [dx, dz] = [x - q[0], z - q[1]];
  const u = dx * a[0] + dz * a[1];
  const w = -dx * a[1] + dz * a[0];
  return u >= 0 && u <= depth && w >= sides[0] && w <= sides[1];
};

/** The part of a segment that passes over a car park, from 0 to 1. */
export function above({ q, a, depth, sides }: Room, from: V2, to: V2): [number, number] | null {
  const local = ([x, z]: V2) => [(x - q[0]) * a[0] + (z - q[1]) * a[1], -(x - q[0]) * a[1] + (z - q[1]) * a[0]];
  const [[u0, w0], [u1, w1]] = [local(from), local(to)];
  let [t0, t1] = [0, 1];
  for (const [p, d, low, high] of [
    [u0, u1 - u0, -0.1, depth + 0.1],
    [w0, w1 - w0, sides[0] - 0.1, sides[1] + 0.1],
  ]) {
    if (Math.abs(d) < 1e-9) {
      if (p < low || p > high) return null;
      continue;
    }
    const [enters, leaves] = d > 0 ? [(low - p) / d, (high - p) / d] : [(high - p) / d, (low - p) / d];
    t0 = Math.max(t0, enters);
    t1 = Math.min(t1, leaves);
  }
  return t1 > t0 ? [t0, t1] : null;
}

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
  let best: Pick<Room, "row" | "sides" | "lane" | "spaces"> | null = null;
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
        if (clear(ENTRY + row * SPACE.wide, sides)) [best, most] = [{ row, sides, lane, spaces }, places];
      }
  return best && { ...shape, ...best, floor: r.floor, ceiling: r.floor + headroom(r), depth: ENTRY + best.row * SPACE.wide + 0.4, door };
}

/** What closes a car park: its door, or the gate that stands on the ramp. Only those who come for it make it move. */
export function closing(r: Ramp, room: Room, street: number): Door {
  const out = (s: number, w: number) => placeIn(room, -s, w);
  const half = r.width / 2;
  const approach = [out(r.length + 1, -half), out(r.length + 1, half), out(-7, half), out(-7, -half)];
  if (r.gate === undefined)
    return { a: out(-0.1, -room.door), b: out(-0.1, room.door), h: headroom(r), iron: 0, tint: 0x5d646a, move: "lift", y: r.floor, approach };
  const edge = half - 0.12;
  // Its leaves turn toward the bottom: on the other side, they would scrape the slope.
  return {
    a: out(r.gate, -edge),
    b: out(r.gate, edge),
    h: 0,
    iron: 1.9,
    tint: 0x39443f,
    move: "swing",
    y: rampHeight(r, r.gate, street),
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

/** On each side of the lane where cars stand: -1 or 1. */
const rowsOf = ({ spaces }: Room) => ([-1, 1] as const).filter((_, k) => spaces[k]);
/** Middle of each space, and whether a car stands on it. */
function spacesOf(room: Room) {
  const seed = room.q[0] * 7.1 + room.q[1] * 3.3;
  return rowsOf(room).flatMap((side) =>
    Array.from({ length: room.row }, (_, i) => ({
      u: ENTRY + (i + 0.5) * SPACE.wide,
      w: room.lane + side * (LANE / 2 + SPACE.long / 2),
      side,
      taken: random(seed, side * 31 + i) < TAKEN,
      draw: [random(seed, side * 31 + i + 100), random(seed, side * 31 + i + 200)],
    })),
  );
}
/** One pillar every two spaces, at the edge of the lane. */
const pillarsOf = (room: Room) =>
  rowsOf(room).flatMap((side) =>
    Array.from({ length: Math.floor(room.row / 2) + 1 }, (_, i): [number, number] => [
      ENTRY + i * 2 * SPACE.wide,
      room.lane + side * (LANE / 2 + 0.45),
    ]),
  );

function drawRoom(room: Room) {
  const { a, floor, ceiling, depth, sides, row, door, lane } = room;
  const seed = room.q[0] * 7.1 + room.q[1] * 3.3;
  const high = ceiling - floor;
  const width = sides[1] - sides[0];
  const middle = (sides[0] + sides[1]) / 2;
  const heading = Math.atan2(a[1], a[0]);
  const pieces: [THREE.BufferGeometry, number][] = [];
  /** A block whose middle is at `u`, `w`, and whose foot is `y` above the floor. */
  const block = (l: number, h: number, thick: number, u: number, w: number, y: number, color: number) => {
    const [x, z] = placeIn(room, u, w);
    pieces.push([
      box(l, h, thick, 0, h / 2, 0)
        .rotateY(-heading)
        .translate(x, floor + y, z),
      color,
    ]);
  };
  block(depth, 0.06, width, depth / 2, middle, -0.06, 0x77767a);
  block(depth, 0.05, width, depth / 2, middle, high, 0x9b9a94);
  const band = BANDS[Math.floor(random(seed, 5) * BANDS.length)];
  const wall = (l: number, thick: number, u: number, w: number) => {
    block(l, high, thick, u, w, 0, 0xc6c4bb);
    const [dl, dt] = l > thick ? [0, 0.012] : [0.012, 0];
    block(l + dl, 1.05, thick + dt, u, w, 0, band);
    block(l + dl * 1.5, 0.05, thick + dt * 1.5, u, w, 1.05, 0xe6e3d8);
  };
  wall(depth, 0.1, depth / 2, sides[0] - 0.05);
  wall(depth, 0.1, depth / 2, sides[1] + 0.05);
  wall(0.1, width, depth + 0.05, middle);
  // On each side of the door.
  for (const [from, to] of [
    [sides[0], -door],
    [door, sides[1]],
  ])
    wall(0.1, to - from, 0.05, (from + to) / 2);
  for (let k = 0; k <= row; k += 2) block(0.28, 0.22, width, ENTRY + k * SPACE.wide, middle, high - 0.22, 0xa8a69e);
  for (const [u, w] of pillarsOf(room)) {
    block(0.34, high, 0.34, u, w, 0, 0xc6c4bb);
    for (const [y, tint] of [
      [0.35, 0xd9b321],
      [0.55, 0x23221f],
      [0.75, 0xd9b321],
      [0.95, 0x23221f],
    ])
      block(0.355, 0.2, 0.355, u, w, y, tint);
  }
  // Lines between the spaces, and an arrow each way in the lane.
  for (const side of rowsOf(room))
    for (let i = 0; i <= row; i++) block(0.09, 0.004, SPACE.long, ENTRY + i * SPACE.wide, lane + side * (LANE / 2 + SPACE.long / 2), 0, PAINT);
  for (const way of [1, -1]) {
    const w = lane + way * 1.35;
    const u = ENTRY + row * SPACE.wide * (way > 0 ? 0.35 : 0.6);
    block(1.5, 0.004, 0.13, u - way * 0.3, w, 0, PAINT);
    const [x, z] = placeIn(room, u + way * 0.75, w);
    const head = new THREE.CylinderGeometry(0.42, 0.42, 0.004, 3).rotateY(way > 0 ? Math.PI / 2 : -Math.PI / 2);
    pieces.push([head.rotateY(-heading).translate(x, floor + 0.002, z), PAINT]);
  }
  // Pipes under the ceiling, and the door to the stairs.
  for (const [r, w, color] of [
    [0.05, 1.9, 0xa33a2c],
    [0.075, -2, 0x8f9192],
  ]) {
    const [x, z] = placeIn(room, depth - 0.15, lane + w);
    pieces.push([
      cylinder(r, r, depth - 0.3, 0, 0, 0, 8)
        .rotateZ(Math.PI / 2)
        .rotateY(-heading)
        .translate(x, ceiling - 0.3, z),
      color,
    ]);
  }
  block(0.05, Math.min(2.02, high - 0.1), 0.95, depth - 0.02, lane, 0, 0x4d5a63);
  block(0.09, 0.03, 0.16, depth - 0.05, lane + 0.32, 1.02, 0xb8bbbd);

  const group = new THREE.Group();
  const mesh = new THREE.Mesh(parts(pieces), applyLighting(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82 })));
  mesh.receiveShadow = true;
  group.add(mesh);

  const lit: [THREE.BufferGeometry, number][] = [];
  const glow = (l: number, h: number, thick: number, u: number, w: number, y: number, color: number) => {
    const [x, z] = placeIn(room, u, w);
    lit.push([
      box(l, h, thick)
        .rotateY(-heading)
        .translate(x, floor + y, z),
      color,
    ]);
  };
  for (const u of lampsOf(room)) for (const w of [-TUBES.w, TUBES.w]) glow(1.25, 0.05, 0.1, u, lane + w, high - 0.05, 0xffffff);
  glow(0.03, 0.15, 0.32, depth - 0.03, lane + 0.8, high - 0.25, 0x2fbf6a);
  const lamps = new THREE.Mesh(parts(lit), new THREE.MeshBasicMaterial({ vertexColors: true }));
  (lamps.material as THREE.MeshBasicMaterial).color.setScalar(2.4);
  group.add(lamps);
  return group;
}
function lampsOf({ depth }: Room) {
  const list: number[] = [];
  for (let u = TUBES.first; u < depth - 0.7; u += TUBES.step) list.push(u);
  return list;
}

function carsOf(room: Room): ParkedCar[] {
  const heading = Math.atan2(room.a[1], room.a[0]);
  return spacesOf(room)
    .filter((s) => s.taken)
    .map(({ u, w, side, draw: [which, tint] }) => {
      const [x, z] = placeIn(room, u, w + side * 0.1);
      const kind: Kind = which < 0.5 ? "hatchback" : which < 0.75 ? "estate" : "sedan";
      // One in three has backed in.
      const turn = (which * 10) % 1 < 0.33 ? -1 : 1;
      return { x, y: room.floor, z, heading: heading + (turn * side * Math.PI) / 2, kind, tint: TINTS[Math.floor(tint * TINTS.length)] };
    });
}

/** What one bumps into down there: walls, pillars and parked cars. */
function wallsOf(room: Room, cars: ParkedCar[]) {
  const { depth, sides, door } = room;
  const at = (u: number, w: number) => placeIn(room, u, w);
  const walls = new Obstacles([], { water: [] });
  const [l, r] = sides;
  walls.addWalls([
    [at(0, l), at(depth, l)],
    [at(depth, l), at(depth, r)],
    [at(depth, r), at(0, r)],
    [at(0, l), at(0, -door)],
    [at(0, door), at(0, r)],
    [at(0, -door), at(-1.2, -door)],
    [at(0, door), at(-1.2, door)],
  ]);
  for (const [u, w] of pillarsOf(room)) {
    const c = [at(u - 0.17, w - 0.17), at(u + 0.17, w - 0.17), at(u + 0.17, w + 0.17), at(u - 0.17, w + 0.17)];
    walls.addWalls(c.map((p, i): [V2, V2] => [p, c[(i + 1) % 4]]));
  }
  walls.addDiscs(
    cars.flatMap((c) => [-1.35, 0, 1.35].map((d): [number, number, number] => [c.x + Math.cos(c.heading) * d, c.z + Math.sin(c.heading) * d, 0.95])),
  );
  return walls;
}

/** The underground car parks of a district. Drawn, and lit, only around whoever goes down. */
export class CarParks {
  readonly group = new THREE.Group();
  private readonly drawn: { room: Room; group: THREE.Group; watch: ReturnType<typeof parkedCars>["watch"] }[] = [];

  constructor(
    readonly rooms: Room[],
    walls: Obstacles,
    lite: boolean,
  ) {
    this.group.name = "car-parks";
    for (const room of rooms) {
      const cars = carsOf(room);
      const row = parkedCars(cars, lite);
      const group = drawRoom(room);
      group.add(row.group);
      group.visible = false;
      this.group.add(group);
      this.drawn.push({ room, group, watch: row.watch });
      // The facade above lets those through who stand at the bottom of the ramp.
      const at = (u: number, w: number) => placeIn(room, u, w);
      walls.addCellar({ bar: room.floor + DOWN, holds: (x, z) => inside(room, x, z), walls: wallsOf(room, cars) }, [
        at(-0.6, -room.door),
        at(-0.6, room.door),
        at(0.6, room.door),
        at(0.6, -room.door),
      ]);
    }
  }

  /** The car park that holds somebody whose feet are at this height. */
  private holding(x: number, z: number, y: number) {
    return this.rooms.find((r) => y < r.floor + DOWN && y > r.floor - 1 && inside(r, x, z));
  }
  floor(x: number, z: number, y: number) {
    return this.holding(x, z, y)?.floor;
  }
  ceiling(x: number, z: number, y: number) {
    return this.holding(x, z, y)?.ceiling ?? Infinity;
  }

  /** Shows the one that can be seen from here, and lights it. */
  watch(here: THREE.Vector3, view: THREE.Frustum) {
    let nearest: Room | null = null;
    let close = SEEN;
    for (const { room, group, watch } of this.drawn) {
      const d = Math.hypot(room.q[0] - here.x, room.q[1] - here.z);
      group.visible = d < SEEN && here.y < room.ceiling + 7;
      if (!group.visible) continue;
      watch(here, view);
      if (d < close) [nearest, close] = [room, d];
    }
    const { roomO, roomA } = shared;
    if (!nearest) {
      roomO.value.w = -999;
      return;
    }
    const middle = (nearest.sides[0] + nearest.sides[1]) / 2;
    const [x, z] = placeIn(nearest, 0, middle);
    roomO.value.set(x, nearest.floor, z, nearest.ceiling);
    roomA.value.set(nearest.a[0], nearest.a[1], nearest.depth, (nearest.sides[1] - nearest.sides[0]) / 2);
    shared.roomD.value.set(middle - nearest.lane, nearest.door, middle);
  }
}
