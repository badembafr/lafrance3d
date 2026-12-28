import assert from "node:assert/strict";
import test from "node:test";
import type { Zone } from "../../src/data/zone.ts";
import { Itinerary } from "../../src/game/itinerary.ts";
import { Obstacles } from "../../src/game/obstacles.ts";
import type { V2 } from "../../src/shared/coordinates.ts";

const FRAME = { x0: -100, z0: -100, x1: 100, z1: 100 };
interface Road {
  pts: V2[];
  name?: string | null;
  direction?: string;
  width?: number | null;
}
const zoneOf = (roads: Road[]) =>
  ({
    frame: FRAME,
    water: [],
    roads: roads.map(({ pts, name = "Rue du Test", direction = "Double sens", width = 6 }) => ({
      pts,
      name,
      direction,
      width,
      nature: "Route à 1 chaussée",
      level: 0,
    })),
  }) as unknown as Zone;
const isIn = ({ x, z }: { x: number; z: number }) => Math.abs(x) < 100 && Math.abs(z) < 100;
/** Both ends of each way through the district. */
function waysOf(it: Itinerary) {
  const res: { from: { x: number; z: number }; to: { x: number; z: number }; steps: number[] }[] = [];
  for (let s = 0; s < it.length; s = it.end(s) + 3) {
    const steps = [];
    for (let d = s; d < it.end(s); d++) steps.push(Math.hypot(it.en(d + 1).x - it.en(d).x, it.en(d + 1).z - it.en(d).z));
    res.push({ from: it.en(s), to: it.en(it.end(s)), steps });
  }
  return res;
}
/** A crossroads: a two-way street from west to east, one that only comes in from the north, and one that only goes out to the south. */
const crossroads: Road[] = [
  {
    pts: [
      [-130, 0],
      [0, 0],
    ],
  },
  {
    pts: [
      [0, 0],
      [130, 0],
    ],
  },
  {
    pts: [
      [0, -140],
      [0, 0],
    ],
    direction: "Sens direct",
    name: "Rue du Nord",
  },
  {
    pts: [
      [0, 0],
      [0, 120],
    ],
    direction: "Sens direct",
    name: "Rue du Sud",
  },
];
const car = { seed: 5, length: 3000, bike: false, margin: 6, departure: [-20, 0] as V2, through: true };

test("journey of a car: it leaves the district by a real street, comes in by another one, and never jumps on its way", () => {
  const zone = zoneOf(crossroads);
  const ways = waysOf(new Itinerary(zone, new Obstacles([], zone), car));
  assert.ok(ways.length > 5, `${ways.length} ways`);
  ways.forEach(({ from, to, steps }, i) => {
    if (i) assert.ok(!isIn(from), `comes in at ${from.x}, ${from.z}`);
    assert.ok(!isIn(to), `leaves at ${to.x}, ${to.z}`);
    assert.ok(Math.max(...steps) < 1.6, `jumps by ${Math.max(...steps)} m`);
    // One-way streets are driven the right way.
    if (Math.abs(from.x) < 10) assert.ok(from.z < 0);
    if (Math.abs(to.x) < 10) assert.ok(to.z > 0);
  });
});

test("journey of a car: nobody enters a one-way street that leads nowhere, nor a cycle track", () => {
  const zone = zoneOf([
    ...crossroads,
    {
      pts: [
        [-50, 60],
        [0, 0],
      ],
      direction: "Sens inverse",
      name: "Impasse à sens unique",
    },
    {
      pts: [
        [-60, -60],
        [0, 0],
      ],
      direction: "Double sens",
      name: "Impasse",
    },
    {
      pts: [
        [0, 0],
        [60, -130],
      ],
      name: null,
      width: null,
    },
  ]);
  const it = new Itinerary(zone, new Obstacles([], zone), car);
  const away = (s: number) => Math.min(Math.abs(it.en(s).x), Math.abs(it.en(s).z));
  for (let s = 0; s < it.length; s++) assert.ok(away(s) < 4, `at ${it.en(s).x}, ${it.en(s).z}`);
});

test("journey of a car: past the edge of the map, a street goes straight on, but not through a building", () => {
  const zone = zoneOf(crossroads);
  const walls = new Obstacles([], zone);
  walls.addWalls([
    [
      [158, -30],
      [158, 30],
    ],
  ]);
  const ends = waysOf(new Itinerary(zone, walls, car)).map(({ to }) => to);
  const east = ends.filter(({ x }) => x > 100);
  const west = ends.filter(({ x }) => x < -100);
  assert.ok(east.length && west.length);
  for (const { x } of east) assert.ok(x > 140 && x < 158, `${x}`);
  for (const { x } of west) assert.ok(x < -180 && x > -200, `${x}`);
});

test("journey of a bike: one single circuit, inside the district", () => {
  const zone = zoneOf([
    {
      pts: [
        [-50, -50],
        [50, -50],
      ],
    },
    {
      pts: [
        [50, -50],
        [50, 50],
      ],
    },
    {
      pts: [
        [50, 50],
        [-50, 50],
      ],
    },
    {
      pts: [
        [-50, 50],
        [-50, -50],
      ],
    },
    {
      pts: [
        [50, 50],
        [150, 50],
      ],
    },
  ]);
  const it = new Itinerary(zone, new Obstacles([], zone), { ...car, bike: true, through: false });
  assert.equal(it.end(0), it.length);
  for (let s = 0; s < it.length; s++) assert.ok(isIn(it.en(s)));
});

test("a building hides the street behind it, a shed or a low wall does not", () => {
  const panel = (x: number, height: number) => [0, x * 100, -500, x * 100, 500, 0, height * 100, height * 100, 0, 1000, 0, 0];
  const zone = { water: [] } as unknown as Zone;
  const walls = new Obstacles([panel(10, 12), panel(-10, 2.4)], zone);
  walls.addWalls(
    [
      [
        [0, 10],
        [5, 10],
      ],
    ],
    () => 1,
  );
  assert.equal(walls.hides([0, 0], [20, 0]), true);
  assert.equal(walls.hides([0, 0], [20, 14]), false);
  assert.equal(walls.hides([0, 0], [-20, 0]), false);
  assert.equal(walls.hides([2, 0], [2, 20]), false);
});

test("journey of a bus: it stays on the street that has its stop, straight on, and comes back the other way", () => {
  const zone = zoneOf(crossroads);
  const bus = new Itinerary(zone, new Obstacles([], zone), { ...car, stops: [[-40, 5]] });
  assert.deepEqual([...new Set(bus.names)], ["Rue du Test"]);
  const ways = waysOf(bus);
  assert.ok(ways.length > 3, `${ways.length} ways`);
  for (const [i, { from, to }] of ways.entries()) {
    assert.ok(Math.abs(to.x - from.x) > 180, `way ${i} crosses the district`);
    if (i) assert.ok((to.x - from.x) * (ways[i - 1].to.x - ways[i - 1].from.x) < 0, `way ${i} comes back`);
  }
});
