import assert from "node:assert/strict";
import { test } from "node:test";
import { Obstacles } from "../../src/game/obstacles.ts";
import { type Command, climb, gripOf, type Terrain, walk } from "../../src/game/riding.ts";
import { newWalker } from "../../src/game/state.ts";

const STILL = { advance: 0, brake: 0, turn: 0, fast: false, wheelie: false, handbrake: false, pivot: 0, touch: false } satisfies Command;
/** A wall across the way, one meter ahead. */
const facing = (top: number) => {
  const walls = new Obstacles([], { water: [] });
  walls.addWalls(
    [
      [
        [1, -5],
        [1, 5],
      ],
    ],
    () => top,
  );
  return { ground: () => 0, walls, movers: () => [], limits: { hold: (x: number, z: number) => [x, z], has: () => true } } as unknown as Terrain;
};

for (const top of [0.8, 1.6, 2.4])
  test(`a wall of ${top} m is climbed without a jump of the body, and the feet pass over it`, () => {
    const terrain = facing(top);
    const p = newWalker();
    assert.ok(climb(p, terrain));
    let last = { x: p.x, h: p.h };
    let crossed = false;
    for (let t = 0; t < 4 && p.over; t += 1 / 60) {
      walk(p, STILL, 1 / 60, terrain, 0);
      assert.ok(Math.abs(p.h - last.h) < 0.16 && Math.abs(p.x - last.x) < 0.16, `${last.h} then ${p.h}`);
      const grip = gripOf(p);
      if (last.x < 1 && p.x >= 1) {
        crossed = true;
        assert.ok(p.h > top - 0.4, `the feet are at ${p.h}`);
      }
      if (grip && !grip.over) assert.ok(p.x < 0.7, "the arms do their part in front of the wall");
      last = { x: p.x, h: p.h };
    }
    assert.ok(crossed && p.x > 1.3);
    assert.ok(p.h < 0.05);
  });

test("nobody climbs a facade", () => {
  assert.equal(climb(newWalker(), facing(6)), false);
});
