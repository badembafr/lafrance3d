import assert from "node:assert/strict";
import { test } from "node:test";
import { cushionsOf } from "../../src/world/street/cushions.ts";

test("a speed cushion rises in the middle of its paint, and nowhere else", () => {
  const poly: [number, number][] = [
    [0, 0],
    [2, 0],
    [2, 3],
    [0, 3],
  ];
  const { rise, middles } = cushionsOf([
    { poly, c: 7, h: 0.065 },
    { poly: poly.map(([x, z]) => [x + 10, z]), c: 7 },
  ]);
  assert.deepEqual(middles, [[1, 1.5]]);
  assert.equal(rise(1, 1.5), 0.065);
  assert.ok(rise(0.1, 1.5) < 0.012, "the slope starts at the road");
  assert.equal(rise(-0.1, 1.5), 0);
  assert.equal(rise(11, 1.5), 0, "red paint alone stays flat");
});
