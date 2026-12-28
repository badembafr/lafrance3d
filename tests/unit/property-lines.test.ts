import assert from "node:assert/strict";
import { test } from "node:test";
import { boundaries, followed, UNLIKELY } from "../../tools/helpers/property-lines.ts";

const plot = {
  geometry: {
    type: "MultiPolygon",
    coordinates: [[[[0, 0], [20, 0], [20, 30], [0, 30], [0, 0]]]], // biome-ignore format: a square reads better on one line
  },
};
const lines = boundaries([plot], ([x, y]) => [x, -y]);

test("a plot gives its four sides", () => {
  assert.equal(lines.length, 4);
  assert.deepEqual(lines[0], [0, -0, 20, -0]);
});

test("a fence along a side is kept, even half a meter off", () => {
  assert.equal(followed([0.5, -2, 0.5, -28], lines), 1);
});

test("a wall across the sidewalk or in the middle of a yard is unlikely", () => {
  assert.ok(followed([-4, -5, 0, -9], lines) < UNLIKELY);
  assert.ok(followed([10, -5, 10, -25], lines) < UNLIKELY);
});
