import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

/** Lower and wider than this, in meters, a wall is a slab: on a road it looks like a block that somebody dropped. */
const SLAB = { height: 0.35, width: 0.45 };

test("slabs: a survey never lays a bare block on the ground, an island has a curb", () => {
  const entries: { id: string }[] = JSON.parse(readFileSync("public/zones/index.json", "utf8"));
  for (const { id } of entries) {
    const file = `zones/${id}/structures.json`;
    if (!existsSync(file)) continue;
    const { walls = [] }: { walls?: { name?: string; h?: number; ep?: number }[] } = JSON.parse(readFileSync(file, "utf8"));
    const slabs = walls.filter((w) => (w.h ?? 9) <= SLAB.height && (w.ep ?? 0) >= SLAB.width);
    assert.deepEqual(
      slabs.map((w) => w.name),
      [],
      `${id}: make them \`islands\`, or leave them out`,
    );
  }
});
