import assert from "node:assert/strict";
import test from "node:test";
import type { Zone } from "../../src/data/zone.ts";
import { Obstacles } from "../../src/game/obstacles.ts";
import type { V2 } from "../../src/shared/coordinates.ts";
import type { Street } from "../../src/world/street/network.ts";
import { Placing } from "../../src/world/street/placing.ts";

/** A street that runs east, 8 m wide, with sidewalks on both sides. */
const road = (_: number, z: number) => (Math.abs(z) < 4 ? 1 : 0);
const street = {
  pts: [
    [-40, 0],
    [40, 0],
  ],
  l: 8,
  road: true,
} as unknown as Street;
const place = (walls: [V2, V2][] = []) => {
  const obstacles = new Obstacles([], { water: [] } as unknown as Zone);
  obstacles.addWalls(walls);
  return new Placing({ x0: -50, z0: -50, x1: 50, z1: 50 }, obstacles, road, [], [street]);
};

test("placing: an object mapped in the middle of the street goes to the sidewalk, all of it", () => {
  for (const r of [0.3, 1]) {
    const p = place().near([0, 1], r)!;
    assert.ok(p[1] - r >= 4 - 0.05, `${p}`);
  }
});

test("placing: with no sidewalk within reach, the object is left out", () => {
  assert.equal(
    new Placing({ x0: -50, z0: -50, x1: 50, z1: 50 }, new Obstacles([], { water: [] } as unknown as Zone), () => 1, [], [street]).near([0, 0], 0.3),
    null,
  );
});

test("placing: two objects never share the same place", () => {
  const p = place();
  p.take([0, 6], 0.5);
  const other = p.near([0, 6], 0.5)!;
  assert.ok(Math.hypot(other[0], other[1] - 6) >= 1);
});

test("placing: a row of bike docks follows the sidewalk instead of crossing the street", () => {
  const across = Math.PI / 2;
  const { places } = place().row([0, 5.5], 12, 0.85, 0.3, [across, 0], 1.4);
  assert.equal(places.length, 12);
  assert.ok(places.every(([, z]) => Math.abs(z) > 4.3));
});

test("placing: a row stops at a wall", () => {
  const wall: [V2, V2] = [
    [3, 3],
    [3, 12],
  ];
  const { places } = place([wall]).row([0, 6], 12, 0.85, 0.3, [0]);
  assert.ok(places.length && places.every(([x]) => x < 3));
});
