import assert from "node:assert/strict";
import { test } from "node:test";
import type { Zone } from "../../src/data/zone.ts";
import { Boat, KINDS } from "../../src/game/boat.ts";
import { Obstacles } from "../../src/game/obstacles.ts";
import type { Command, Terrain } from "../../src/game/riding.ts";
import { newWalker } from "../../src/game/state.ts";
import { Swimmer } from "../../src/game/swimming.ts";
import { Area, type V2 } from "../../src/shared/coordinates.ts";
import { Lock } from "../../src/world/nature/lock.ts";
import { Waterway } from "../../src/world/nature/waterway.ts";

const STILL: Command = { advance: 0, brake: 0, turn: 0, fast: false, wheelie: false, handbrake: false, pivot: 0, touch: false };
const [LOW, HIGH, TOP] = [28, 32, 33];

/** A straight canal that climbs toward +x: twelve meters wide, a chamber from x = 0 to 40 between two gates. */
function canal() {
  const rectangle = (x0: number, x1: number, y: number) => Float32Array.from([x0, y, -6, x1, y, 6, x1, y, -6, x0, y, -6, x0, y, 6, x1, y, 6]);
  const still = Float32Array.from([...rectangle(-100, 0, LOW), ...rectangle(40, 140, HIGH)]);
  const water = new Waterway(still, [rectangle(0, 40, HIGH)]);
  const zone = { water: [] } as unknown as Zone;
  const walls = new Obstacles([], zone, [
    [-100, -6, 140, -6, LOW, 0],
    [140, 6, -100, 6, LOW, 0],
  ]);
  const gate = (x: number) => ({ hinge: [x, -6] as V2, closed: [x, 6] as V2, open: [x + 12, -6] as V2 });
  const survey = { trim: TOP, aval: LOW, upstream: HIGH, chambers: [{ name: "sas", level: HIGH, down: gate(0), up: gate(40) }] };
  const lock = new Lock(survey, water, walls);
  const terrain: Terrain = {
    ground: () => TOP,
    walls,
    movers: () => [],
    limits: new Area([{ x0: -95, z0: -50, x1: 135, z1: 50 }], 0),
    water: (p) => water.levelAt(p) !== null,
  };
  return { water, walls, lock, terrain };
}

test("the water has a level everywhere it is, and none on land", () => {
  const { water } = canal();
  assert.equal(water.levelAt([-50, 0]), LOW);
  assert.equal(water.levelAt([20, 3]), HIGH);
  assert.equal(water.levelAt([90, 0]), HIGH);
  assert.equal(water.levelAt([90, 8]), null);
  water.fill(water.basins[0], 30);
  assert.equal(water.levelAt([20, 3]), 30);
});

test("a boat pushed against a quay slides along it without shaking, and never leaves the water", () => {
  const { water, terrain } = canal();
  const boat = new Boat(KINDS.skiff, [-60, 0], 0.7, water);
  terrain.walls.y = boat.level;
  const headings: number[] = [];
  for (let t = 0; t < 10; t += 1 / 60) {
    boat.steer({ ...STILL, advance: 1, turn: 0.3 }, 1 / 60, terrain, [boat]);
    assert.ok(water.levelAt(boat.position) !== null, "in the water");
    assert.ok(Math.abs(boat.position[1]) < 6, "between the quays");
    headings.push(boat.heading);
  }
  let shakes = 0;
  for (let i = 2; i < headings.length; i++) {
    const [a, b] = [headings[i - 1] - headings[i - 2], headings[i] - headings[i - 1]];
    if (a * b < 0 && Math.abs(b) > 0.002) shakes++;
  }
  assert.ok(shakes < 4, `${shakes} shakes`);
});

test("a barge takes much longer than a small boat to leave and to stop", () => {
  const reached = (kind: (typeof KINDS)["skiff"], turned: number) => {
    const { water, terrain } = canal();
    const boat = new Boat(kind, [-60, 0], turned, water);
    for (let t = 0; t < 4; t += 1 / 60) boat.steer({ ...STILL, advance: 1 }, 1 / 60, terrain, [boat]);
    return boat.along;
  };
  assert.ok(reached(KINDS.skiff, 0) > 4);
  assert.ok(reached({ ...KINDS.barge, length: 30, half: 3 }, 0) < 1);
});

test("the lock brings a boat down: gate, water, gate, and nobody goes through a closed one", () => {
  const { water, lock, terrain } = canal();
  const boat = new Boat(KINDS.skiff, [62, 0], Math.PI, water);
  const seen = new Set<string>();
  /** Goes toward the lower reach at walking pace, as a careful pilot would. */
  const step = () => {
    terrain.walls.y = boat.level;
    boat.steer({ ...STILL, advance: boat.along < 1.5 ? 0.5 : 0 }, 1 / 30, terrain, [boat]);
    const { notice } = lock.advance(1 / 30, [boat]);
    if (notice) seen.add(notice);
  };
  let t = 0;
  for (; t < 240 && boat.position[0] > -20; t += 1 / 30) step();
  assert.ok(boat.position[0] <= -20, `out in time, reached x = ${boat.position[0].toFixed(1)}`);
  assert.equal(boat.level, LOW);
  assert.equal(water.basins[0].level, LOW);
  assert.ok(
    [...seen].some((s) => s.includes("4,0 m")),
    [...seen].join(" / "),
  );
});

test("a closed gate is a footbridge, an open one is not", () => {
  const { water, lock, terrain } = canal();
  assert.equal(Number.isNaN(lock.deck(40, 0)), false);
  assert.ok(lock.deck(40, 0) > TOP);
  assert.ok(Number.isNaN(lock.deck(60, 0)));
  const boat = new Boat(KINDS.skiff, [62, 0], Math.PI, water);
  for (let t = 0; t < 30; t += 1 / 30) {
    terrain.walls.y = boat.level;
    boat.steer({ ...STILL, advance: boat.along < 0.3 && boat.position[0] > 58 ? 0.2 : 0 }, 1 / 30, terrain, [boat]);
    lock.advance(1 / 30, [boat]);
  }
  assert.ok(Number.isNaN(lock.deck(40, 0)), "the upper gate is open");
});

test("a swimmer falls in, floats at the level of the water, and gets out by a ladder", () => {
  const { water, lock, terrain } = canal();
  const ladder = { at: [-50, 6] as V2, land: [0, 1] as V2, low: LOW - 0.7, top: TOP };
  let splashes = 0;
  const swimmer = new Swimmer(water, [ladder], terrain.ground, lock.deck, () => {
    splashes++;
  });
  const p = Object.assign(newWalker(), { x: -50, z: 2, y: TOP, heading: Math.PI / 2 });
  terrain.walls.y = LOW;
  assert.equal(swimmer.advance(p, STILL, 1 / 60, terrain, 0), true);
  assert.equal(p.y, LOW);
  assert.ok(Math.abs(p.h - (TOP - LOW)) < 0.01, "still up in the air");
  p.h = 0;
  for (let t = 0; t < 12 && !swimmer.climbs; t += 1 / 60) swimmer.advance(p, { ...STILL, advance: 1 }, 1 / 60, terrain, Math.PI / 2);
  assert.ok(splashes > 0);
  assert.ok(swimmer.climbs, "catches the ladder by swimming against the wall");
  for (let t = 0; t < 12 && swimmer.climbs; t += 1 / 60) swimmer.advance(p, STILL, 1 / 60, terrain, 0);
  assert.equal(p.y, TOP);
  assert.ok(p.z > 6);
  assert.equal(swimmer.advance(p, STILL, 1 / 60, terrain, 0), false);
});

test("a hole lower than the water is not a bank", () => {
  const { water, lock, terrain } = canal();
  const ground = (x: number, z: number) => (water.levelAt([x, z]) === null ? LOW - 1 : terrain.ground(x, z));
  const swimmer = new Swimmer(water, [], ground, lock.deck, () => {});
  const p = Object.assign(newWalker(), { x: -50, z: 2, y: LOW, heading: Math.PI / 2 });
  terrain.walls.y = LOW;
  for (let t = 0; t < 12; t += 1 / 60) swimmer.advance(p, { ...STILL, advance: 1 }, 1 / 60, terrain, Math.PI / 2);
  assert.notEqual(water.levelAt([p.x, p.z]), null, "still in the water");
});
