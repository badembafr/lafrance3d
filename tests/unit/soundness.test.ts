import assert from "node:assert/strict";
import { test } from "node:test";
import { Soundness } from "../../src/game/soundness.ts";

test("an impossible number goes back to its last sound value, and nothing else moves", () => {
  const warn = console.warn;
  console.warn = () => {};
  const car = { x: 3, v: 12, name: "car", worn: [0, 0] };
  const sound = new Soundness("car");
  assert.equal(sound.check(car), false);
  Object.assign(car, { x: 4, v: Number.NaN });
  assert.equal(sound.check(car), true);
  assert.deepEqual(car, { x: 4, v: 12, name: "car", worn: [0, 0] });
  console.warn = warn;
});
