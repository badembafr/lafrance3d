import assert from "node:assert/strict";
import { test } from "node:test";
import { suggestName, ZONE_ID, zoneId } from "../../tools/zone/naming.ts";
import { GOALS, LEVELS, progressOf } from "../../tools/zone/progress.ts";

const SAINT_DENIS = { town: "Saint-Denis", department: "93", departmentName: "Seine-Saint-Denis" };

test("a folder is department, town, district, without repeating the town", () => {
  assert.equal(zoneId(SAINT_DENIS, "Canal Saint-Denis"), "93-seine-saint-denis/saint-denis/canal");
  assert.equal(zoneId(SAINT_DENIS, "Gare de Saint-Denis"), "93-seine-saint-denis/saint-denis/gare");
  assert.equal(zoneId(SAINT_DENIS, "Saint-Denis"), "93-seine-saint-denis/saint-denis/saint-denis");
  assert.equal(zoneId({ town: "Lyon", department: "69", departmentName: "Rhône" }, "Place Bellecour"), "69-rhone/lyon/place-bellecour");
  const corsica = zoneId({ town: "L'Île-Rousse", department: "2B", departmentName: "Haute-Corse" }, "Place Paoli");
  assert.equal(corsica, "2b-haute-corse/l-ile-rousse/place-paoli");
  assert.match(corsica, ZONE_ID);
  for (const wrong of ["canal", "93/saint-denis/canal", "93-seine-saint-denis/saint-denis/../canal", "93-seine-saint-denis/saint-denis"])
    assert.doesNotMatch(wrong, ZONE_ID);
});

test("a district nobody named takes the name of its monument, or of its main street", () => {
  const inside = ([x]: [number, number]) => x < 100;
  const road = (name: string | null, length: number) => ({
    name,
    pts: [
      [0, 0],
      [length, 0],
    ] as [number, number][],
  });
  const roads = [road("Rue Longue", 90), road("Place du Marché", 40), road(null, 99)];
  const monument = { tags: { historic: "church", name: "Basilique" }, pts: [[5, 5]] as [number, number][] };
  assert.equal(suggestName([monument], roads, inside), "Basilique");
  assert.equal(suggestName([{ ...monument, pts: [[500, 5]] }], roads, inside), "Place du Marché", "a square counts more than a street");
  assert.equal(suggestName([], [], inside), null);
});

const square = (x: number): [number, number][] => [
  [x, 0],
  [x + 10, 0],
  [x + 10, 10],
  [x, 10],
  [x, 0],
];
const building = (id: string, x: number) => ({ id, polys: [[square(x)]], height: 9, lidar: { median: 9 } });
/** South wall of a building: it faces heading 180. */
const south = (bat: string, x: number) => ({ bat, a: [x, 0] as [number, number], b: [x + 10, 0] as [number, number], length: 10, state: "none" });
const TOWN = {
  origin: { x: 0, y: 0 },
  roads: [
    {
      name: "Rue Longue",
      pts: [
        [0, -5],
        [40, -5],
      ] as [number, number][],
    },
  ],
  buildings: [building("church", 0), building("house", 20)],
  facades: [south("church", 0), south("house", 20)],
  osm: [{ tags: { building: "church", name: "Basilique" }, pts: square(0) }],
};

test("a monument asks for much more than an ordinary street, and comes first", () => {
  const { lines, tasks } = progressOf(TOWN, {});
  assert.deepEqual([lines[0].place, lines[0].goal, lines[0].done], ["Basilique", GOALS.landmark, LEVELS.roof]);
  assert.deepEqual([lines[1].place, lines[1].goal], ["Rue Longue", GOALS.street]);
  assert.deepEqual([tasks[0].building, tasks[0].to], ["church", LEVELS.photo]);
});

test("only the walls really seen count as detailed", () => {
  const level = (survey: object) => progressOf(TOWN, { house: survey }).lines.find((l) => l.place === "Rue Longue")!.done;
  assert.equal(level({ wall: "#fff" }), LEVELS.colors);
  assert.equal(level({ wall: "#fff", compositions: [{ heading: 180 }] }), LEVELS.windows);
  assert.equal(level({ wall: "#fff", compositions: [{ heading: 0 }] }), LEVELS.colors, "the windows of the other side");
  assert.equal(level({ wall: "#fff", compositions: [{ heading: 180, assumed: true }] }), LEVELS.colors, "copied from another side");
  assert.equal(level({ photos: [{ a: [20, 0], b: [30, 0] }] }), LEVELS.photo);
});
