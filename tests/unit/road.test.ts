import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { boundsOf, offRoad, readRoad } from "../../tools/zone/road.ts";
import { touching } from "../../tools/zone/zone-index.ts";

const road = readRoad();
const [first, last] = road.ends.map((id) => JSON.parse(readFileSync(`public/zones/${id}/zone.json`, "utf8")));

test("each piece shares a side with the next one, and with the district at its end", () => {
  const chain = [first.bounds, ...road.pieces.map((p) => boundsOf(road, p.frame)), last.bounds];
  for (let i = 1; i < chain.length; i++) assert.ok(touching(chain[i - 1], chain[i]), `piece ${i - 1} does not touch piece ${i}`);
});

test("two pieces never rebuild the same ground", () => {
  const all = [first.bounds, ...road.pieces.map((p) => boundsOf(road, p.frame)), last.bounds];
  for (const [i, a] of all.entries())
    for (const [j, b] of all.entries())
      if (i < j) assert.ok(a.xmax <= b.xmin || b.xmax <= a.xmin || a.ymax <= b.ymin || b.ymax <= a.ymin, `pieces ${i} and ${j} overlap`);
});

test("the pieces have sizes that the tools accept, and numbers in order", () => {
  road.pieces.forEach(({ n, frame: [x0, z0, x1, z1] }, i) => {
    assert.equal(n, i + 1);
    for (const v of [x0, z0, x1, z1]) assert.ok(v % 5 === 0);
    for (const [name, side] of [
      ["width", x1 - x0],
      ["depth", z1 - z0],
    ] as const)
      assert.ok(side >= 100 && side <= 500, `piece ${n}: ${name} of ${side} m`);
  });
});

test("both ends share the origin of the road: the two halves meet", () => {
  for (const { origin, id } of [first, last]) assert.deepEqual(origin, road.origin, id);
});

test("a district of the road that is not a piece of the plan is refused", () => {
  const bounds = boundsOf(road, road.pieces[1].frame);
  assert.equal(offRoad(road, { id: "a", bounds, chain: road.chain }), null);
  assert.match(offRoad(road, { id: "a", bounds: { ...bounds, xmax: bounds.xmax + 5 }, chain: road.chain }) ?? "", /not a piece/);
  assert.equal(offRoad(road, { id: "elsewhere", bounds: { ...bounds, xmax: bounds.xmax + 5 } }), null);
  assert.ok(existsSync(`public/zones/${road.chain}/zone.json`));
});
