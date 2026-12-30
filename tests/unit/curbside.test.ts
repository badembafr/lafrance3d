import assert from "node:assert/strict";
import test from "node:test";
import { Obstacles } from "../../src/game/obstacles.ts";
import type { V2 } from "../../src/shared/coordinates.ts";
import type { Composition } from "../../src/world/buildings/buildings.ts";
import { raiseGroundFloor } from "../../src/world/buildings/climb.ts";
import type { Street } from "../../src/world/street/network.ts";
import { offTheCurb, offTheWalls, parkIn, parkingStrips } from "../../src/world/street/parking.ts";
import { type Opening, shareOpenings } from "../../src/world/street/shopfronts.ts";
import { signOf } from "../../src/world/street/trades.ts";

/** A street of 6 m that runs east along z = 0: its curbs are at z = 3 and z = -3. */
const street: Street = {
  pts: [
    [0, 0],
    [60, 0],
  ],
  name: "Rue du Test",
  l: 6,
  direction: "Double sens",
  doubled: true,
  road: true,
};
const nowhere = () => false;

test("the curb runs behind a row of parked cars, and a tree stands on its island between two of them", () => {
  const cars = [10, 16, 28, 34].map((x) => [x, 3.4, 0, 1.5]);
  const trees = [[22, 0, 3.3]];
  const [strip, ...others] = parkingStrips([], [street], cars, trees, [], nowhere);
  assert.equal(others.length, 0);
  assert.ok(strip.depth > 1.9, "a car fits in the strip");
  assert.equal(strip.islands.length, 1);
  const parked = parkIn([strip], cars);
  assert.equal(parked.length, 4);
  for (const [x] of parked) assert.ok(Math.abs(x - trees[0][0]) > 3, `a car at ${x} is on the island`);
});
test("two cars are not a row, and a row leaves people room in front of a building", () => {
  assert.equal(
    parkingStrips(
      [],
      [street],
      [
        [10, 3.4, 0, 1.5],
        [16, 3.4, 0, 1.5],
      ],
      [],
      [],
      nowhere,
    ).length,
    0,
  );
  const wall: V2[] = [
    [0, 4.6],
    [60, 4.6],
    [60, 12],
    [0, 12],
  ];
  const cars = [10, 16, 28].map((x) => [x, 3.4, 0, 1.5]);
  assert.equal(parkingStrips([], [street], cars, [], [wall], nowhere).length, 0);
});
test("no parked car keeps two wheels on a curb", () => {
  const road = (_: number, z: number) => (Math.abs(z) < 3 ? 1 : 0);
  const [[, z]] = offTheCurb([[10, 2.9, 0, 1.5]], road);
  assert.ok(z + 0.8 < 3, `its wheels are at ${z + 0.8}`);
  assert.equal(offTheCurb([[10, 0, 0, 1.5]], road).length, 1);
});

test("no parked car stands in a wall: it moves beside it, or it is not there", () => {
  const walls = new Obstacles([], { water: [] });
  walls.addWalls([
    [
      [0, 2],
      [40, 2],
    ],
  ]);
  const road = (_: number, z: number) => (z < 2 ? 1 : 0);
  const [[, moved]] = offTheWalls([[10, 1.6, 0, 1.5]], walls, road);
  assert.ok(moved + 0.92 < 2, `its side is at ${moved + 0.92}, the wall at 2`);
  assert.deepEqual(offTheWalls([[10, 0, 0, 1.5]], walls, road), [[10, 0, 0, 1.5]], "a car in the middle of the road stays there");
  walls.addWalls([
    [
      [0, 0.4],
      [40, 0.4],
    ],
    [
      [0, -1],
      [40, -1],
    ],
  ]);
  assert.deepEqual(offTheWalls([[10, 1.2, 0, 1.5]], walls, road), [], "no room between two walls");
});

const opening = (u0: number, u1: number, v0 = 0.4, v1 = 2.6): Opening => ({ u0, u1, v0, v1 });
test("two shops of a facade share its windows, each beside its own place", () => {
  const windows = [opening(0.2, 2), opening(2.4, 4), opening(6, 8), opening(8.4, 10)];
  const [left, right] = shareOpenings(
    [
      { u: 1, width: 4 },
      { u: 9, width: 4 },
    ],
    windows,
    () => 0,
  );
  assert.deepEqual([left?.u0, left?.u1, right?.u0, right?.u1], [0.2, 4, 6, 10]);
});
test("a window upstairs is not a shop, and a shop never takes one far away", () => {
  assert.deepEqual(
    shareOpenings([{ u: 1, width: 4 }], [opening(0, 2, 3.6, 5.6)], () => 0),
    [null],
  );
  assert.deepEqual(
    shareOpenings([{ u: 1, width: 4 }], [opening(30, 32)], () => 0),
    [null],
  );
});

test("the ground floor of a surveyed front starts at the street, without moving the roof", () => {
  const rects: NonNullable<Composition["rects"]> = [
    ["m", 0, 10, -0.7, 14, 0, "#ffffff"],
    ["h", 4, 5, 0, 2.6, -0.2, 0],
    ["a", 4, 5, 4.6, 6.6, -0.2, 0],
    ["m", 0, 10, 13.6, 14, 0.1, "#ffffff"],
  ];
  const [wall, door, window, cornice] = raiseGroundFloor(rects, () => 1.2, 14);
  assert.equal(door[3], 0, "a door goes down to the foot: the street hides the rest");
  assert.ok(door[4] - 1.2 > 2.1, `the door leaves ${door[4] - 1.2} m above the street`);
  assert.ok(window[3] >= door[4], "the first floor stays above the door");
  assert.deepEqual([wall[4], cornice[4]], [14, 14]);
  assert.equal(
    raiseGroundFloor(rects, () => 0.1, 14),
    rects,
  );
});

test("two cafés of a district never have the same name while others remain", () => {
  const used = new Set<string>();
  const names = Array.from({ length: 5 }, () => signOf({ amenity: "cafe" }, [0, 0], [], used)?.name);
  assert.equal(new Set(names).size, 5);
});
