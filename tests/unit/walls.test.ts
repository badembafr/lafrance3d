import assert from "node:assert/strict";
import { test } from "node:test";
import { Obstacles } from "../../src/game/obstacles.ts";
import type { Shop } from "../../src/world/street/shopfronts.ts";
import { closeSlits } from "../../tools/zone/closures.ts";
import { type Enclosure, sensible } from "../../tools/zone/enclosures.ts";
import { ledges } from "../../tools/zone/ledges.ts";
import { shopBehind } from "../../tools/zone/proof.ts";

const bakery = { q: [0, 0], out: [0, 1], width: 4, sign: { name: "La Miche" } } as unknown as Shop;

test("a wall across the front of a shop is caught, one on the other side of the street is not", () => {
  assert.equal(shopBehind([-4, 2], [4, 2.5], [bakery]), bakery);
  assert.equal(shopBehind([-4, 12], [4, 12], [bakery]), undefined);
  assert.equal(shopBehind([-4, -3], [4, -3], [bakery]), undefined);
});

test("a guessed fence stops where a facade begins, and keeps its gate", () => {
  const guess: Enclosure = {
    plot: "A1",
    kind: "house",
    a: [0, 0],
    b: [20, 0],
    gates: [{ at: [5, 0], w: 1.2, foot: true, mapped: false }],
    seen: 0.4,
  };
  // Centimeters, as in city.json: a facade from x = 10 to x = 20, one meter behind the line.
  const panel = [0, 1000, 100, 2000, 100, 0, 800, 800, 0, 1000, 0, 0];
  const [left, ...others] = sensible([guess], [panel], []);
  assert.equal(others.length, 0);
  assert.ok(Math.abs(left.b[0] - 10) < 0.6, `it ends at ${left.b[0]}`);
  assert.equal(left.gates.length, 1);
  assert.deepEqual(sensible([{ ...guess, checked: true }], [panel], []), [{ ...guess, checked: true }]);
});

const square = { xmin: 0, xmax: 60, ymin: 0, ymax: 60 };
const nothing = { taken: [], lines: [], ways: [] };
test("a step in the terrain is a straight wall of the right height", () => {
  // The model spreads a wall over a meter and a half.
  const [wall, ...others] = ledges((x) => 30 + 2 * Math.min(1, Math.max(0, (x - 29.5) / 1.5)), square, nothing);
  assert.equal(others.length, 0);
  assert.ok(Math.abs(wall.h - 2) < 0.2, `${wall.h} m high`);
  assert.equal(wall.pts.length, 2);
  for (const [x] of wall.pts) assert.ok(Math.abs(x - 30.25) < 0.4, `it stands at ${x}`);
});
test("a hill is not a wall, and nothing is built across a street", () => {
  assert.equal(ledges((x) => 30 + x * 0.45, square, nothing).length, 0);
  const street = { pts: [[0, 30] as [number, number], [60, 30] as [number, number]], half: 2 };
  const found = ledges((x) => 30 + 2 * Math.min(1, Math.max(0, (x - 29.5) / 1.5)), square, { ...nothing, ways: [street] });
  assert.equal(found.length, 2);
  for (const { pts } of found) for (const [, z] of pts) assert.ok(Math.abs(z - 30) > 1.4, `a wall closes the street at ${z}`);
});

test("one walks and drives under the floors that pass above a street", () => {
  // From (0, 0) to (10, 0): a wall that stands on the ground, then the same one six meters up.
  const wall = [0, 0, 0, 1000, 0, 0, 2000, 2000, 0, 1000, 0, 0];
  const standing = new Obstacles([wall], { water: [] });
  const raised = new Obstacles([[...wall, 600]], { water: [] });
  assert.equal(standing.isFree([5, -3], [5, 3]), false);
  assert.equal(raised.isFree([5, -3], [5, 3]), true);
  assert.equal(raised.pushOut({ x: 5, z: 0.1 }, 0.5).hit, false);
  assert.equal(standing.hides([5, -3], [5, 3]), true);
  assert.equal(raised.hides([5, -3], [5, 3]), false);
});

test("a wall that stops just before a building goes on to it; a way for a car stays open", () => {
  const house = [
    [10, -5],
    [20, -5],
    [20, 5],
    [10, 5],
    [10, -5],
  ] as [number, number][];
  const closed = (end: number, ways: [number, number][][] = []) => {
    const structures: Record<string, { pts: number[][] }[]> = {
      walls: [
        {
          pts: [
            [0, 0],
            [end, 0],
          ],
        },
      ],
    };
    closeSlits({ structures, lowWalls: [], buildings: [house], ways });
    return structures.walls.slice(1).map((w) => w.pts);
  };
  assert.deepEqual(closed(9), [
    [
      [9, 0],
      [10, 0],
    ],
  ]);
  assert.deepEqual(closed(7), [], "three meters let a car in");
  const path: [number, number][] = [
    [9.5, -3],
    [9.5, 3],
  ];
  assert.deepEqual(closed(9, [path]), [], "nothing is closed across a path");
});

test("a wall that the laser saw along a house comes back to it, instead of standing alone on the sidewalk", () => {
  const house = [
    [0, 2],
    [30, 2],
    [30, 12],
    [0, 12],
    [0, 2],
  ] as [number, number][];
  const returns = (z: number, l = 15) => {
    const lowWalls = [[5, z, 5 + l, z, 2.4]];
    closeSlits({ structures: {}, lowWalls, buildings: [house], ways: [] });
    return lowWalls.slice(1).map((w) => w.slice(0, 4));
  };
  assert.deepEqual(returns(0), [
    [5, 0, 5, 2],
    [20, 0, 20, 2],
  ]);
  assert.deepEqual(returns(-1.5), [], "one walks between them");
  assert.deepEqual(returns(0, 1.5), [], "a post is not a wall");
});

test("the deck of a ramp opens a low wall, never the facade beside it", () => {
  const facade = [0, 0, 0, 2000, 0, 0, 1800, 1800, 0, 2000, 0, 0];
  const walls = new Obstacles([facade], { water: [] });
  walls.addWalls(
    [
      [
        [0, 3],
        [20, 3],
      ],
    ],
    () => 1,
  );
  walls.open([[5, -1], [15, -1], [15, 4], [5, 4]], 0.5, []); // biome-ignore format: a deck
  walls.y = 1;
  assert.ok(walls.pushOut({ x: 10, z: 0.1 }, 0.28).hit, "the facade holds");
  assert.ok(!walls.pushOut({ x: 10, z: 3 }, 0.28).hit, "the low wall is open");
});
