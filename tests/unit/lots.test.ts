import assert from "node:assert/strict";
import test from "node:test";
import { type LotSurvey, paintOf, parkInBays } from "../../src/world/street/lots.ts";

/** Ten meters of bays along the north edge of a yard. */
const yard: LotSurvey = {
  name: "yard",
  poly: [
    [0, 0],
    [12, 0],
    [12, 12],
    [0, 12],
  ],
  rows: [{ from: [1, 1], to: [11, 1], line: [0, 4], bays: 4 }],
};

test("lots: one line on each side of every bay", () => {
  assert.deepEqual(
    paintOf(yard).map(({ pts }) => pts[0][0]),
    [1, 3.5, 6, 8.5, 11],
  );
});

test("lots: a car the laser turned stands in its bay again, two never share one, and those of the street are left alone", () => {
  const cars = [
    [2, 3, 0.2, 1.5],
    [2.6, 3.2, 1.1, 1.5],
    [30, 3, 0.7, 1.5],
  ];
  const parked = parkInBays([yard], cars);
  assert.equal(parked.length, 3);
  assert.deepEqual(parked[0].slice(0, 2), [2.25, 3]);
  assert.deepEqual(parked[1].slice(0, 2), [4.75, 3]);
  assert.ok(parked.slice(0, 2).every((c) => Math.abs(Math.sin(c[2])) > 0.999));
  assert.deepEqual(parked[2], cars[2]);
});

test("lots: a car where there is no bay is gone", () => {
  assert.equal(parkInBays([yard], [[6, 11, 0, 1.5]]).length, 0);
});
