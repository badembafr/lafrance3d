import assert from "node:assert/strict";
import { test } from "node:test";
import { Area, type Frame, inFrame, together } from "../../src/shared/coordinates.ts";

const west: Frame = { x0: 0, z0: 0, x1: 100, z1: 100 };
/** Shares sixty meters of side with the first one. */
const east: Frame = { x0: 100, z0: 40, x1: 200, z1: 140 };

test("one district: a margin along its four edges", () => {
  assert.ok(inFrame([50, 50], west, 20));
  assert.ok(!inFrame([90, 50], west, 20));
  assert.deepEqual(new Area([west], 8).hold(300, 50), [92, 50]);
});

test("two districts that touch: no edge between them, and the other edges still hold", () => {
  const both = together([west, east]);
  assert.deepEqual([both.x0, both.z0, both.x1, both.z1], [0, 0, 200, 140]);
  assert.ok(inFrame([99, 70], both, 20), "on the side they share");
  assert.ok(!inFrame([99, 20], both, 20), "on a side that leads nowhere");
  assert.ok(!inFrame([150, 20], both), "in the empty corner of the rectangle around them");
  const area = new Area([west, east], 8);
  for (let x = 20; x < 180; x += 0.5) assert.deepEqual(area.hold(x, 70), [x, 70], `straight on at ${x}`);
  assert.deepEqual(area.hold(99, 20), [92, 20], "held where nothing goes on");
  assert.ok(!area.has(99, 20) && area.has(99, 70));
  // A boat three meters wide passes too.
  for (let x = 20; x < 180; x += 0.5) assert.deepEqual(area.hold(x, 70, 3), [x, 70], `a boat at ${x}`);
});

test("the ground opens when a district arrives, and closes when it leaves", () => {
  const area = new Area([west], 8);
  assert.deepEqual(area.hold(120, 70), [92, 70]);
  area.reset([west, east]);
  assert.deepEqual(area.hold(120, 70), [120, 70]);
  area.reset([west]);
  assert.deepEqual(area.hold(120, 70), [92, 70]);
});

test("two districts that only share a corner do not open a passage", () => {
  const corner: Frame = { x0: 100, z0: 100, x1: 200, z1: 200 };
  const area = new Area([west, corner], 8);
  assert.notDeepEqual(area.hold(100, 100), [100, 100]);
});
