import assert from "node:assert/strict";
import { test } from "node:test";
import { inOrder, measure, type Place, why } from "../../tools/helpers/landmarks.ts";

const box = (x: number, y: number, side = 12): [number, number][] => [
  [x, y],
  [x + side, y],
  [x + side, y + side],
  [x, y + side],
  [x, y],
];
const building = (id: string, x: number, y: number, height: number) => ({ id, polys: [[box(x, y)]], usage: "Résidentiel", height, lidar: null });
const place = (buildings: Place["buildings"]): Place => ({
  bounds: { xmin: 0, ymin: 0, xmax: 200, ymax: 200 },
  origin: { x: 0, y: 0 },
  roads: [
    {
      name: "Rue A",
      level: 0,
      pts: [
        [10, 100],
        [150, 100],
      ],
    },
    {
      name: "Rue B",
      level: 0,
      pts: [
        [150, 100],
        [150, 190],
      ],
    },
  ],
  osm: [],
  buildings,
});

test("what stands at the end of a street, at a crossing, comes before an ordinary wall", () => {
  const found = inOrder(measure(place([building("ordinary", 40, 110, 12), building("corner", 156, 94, 12), building("hidden", 40, 130, 11)])));
  assert.equal(found[0].id, "corner");
  assert.match(why(found[0]), /crossing/);
  assert.equal(found.at(-1)?.id, "hidden");
});

test("a tower is seen above the houses in front of it", () => {
  const meters = (height: number) =>
    measure(place([building("front", 40, 110, 8), building("behind", 40, 130, height)])).find((b) => b.id === "behind")!.meters;
  assert.ok(meters(45) > meters(8));
});
