import assert from "node:assert/strict";
import test from "node:test";
import { driver, newDriver } from "../../src/game/car-driving.ts";
import type { Circle, Terrain } from "../../src/game/riding.ts";
import { resting, type Struck, shove, slideOn } from "../../src/game/shoving.ts";
import { Area } from "../../src/shared/coordinates.ts";

const OPEN = { pushOut: () => ({ x: 0, z: 0, hit: false, narrow: false }) };
const IDLE = { advance: 0, brake: 0, turn: 0, fast: false, wheelie: false, handbrake: false, pivot: 0, touch: false };
const HANDLING = { power: 225, pull: 9.6, rear: 0.78, grip: 1.12, topSpeed: 81, gears: null, mass: 1600 };

/** The player drives into something of that weight, ten meters ahead. Returns how fast each one goes half a second after the blow. */
function crash(mass: number, speed: number) {
  const slide = resting();
  let box = { x: 10, z: 0, heading: Math.PI / 2, half: 2.2, wide: 0.9 };
  const body: Struck = {
    mass,
    get velocity(): [number, number] {
      return [slide.vx, slide.vz];
    },
    shove: (by, at) => shove(slide, box, by, at),
  };
  const terrain = {
    ground: () => 0,
    walls: { cellar: () => null, isFree: () => true, ...OPEN },
    movers: (): Circle[] => [[box.x, box.z, 0.9, body]],
    limits: new Area([{ x0: -1e6, z0: -1e6, x1: 1e6, z1: 1e6 }], 0),
  } as unknown as Terrain;
  const car = Object.assign(newDriver(), { v: speed });
  for (let t = 0; t < 10 / speed + 0.3; t += 1 / 60) {
    driver(car, IDLE, 1 / 60, terrain, [], HANDLING);
    box = slideOn(slide, box, 1 / 60, OPEN);
  }
  return { mine: car.v, its: Math.hypot(slide.vx, slide.vz), moved: box.x - 10, damage: car.damage };
}

test("shoving: a light car flies away, a bus hardly moves", () => {
  const [small, van, bus] = [900, 2200, 12500].map((mass) => crash(mass, 14));
  assert.ok(small.moved > van.moved && van.moved > bus.moved, `${small.moved} ${van.moved} ${bus.moved}`);
  assert.ok(small.moved > 1 && bus.moved < 0.5);
  assert.ok(small.mine > bus.mine);
  assert.ok(bus.damage > small.damage);
});

test("shoving: a blow on the corner turns the car, one in the middle does not", () => {
  const box = { x: 0, z: 0, heading: 0, half: 2.2, wide: 0.9 };
  const [corner, middle] = [resting(), resting()];
  shove(corner, box, [0, 4], [2, -0.9]);
  shove(middle, box, [0, 4], [0, -0.9]);
  assert.ok(corner.spin > 0.5);
  assert.ok(Math.abs(middle.spin) < 1e-9);
});

test("shoving: it comes to rest, and a wall stops it", () => {
  const slide = Object.assign(resting(), { vx: 9 });
  let box = { x: 0, z: 0, heading: 0, half: 2.2, wide: 0.9 };
  const wall = {
    pushOut: ({ x }: { x: number }, r: number) => ({ x: Math.min(0, 6 - r - x), z: 0, hit: x > 6 - r, narrow: false }),
  };
  for (let t = 0; t < 6; t += 1 / 60) box = slideOn(slide, box, 1 / 60, wall);
  assert.ok(slide.rests > 1);
  assert.ok(box.x < 6 - 2.2 + 0.05, `${box.x}`);
});
