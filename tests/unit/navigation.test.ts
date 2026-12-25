import assert from "node:assert/strict";
import test from "node:test";
import type { Zone } from "../../src/data/zone.ts";
import { Guide, Streets } from "../../src/game/navigation.ts";
import type { V2 } from "../../src/shared/coordinates.ts";

const road = (pts: V2[], direction = "Double sens") => ({ pts, direction, level: 0, nature: "Route à 1 chaussée", name: "x" });
/** A square block of 100 m, whose north side goes one way, to the east. */
const zone = {
  roads: [
    road([[0, 0], [100, 0]], "Sens direct"),
    road([[100, 0], [100, 100]]),
    road([[100, 100], [0, 100]]),
    road([[0, 100], [0, 0]]),
  ],
} as unknown as Pick<Zone, "roads">; // biome-ignore format: a small map
const length = (l: V2[] | null) => (l ?? []).reduce((s, p, i) => (i ? s + Math.hypot(p[0] - l![i - 1][0], p[1] - l![i - 1][1]) : 0), 0);

test("GPS: the shortest way, but never against the traffic by car", () => {
  assert.ok(Math.abs(length(new Streets(zone, true).way([10, 0], [90, 0])) - 80) < 1);
  assert.ok(Math.abs(length(new Streets(zone, false).way([100, 40], [0, 40])) - 180) < 1);
  assert.ok(Math.abs(length(new Streets(zone, true).way([100, 40], [0, 40])) - 220) < 1);
});

test("GPS: the line shortens on the way, comes back when lost, and stops on arrival", () => {
  const guide = new Guide(zone);
  guide.start([0, 0], [100, 90], true);
  const start = guide.left;
  assert.equal(guide.advance([50, 2], true), false);
  assert.ok(guide.left < start - 40);
  guide.advance([0, 60], true);
  assert.ok(guide.goal && Math.hypot(guide.line[0][0], guide.line[0][1] - 60) < 1);
  assert.equal(guide.advance([99, 85], true), true);
  assert.equal(guide.goal, null);
});
