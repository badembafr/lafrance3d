import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import type { Entry } from "../../src/data/zone.ts";
import { drawnBy } from "../../tools/zone/ownership.ts";

const read = (file: string) => JSON.parse(readFileSync(`public/zones/${file}`, "utf8"));
const [west, east] = [0, 100].map((xmin) => ({ xmin, ymin: 0, xmax: xmin + 100, ymax: 100 }));
const square = (x: number, y: number): [number, number][] => [
  [x, y],
  [x + 20, y],
  [x + 20, y + 20],
  [x, y + 20],
];

test("a building astride a side is drawn once, wherever its first corner is", () => {
  for (const outline of [square(90, 40), square(90, 40).reverse(), square(-10, 40), square(190, 90), square(95, -10)]) {
    const owners = [west, east].filter((e) => drawnBy(outline, e, [west, east]));
    assert.equal(owners.length, 1, JSON.stringify(outline));
  }
  assert.equal(drawnBy(square(300, 300), west, [west, east]), false);
});

test("no building of the map is missing at the side of a district", () => {
  const drawn = new Set<string>();
  const expected = new Set<string>();
  for (const { id } of read("index.json") as Entry[]) {
    const { buildings, bounds: e, origin: o } = read(`${id}/zone.json`);
    const frame = { xmin: e.xmin - o.x, ymin: o.y - e.ymax, xmax: e.xmax - o.x, ymax: o.y - e.ymin };
    const owners = new Set(read(`${id}/city.json`).panels.map((p: number[]) => p[0]));
    const survey = `zones/${id}/structures.json`;
    const rebuilt = existsSync(survey) ? JSON.parse(readFileSync(survey, "utf8")).lock?.cabin.building : null;
    buildings.forEach((b: { id: string; height: number | null; polys: [number, number][][][] }, i: number) => {
      const reaches = b.polys.some(([outline]) => outline.some(([x, z]) => x > frame.xmin && x < frame.xmax && z > frame.ymin && z < frame.ymax));
      if (owners.has(i)) drawn.add(b.id);
      else if (reaches && b.id !== rebuilt && (b.height ?? 0) > 2.5) expected.add(b.id);
    });
  }
  assert.deepEqual(
    [...expected].filter((b) => !drawn.has(b)),
    [],
  );
});
