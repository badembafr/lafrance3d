import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";
import { Boarding } from "../../src/game/boarding.ts";
import { Brawl } from "../../src/game/brawl.ts";
import type { Mobile } from "../../src/game/state.ts";
import { assemble, FAR, NEAR } from "../../src/world/life/cars/assembly.ts";
import { cutDoor, type Door, type Doorway } from "../../src/world/life/cars/door.ts";
import { ESTATE } from "../../src/world/life/cars/estate.ts";
import { HATCHBACK } from "../../src/world/life/cars/hatchback.ts";
import { OLDTIMER } from "../../src/world/life/cars/oldtimer.ts";
import { SEDAN } from "../../src/world/life/cars/sedan.ts";
import { SUV } from "../../src/world/life/cars/suv.ts";
import { VAN } from "../../src/world/life/cars/van.ts";
import type { Crowd, Walker } from "../../src/world/life/crowd.ts";

const corners = (shape: THREE.BufferGeometry) => shape.index?.count ?? shape.attributes.position.count;
/** Total surface of a shape, in square meters. */
function surface(shape: THREE.BufferGeometry) {
  const { position } = shape.attributes;
  const [a, b, c] = [0, 1, 2].map(() => new THREE.Vector3());
  let total = 0;
  for (let k = 0; k < corners(shape); k += 3) {
    for (const [i, v] of [a, b, c].entries()) v.fromBufferAttribute(position, shape.index?.getX(k + i) ?? k + i);
    total += b.sub(a).cross(c.sub(a)).length() / 2;
  }
  return total;
}

test("the door of every car comes off in one piece, and nothing is lost", () => {
  for (const design of [SEDAN, ESTATE, HATCHBACK, SUV, OLDTIMER, VAN])
    for (const fineness of [NEAR, FAR]) {
      const [hinge, latch, low] = design.door!;
      const way: Doorway = { hinge, latch, low, high: design.dimensions.height - 0.12, inner: 0.4, seat: [0, 0.5, 0.4] };
      const body = assemble(design, fineness);
      const { rest, door } = cutDoor(body, way);
      assert.ok(Math.abs(surface(rest) + surface(door) - surface(body)) < 0.01, design.id);
      assert.ok(surface(door) > 0.8 && surface(door) < 3, `${design.id}: ${surface(door)}`);
      const box = new THREE.Box3().setFromBufferAttribute(door.attributes.position as THREE.BufferAttribute);
      assert.ok(box.max.x <= hinge + 1e-4 && box.min.x >= latch - 1e-4 && box.max.z <= -0.4 + 1e-4, design.id);
    }
});

test("one walks around the car, gets in, and gets out where one had come from", () => {
  const car = new THREE.Object3D();
  const way: Doorway = { hinge: 0.8, latch: -0.2, low: 0.3, high: 1.3, inner: 0.4, seat: [0, 0.5, 0.4] };
  const door = { way, edge: 0.9, open: 0, handle: (v: THREE.Vector3) => v.set(0, 0.9, -1), remove: () => {} } as unknown as Door;
  const done: string[] = [];
  const player = { x: 0, y: 0, z: 2.2, heading: 0, v: 0, h: 0, vh: 0 } as Mobile;
  const go = (way: "in" | "out") => {
    const boarding = new Boarding(car, 2.3, door, way, { noise: () => {}, done: () => done.push(way) }, () => 0);
    for (let t = 0; t < 9 && !done.includes(way); t += 1 / 60) {
      boarding.animate(1 / 60, player, (x, z) => [x, z]);
      if (!boarding.pose) assert.ok(Math.abs(player.x) > 2.2 || Math.abs(player.z) > 0.85, "never through the car");
    }
  };
  go("in");
  assert.deepEqual(done, ["in"]);
  assert.ok(Math.abs(player.z + 0.4) < 0.01, "on the seat");
  go("out");
  assert.deepEqual(done, ["in", "out"]);
  assert.ok(player.z < -1.2, "beside the car");
});

test("whoever is hit enough falls, and nobody is hit from afar", () => {
  const group = new THREE.Group();
  group.position.set(0.9, 0, 0);
  const stranger = { human: { group, walk: () => {}, spar: () => {} }, heading: Math.PI } as unknown as Walker;
  const fallen: Walker[] = [];
  const near = (p: [number, number], reach: number) => Math.hypot(group.position.x - p[0], group.position.z - p[1]) < reach;
  const crowd = {
    facing: (p: [number, number], _: number, reach: number) => (near(p, reach) ? [group.position.x, group.position.z] : null),
    reached: (p: [number, number], _: number, reach: number) => (near(p, reach) ? stranger : null),
    hold: () => {},
    alarm: () => {},
    letGo: () => {},
    stand: (_: Walker, [x, z]: [number, number]) => group.position.set(x, 0, z),
    fell: (m: Walker) => fallen.push(m),
  } as unknown as Crowd;
  const brawl = new Brawl({ crowd, says: () => {}, lands: () => {}, hit: () => {} });
  const player = { x: 0, y: 0, z: 0, heading: 0, v: 0, h: 0, vh: 0 } as Mobile;
  const fight = (seconds: number) => {
    for (let t = 0; t < seconds; t += 1 / 60) {
      if (!fallen.length) brawl.strike();
      brawl.animate(1 / 60, player, (x, z) => [x, z]);
    }
  };
  group.position.x = 5;
  fight(3);
  assert.equal(fallen.length, 0);
  group.position.x = 0.9;
  fight(6);
  assert.equal(fallen.length, 1);
});
