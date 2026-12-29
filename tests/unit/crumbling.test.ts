import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import { Obstacles } from "../../src/game/obstacles.ts";
import type { V2 } from "../../src/shared/coordinates.ts";
import { type Breach, CrumblingWalls } from "../../src/world/street/crumbling.ts";
import { buildLowWalls, segments } from "../../src/world/street/low-walls.ts";

/** One garden wall, 30 m long and 2.2 m high, that runs east along z = 0. */
function garden(ground: (x: number, z: number) => number = () => 0) {
  const list = [[0, 0, 30, 0, 2.2]];
  const { batches, drawn } = buildLowWalls(list, ground);
  const mesh = new THREE.Mesh(batches[0].walls.geo([["uvm", 2]], [["tint", 4]]));
  const walls = new Obstacles([], { water: [] });
  walls.addWalls(segments(list), () => 2.2);
  const breaches: Breach[] = [];
  const crumbling = new CrumblingWalls([{ ...drawn[0], mesh }], walls, ground, (b) => breaches.push(b));
  const through = (x: number) => walls.isFree([x, -2] as V2, [x, 2] as V2);
  const shape = () => [...(mesh.geometry.getAttribute("position").array as Float32Array)];
  return { crumbling, breaches, through, shape };
}

test("a fast car goes through a garden wall and leaves a way through; a slow one, or one that slides along it, does not", () => {
  const { crumbling, breaches, through } = garden();
  assert.equal(crumbling.knock({ x: 15, z: -0.9 }, 0.95, 0, 6), 0);
  assert.equal(crumbling.knock({ x: 15, z: -0.9 }, 0.95, 20, 3), 0);
  assert.equal(through(15), false);
  assert.ok(crumbling.knock({ x: 15, z: -0.9 }, 0.95, 0, 14) > 0);
  assert.equal(breaches.length, 1);
  assert.deepEqual([12, 14, 15, 16, 18].map(through), [false, true, true, true, false]);
  assert.equal(crumbling.group.children.length, 2, "what is left on both sides");
  assert.ok(crumbling.knock({ x: 6, z: -0.9 }, 0.95, 0, 14) > 0, "what is left can fall too");
  assert.equal(through(6), true);
});

test("a broken wall is built again once nobody is near, exactly as it was", () => {
  const { crumbling, through, shape } = garden();
  const before = shape();
  crumbling.knock({ x: 15, z: -0.9 }, 0.95, 0, 14);
  assert.notDeepEqual(shape(), before);
  crumbling.animate(500, { x: 20, z: 5 });
  assert.equal(through(15), true, "somebody is there");
  crumbling.animate(1, { x: 20, z: 300 });
  assert.equal(through(15), false);
  assert.deepEqual(shape(), before);
  assert.equal(crumbling.group.children.length, 0);
});

test("a wall that holds earth never falls", () => {
  const { crumbling, through } = garden((_, z) => (z > 1.5 ? 1.8 : 0));
  assert.equal(crumbling.knock({ x: 15, z: -0.9 }, 0.95, 0, 25), 0);
  assert.equal(through(15), false);
});
