import * as THREE from "three";
import { Obstacles } from "../../game/obstacles.ts";
import { applyLighting, shared, TUBES } from "../../rendering/lighting.ts";
import type { V2 } from "../../shared/coordinates.ts";
import { box, parts } from "../helpers3d.ts";
import { type ParkedCar, parkedCars } from "../life/cars/traffic-cars.ts";

/** Under this height above the floor, somebody is in the room; above, they walk over it. */
const DOWN = 1.6;
/** Nobody sees the inside from further away. */
const SEEN = 48;

/** A room behind a door: `u` meters from the door, `w` from its axis. Its inside is invented. */
export interface Room {
  /** Middle of the door, and the way in. */
  q: V2;
  a: V2;
  floor: number;
  ceiling: number;
  depth: number;
  /** Its walls, on each side of the axis. */
  sides: [number, number];
  /** Middle of the lane, on the same scale: the lamps hang above it. */
  lane: number;
  /** Half the width of the door. */
  door: number;
  /** Underground: whether there are spaces on each side of the lane, and how many in a row. */
  parking?: { spaces: [boolean, boolean]; row: number };
}
/** What stands in a room: its picture, its cars, and the blocks one bumps into: `u`, `w`, half length, half width. */
export interface Furnished {
  group: THREE.Group;
  cars: ParkedCar[];
  solids: [number, number, number, number][];
}
export const placeIn = ({ q, a }: Pick<Room, "q" | "a">, u: number, w: number): V2 => [q[0] + a[0] * u - a[1] * w, q[1] + a[1] * u + a[0] * w];
const holds = ({ q, a, depth, sides }: Room, x: number, z: number) => {
  const [dx, dz] = [x - q[0], z - q[1]];
  const u = dx * a[0] + dz * a[1];
  const w = -dx * a[1] + dz * a[0];
  return u >= 0 && u <= depth && w >= sides[0] && w <= sides[1];
};

/** The part of a segment that passes over a room, from 0 to 1. */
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

/** Puts blocks in a room, along its own axes, then merges them: one mesh for what is lit, one for what shines. */
export function furnish(room: Room, roughness = 0.82) {
  const heading = Math.atan2(room.a[1], room.a[0]);
  const pieces: [THREE.BufferGeometry, number][] = [];
  const shining: [THREE.BufferGeometry, number][] = [];
  const put = (list: typeof pieces, geometry: THREE.BufferGeometry, u: number, w: number, y: number, color: number) => {
    const [x, z] = placeIn(room, u, w);
    list.push([geometry.rotateY(-heading).translate(x, room.floor + y, z), color]);
  };
  const high = room.ceiling - room.floor;
  const [left, right] = room.sides;
  /** A block whose middle is at `u`, `w`, and whose foot is `y` above the floor. */
  const block = (l: number, h: number, thick: number, u: number, w: number, y: number, color: number) =>
    put(pieces, box(l, h, thick, 0, h / 2, 0), u, w, y, color);
  const glow = (l: number, h: number, thick: number, u: number, w: number, y: number, color = 0xffffff) =>
    put(shining, box(l, h, thick), u, w, y, color);
  return {
    high,
    block,
    glow,
    /** Any shape, whose origin is its foot. */
    shape: (geometry: THREE.BufferGeometry, u: number, w: number, y: number, color: number) => put(pieces, geometry, u, w, y, color),
    /** Floor, ceiling and walls, with a band of paint at the bottom, and two rows of tubes above the lane. */
    shell(floor: number, ceiling: number, wall: number, band: number) {
      const { depth, door, lane } = room;
      const [width, middle] = [right - left, (left + right) / 2];
      block(depth, 0.06, width, depth / 2, middle, -0.06, floor);
      block(depth, 0.05, width, depth / 2, middle, high, ceiling);
      const side = (l: number, thick: number, u: number, w: number) => {
        block(l, high, thick, u, w, 0, wall);
        const [dl, dt] = l > thick ? [0, 0.012] : [0.012, 0];
        block(l + dl, 1.05, thick + dt, u, w, 0, band);
        block(l + dl * 1.5, 0.05, thick + dt * 1.5, u, w, 1.05, 0xe6e3d8);
      };
      side(depth, 0.1, depth / 2, left - 0.05);
      side(depth, 0.1, depth / 2, right + 0.05);
      side(0.1, width, depth + 0.05, middle);
      side(0.1, -door - left, 0.05, (left - door) / 2);
      side(0.1, right - door, 0.05, (door + right) / 2);
      for (let u = TUBES.first; u < depth - 0.7; u += TUBES.step)
        for (const w of [-TUBES.w, TUBES.w]) glow(1.25, 0.05, 0.1, u, lane + w, high - 0.05);
    },
    finish() {
      const group = new THREE.Group();
      const mesh = new THREE.Mesh(parts(pieces), applyLighting(new THREE.MeshStandardMaterial({ vertexColors: true, roughness })));
      mesh.receiveShadow = true;
      const lamps = new THREE.Mesh(parts(shining), new THREE.MeshBasicMaterial({ vertexColors: true }));
      (lamps.material as THREE.MeshBasicMaterial).color.setScalar(2.4);
      group.add(mesh, lamps);
      return group;
    },
  };
}

/** What one bumps into in there: walls, blocks and cars. */
function wallsOf(room: Room, { cars, solids }: Furnished) {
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
  for (const [u, w, a, b] of solids) {
    const c = [at(u - a, w - b), at(u + a, w - b), at(u + a, w + b), at(u - a, w + b)];
    walls.addWalls(c.map((p, i): [V2, V2] => [p, c[(i + 1) % 4]]));
  }
  walls.addDiscs(
    cars.flatMap((c) => [-1.35, 0, 1.35].map((d): [number, number, number] => [c.x + Math.cos(c.heading) * d, c.z + Math.sin(c.heading) * d, 0.95])),
  );
  return walls;
}

/** The rooms of a district that one can enter. Drawn, and lit, only around whoever comes. */
export class Rooms {
  readonly group = new THREE.Group();
  private readonly drawn: { room: Room; group: THREE.Group; watch: ReturnType<typeof parkedCars>["watch"] }[] = [];

  constructor(
    readonly rooms: Room[],
    walls: Obstacles,
    lite: boolean,
    furnished: (room: Room) => Furnished,
  ) {
    this.group.name = "rooms";
    for (const room of rooms) {
      const inside = furnished(room);
      const { group } = inside;
      const row = parkedCars(inside.cars, lite);
      group.add(row.group);
      group.visible = false;
      this.group.add(group);
      this.drawn.push({ room, group, watch: row.watch });
      // The facade above lets those through who stand at the bottom of the ramp.
      const at = (u: number, w: number) => placeIn(room, u, w);
      walls.addCellar({ bar: room.floor + DOWN, holds: (x, z) => holds(room, x, z), walls: wallsOf(room, inside) }, [
        at(-0.6, -room.door),
        at(-0.6, room.door),
        at(0.6, room.door),
        at(0.6, -room.door),
      ]);
    }
  }

  /** The room that holds somebody whose feet are at this height. */
  private holding(x: number, z: number, y: number) {
    return this.rooms.find((r) => y < r.floor + DOWN && y > r.floor - 1 && holds(r, x, z));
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
