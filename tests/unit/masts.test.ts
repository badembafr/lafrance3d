import assert from "node:assert/strict";
import { test } from "node:test";
import type { V2 } from "../../src/shared/coordinates.ts";
import { offTheRails } from "../../src/world/life/tracks.ts";
import { Line } from "../../src/world/street/network.ts";

const straight = (z: number) =>
  new Line([
    [0, z],
    [100, z],
  ] as V2[]);

test("a mast never stands on the rails: between two tracks it goes to their middle, elsewhere it steps aside", () => {
  const lines = [straight(0), straight(3.4)];
  assert.ok(Math.abs(offTheRails([50, 0.6], lines)[1] - 1.7) < 0.05);
  assert.ok(Math.abs(offTheRails([50, -1.2], lines)[1] + 2.4) < 0.05);
  assert.deepEqual(offTheRails([50, 8], lines), [50, 8]);
});
