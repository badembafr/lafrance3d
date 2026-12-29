import assert from "node:assert/strict";
import test from "node:test";
import type { Zone } from "../../src/data/zone.ts";
import type { V2 } from "../../src/shared/coordinates.ts";
import { atOnce } from "../../src/shared/pacing.ts";
import * as relief from "../../src/world/street/relief.ts";

const { rampHeight } = relief;
const readRelief = (...a: Parameters<typeof relief.readRelief>) => atOnce(relief.readRelief(...a));
const holdGround = (...a: Parameters<typeof relief.holdGround>) => atOnce(relief.holdGround(...a));

const SIDE = 41;
/** Flat ground 30 m above the sea, a building in the north, and a hollow of this depth in front of it. */
function place(depth: number, z0 = 15) {
  const alt = new Float32Array(SIDE * SIDE).fill(30);
  for (let s = 0; s < 8; s++) for (let x = 18; x <= 21; x++) alt[(z0 + s) * SIDE + x] = 30 - depth * (1 - s / 8);
  const outline: V2[] = [
    [5, 5],
    [35, 5],
    [35, 15],
    [5, 15],
    [5, 5],
  ];
  return { alt, zone: { buildings: [{ polys: [[outline]] }] } as unknown as Zone, terrain: { X0: 0, Z0: 0, L: 40, H: 40, l: SIDE, h: SIDE, alt } };
}
const nothing = () => false;
const anywhere = () => true;

test("relief: a hollow against a building becomes a car park ramp, and the sidewalk around it is flat again", () => {
  const { alt, zone, terrain } = place(2.4);
  const [ramp] = readRelief(zone, terrain, nothing, anywhere);
  assert.ok(ramp);
  assert.ok(Math.abs(ramp.q[1] - 15) < 0.1 && Math.abs(ramp.q[0] - 19.5) < 1, `${ramp.q}`);
  assert.ok(ramp.out[1] > 0.99);
  assert.ok(Math.abs(rampHeight(ramp, ramp.length, 30) - 30) < 0.01);
  assert.ok(rampHeight(ramp, 0, 30) < 28.2);
  assert.ok(alt.every((v) => v > 29.9));
});

test("relief: a shallow hollow is only filled", () => {
  const { alt, zone, terrain } = place(0.8);
  assert.equal(readRelief(zone, terrain, nothing, anywhere).length, 0);
  assert.ok(alt.every((v) => v > 29.9));
});

test("relief: a way down under a raised car park is a ramp too, with its door on the cliff", () => {
  const alt = new Float32Array(SIDE * SIDE);
  for (let z = 0; z < SIDE; z++)
    for (let x = 0; x < SIDE; x++) alt[z * SIDE + x] = z >= 20 ? 31.5 : z >= 10 && x > 17 && x < 22 ? 30 - (z - 9) * 0.16 : 30;
  const [ramp] = readRelief({ buildings: [] } as unknown as Zone, { X0: 0, Z0: 0, L: 40, H: 40, l: SIDE, h: SIDE, alt }, nothing, anywhere);
  assert.ok(ramp && ramp.out[1] < -0.6, `${ramp?.out}`);
  assert.ok(Math.abs(ramp.q[1] - 20) < 1.5);
});

test("relief: a hollow drawn by hand is left alone", () => {
  const drawn = place(2);
  readRelief(drawn.zone, drawn.terrain, () => true, anywhere);
  assert.ok(Math.min(...drawn.alt) < 28.5);
});

test("relief: the pit of an underpass does not spill over its retaining wall", () => {
  const { alt, terrain } = place(0);
  for (let z = 5; z < 30; z++) for (let x = 10; x < 24; x++) alt[z * SIDE + x] = 25; // the underpass, two meters too wide on its left
  const wall = [
    [12, 5, 30, 25],
    [12, 30, 30, 25],
  ];
  holdGround(terrain, [{ p: wall, side: 1, pit: true }]);
  assert.equal(alt[15 * SIDE + 10], 30);
  assert.equal(alt[15 * SIDE + 16], 25);
});

test("relief: nobody climbs along a retaining wall, on either side and around its corner", () => {
  const { terrain } = place(0);
  const wall = [
    [10, 20, 32, 30],
    [15, 20, 32, 30],
    [20, 20, 32, 30],
    [20, 25, 32, 30],
    [20, 30, 32, 30],
  ];
  // Walking east then south, the high ground is on the right: inside the corner.
  const height = relief.besideWalls(terrain, [{ p: wall, side: 1 }], () => 31);
  for (const [x, z, y] of [
    [15, 19.9, 30],
    [15, 20.1, 32],
    [20.1, 25, 30],
    [19.9, 25, 32],
    [20.5, 19.4, 30],
    [19.5, 20.6, 32],
    [12, 24, 31],
  ])
    assert.equal(height(x, z), y, `${x},${z}`);
});

test("relief: a ramp bends gently at both ends, and never goes back up", () => {
  const ramp = { q: [0, 0] as V2, out: [1, 0] as V2, width: 4, length: 9.6, top: 35, floor: 32.3 };
  const heights = Array.from({ length: 97 }, (_, k) => rampHeight(ramp, k / 10, 33.65));
  assert.equal(heights[0], 32.3);
  assert.ok(Math.abs(heights[96] - 33.65) < 1e-9);
  const slopes = heights.slice(1).map((y, k) => (y - heights[k]) / 0.1);
  assert.ok(
    slopes.every((s) => s >= -1e-9 && s < 0.24),
    `${Math.max(...slopes)}`,
  );
  assert.ok(slopes.slice(1).every((s, k) => Math.abs(s - slopes[k]) < 0.02));
});
