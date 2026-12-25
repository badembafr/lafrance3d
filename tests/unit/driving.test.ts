import assert from "node:assert/strict";
import test from "node:test";
import { bump, type Driver, driver, type Handling, newDriver } from "../../src/game/car-driving.ts";
import type { Command, Terrain } from "../../src/game/riding.ts";

const CAR: Handling = { power: 270, pull: 10.4, rear: 0.6, grip: 1.12, topSpeed: 72, gears: null };
const GEARED: Handling = { ...CAR, power: 225, gears: [14, 21, 29, 38, 48, 59, 70, 82] };
/** A flat, empty and endless parking lot. */
const LOT = {
  ground: () => 0,
  walls: { isFree: () => true, pushOut: () => ({ x: 0, z: 0, hit: false }) },
  movers: () => [],
  limits: { x0: -1e6, z0: -1e6, x1: 1e6, z1: 1e6 },
} as unknown as Terrain;
const IDLE: Command = { advance: 0, brake: 0, turn: 0, fast: false, wheelie: false, handbrake: false, pivot: 0, touch: false };

/** Drives for `seconds`, or until `done`; returns the time spent. */
function drive(car: Driver, keys: Partial<Command>, seconds: number, done = (_: Driver) => false, handling = CAR) {
  let t = 0;
  for (; t < seconds && !done(car); t += 1 / 60) driver(car, { ...IDLE, ...keys }, 1 / 60, LOT, [], handling);
  return t;
}

test("driving: 100 km/h in 3 to 4 seconds, and back to 0 in less than 40 meters", () => {
  for (const handling of [CAR, GEARED]) {
    const car = newDriver();
    const time = drive(car, { advance: 1 }, 10, (c) => c.v > 27.8, handling);
    assert.ok(time > 2.8 && time < 4, `${time.toFixed(2)} s`);
    const start = car.x;
    drive(car, { brake: 1 }, 10, (c) => c.v < 0.1, handling);
    assert.ok(car.x - start < 40, `${(car.x - start).toFixed(1)} m`);
  }
});

test("driving: a sudden swerve at 120 km/h does not send the car spinning", () => {
  const car = Object.assign(newDriver(), { v: 33 });
  drive(car, { turn: 1, advance: 0.3 }, 0.5);
  drive(car, { turn: -1, advance: 0.3 }, 0.6);
  drive(car, { advance: 0.3 }, 3);
  assert.ok(Math.abs(car.spin) < 0.05 && Math.abs(car.drift) < 0.3);
});

test("driving: the handbrake throws the rear out, without it the car follows its wheels", () => {
  const slide = (handbrake: boolean) => {
    const car = Object.assign(newDriver(), { v: 16 });
    let widest = 0;
    drive(car, { turn: 1, handbrake }, 1, (c) => {
      widest = Math.max(widest, Math.abs(Math.atan2(c.drift, c.v)));
      return false;
    });
    return (widest * 180) / Math.PI;
  };
  assert.ok(slide(true) > 25);
  assert.ok(slide(false) < 12);
});

test("driving: a high platform slows the car more than a curb, and fast more than slowly", () => {
  const lost = (v: number, rise: number) => {
    const car = Object.assign(newDriver(), { v });
    bump(car, rise, true, 0);
    bump(car, rise, false, 0);
    return 1 - car.v / v;
  };
  assert.ok(lost(8, 0.13) > 0.05 && lost(8, 0.13) < 0.25, `curb ${lost(8, 0.13).toFixed(2)}`);
  assert.ok(lost(14, 0.29) > 0.35, `platform ${lost(14, 0.29).toFixed(2)}`);
  assert.ok(lost(20, 0.29) > lost(5, 0.29));
  assert.equal(lost(10, 0.01), 0);
});
