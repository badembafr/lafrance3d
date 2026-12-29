import assert from "node:assert/strict";
import test from "node:test";
import { clearUnder, climbed, deckOf, type Flight, wayUp } from "../../src/world/street/flights.ts";
import { staircases } from "../../tools/zone/stairs.ts";

/** Up along x, from 10 to 16 at the height 32, then a terrace. */
const flight: Flight = {
  quad: [
    [10, 4],
    [10, 7],
    [16, 7],
    [16, 4],
  ],
  foot: 30,
  head: 32,
  steps: 12,
  mat: "concrete",
  tint: "#b9b4a9",
};
const hill = (x: number) => 30 + 2 * Math.max(0, Math.min(1, (x - 10) / 6));

test("a staircase of the map is measured on the laser", () => {
  // The map draws it a little too short, a little aside, and from top to bottom.
  const ground = (x: number, z: number) => (z > 4 && z < 7 ? hill(x) : x < 13 ? 30 : 32);
  const [found] = staircases(
    [
      {
        pts: [
          [15.4, 5.2],
          [10.8, 5.2],
        ],
        tags: { highway: "steps", surface: "metal" },
      },
    ],
    ground,
    ground,
    [],
  );
  assert.ok(found);
  assert.ok(Math.abs(found.foot - 30) < 0.1 && Math.abs(found.head - 32) < 0.1, `${found.foot} ${found.head}`);
  const [a, b, c, d] = found.quad;
  assert.ok(Math.abs(a[0] - 10) < 0.5 && Math.abs(c[0] - 16) < 0.5, `from ${a[0]} to ${c[0]}`);
  assert.ok(a[1] < b[1] && d[1] < c[1], "left is on the left of whoever climbs");
  assert.equal(found.steps, 13);
});

test("a curb is not a staircase, and one that hangs on a bridge is left to a survey", () => {
  const line = {
    pts: [
      [10, 5],
      [16, 5],
    ] as [number, number][],
    tags: { highway: "steps" } as Record<string, string>,
  };
  assert.equal(staircases([line], () => 30, null, []).length, 0);
  assert.equal(staircases([{ ...line, tags: { ...line.tags, bridge: "yes" } }], hill, null, []).length, 0);
  assert.equal(staircases([line], hill, null, [flight]).length, 0);
});

test("one climbs a flight step by step, and nobody stands on it from beside", () => {
  assert.ok(Number.isNaN(wayUp(flight, 13, 8)));
  assert.equal(climbed(flight, 0), 30);
  assert.equal(climbed(flight, 1), 32);
  let last = 30;
  for (let t = 0; t <= 1; t += 0.01) {
    const y = climbed(flight, t);
    assert.ok(y >= last - 1e-9 && y - last < 0.17);
    last = y;
  }
});

test("its open sides stop people, not its ends", () => {
  const deck = deckOf({ ...flight, rails: [true, true] }, () => 30);
  assert.ok(Math.abs(deck.height(13, 5.5) - 31) < 0.2);
  assert.ok(Number.isNaN(deck.height(13, 9)));
  for (const [a, b] of deck.sides) assert.ok(a[1] === b[1] && (a[1] === 4 || a[1] === 7), "a side runs along the flight");
});

test("people pass under a footbridge, never under a flight on the ground", () => {
  const { bar } = deckOf({ ...flight, open: true, steps: 0, foot: 36, head: 36 }, () => 30);
  assert.ok(bar > 32 && bar < 36);
  assert.ok(deckOf(flight, () => 30).bar < 0);
});

test("the slope that the laser saw does not show through the steps", () => {
  const [l, h] = [30, 12];
  const alt = new Float32Array(l * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < l; i++) alt[j * l + i] = j >= 4 && j <= 7 ? hill(i) : 30;
  clearUnder([flight], { X0: 0, Z0: 0, l, h, alt });
  assert.equal(alt[5 * l + 13], 30);
  assert.equal(alt[5 * l + 20], 32, "the terrace is left alone");
});
