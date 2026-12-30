import assert from "node:assert/strict";
import test from "node:test";
import { bump, type Driver, driver, FLAT, type Handling, newDriver } from "../../src/game/car-driving.ts";
import type { Command, Terrain } from "../../src/game/riding.ts";
import { Area } from "../../src/shared/coordinates.ts";

const CAR: Handling = { power: 270, pull: 10.4, rear: 0.6, grip: 1.12, topSpeed: 72, gears: null };
const GEARED: Handling = { ...CAR, power: 225, gears: [14, 21, 29, 38, 48, 59, 70, 82] };
/** A flat, empty and endless parking lot. */
const LOT = {
  ground: () => 0,
  walls: { cellar: () => null, isFree: () => true, pushOut: () => ({ x: 0, z: 0, hit: false }) },
  movers: () => [],
  limits: new Area([{ x0: -1e6, z0: -1e6, x1: 1e6, z1: 1e6 }], 0),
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

test("driving: a slide ends like a braking, not like a wall", () => {
  const car = Object.assign(newDriver(), { v: 5, drift: 24 });
  let hardest = 0;
  let pace = Math.hypot(car.v, car.drift);
  drive(car, {}, 4, (c) => {
    const now = Math.hypot(c.v, c.drift);
    hardest = Math.max(hardest, (pace - now) * 60);
    pace = now;
    return false;
  });
  assert.ok(hardest < 2 * 9.81, `${(hardest / 9.81).toFixed(1)} g`);
});

test("driving: uphill takes longer, downhill goes faster, and a parked car stays where it is", () => {
  const after = (grade: number) => {
    const car = Object.assign(newDriver(), { slope: Math.atan(grade) });
    drive(car, { advance: 0.6 }, 4);
    return car.v;
  };
  assert.ok(after(0.12) < after(0) - 3 && after(-0.12) > after(0) + 3, `${after(0.12)} ${after(0)} ${after(-0.12)}`);
  const parked = Object.assign(newDriver(), { slope: Math.atan(0.15) });
  drive(parked, {}, 5);
  assert.ok(Math.abs(parked.x) < 0.01);
});

test("driving: nobody who cannot move is hit, forward or backward", () => {
  for (const [keys, x] of [
    [{ advance: 1 }, 14],
    [{ brake: 1 }, -14],
  ] as const) {
    const car = newDriver();
    let closest = 99;
    for (let t = 0; t < 8; t += 1 / 60) {
      driver(car, { ...IDLE, ...keys }, 1 / 60, LOT, [{ x, z: 0.3 }], CAR);
      closest = Math.min(closest, Math.abs(x - car.x));
    }
    assert.ok(closest > 2.5, `${closest.toFixed(2)} m`);
  }
});

test("driving: damage grows with speed, and a damaged car is slower", () => {
  const wall = (v: number) => {
    const car = Object.assign(newDriver(), { v });
    const terrain = {
      ...LOT,
      walls: { cellar: () => null, isFree: () => true, pushOut: (p: { x: number }) => ({ x: Math.min(0, 5 - p.x), z: 0, hit: p.x > 5 }) },
    };
    for (let t = 0; t < 2; t += 1 / 60) driver(car, IDLE, 1 / 60, terrain as unknown as Terrain, [], CAR);
    return car.damage;
  };
  assert.equal(wall(3), 0);
  assert.ok(wall(8.3) > 0.01 && wall(8.3) < 0.15, `30 km/h: ${wall(8.3)}`);
  assert.ok(wall(27.8) > 0.4, `100 km/h: ${wall(27.8)}`);
  const wreck = Object.assign(newDriver(), { damage: 1 });
  const sound = newDriver();
  drive(wreck, { advance: 1 }, 6);
  drive(sound, { advance: 1 }, 6);
  assert.ok(wreck.v < sound.v * 0.8, `${wreck.v} ${sound.v}`);
});

test("on a wet road the car needs more room to stop, and slides further in a bend", () => {
  const brakes = (rain: number) => {
    const car = Object.assign(newDriver(), { v: 20 });
    let far = 0;
    for (let t = 0; t < 12 && car.v > 0.2; t += 1 / 60) {
      driver(car, { ...IDLE, brake: 1 }, 1 / 60, LOT, [], CAR, rain);
      far = car.x;
    }
    return far;
  };
  assert.ok(brakes(1) > brakes(0) * 1.2, `${brakes(0).toFixed(1)} m dry, ${brakes(1).toFixed(1)} m wet`);
});

test("a flat tire pulls to its side and holds the car back; hard curbs end up bursting it", () => {
  const car = Object.assign(newDriver(), { worn: [FLAT, 0, 0, 0] });
  for (let t = 0; t < 4; t += 1 / 60) driver(car, { ...IDLE, advance: 1 }, 1 / 60, LOT, [], CAR);
  assert.ok(car.v < 27, `${car.v.toFixed(1)} m/s`);
  assert.ok(car.heading < -0.05, "the left tire is flat: it turns to the left");
  const hit = newDriver();
  for (let k = 0; k < 12; k++) bump(Object.assign(hit, { v: 16 }), 0.16, true, 0.1);
  assert.equal(hit.worn[0], FLAT);
  assert.equal(hit.worn[1], 0);
});

test("driving: good brakes stop shorter, a load needs more room, and a wreck pulls to its side", () => {
  const stops = (brakes: number, damage = 0, bent = 0) => {
    const car = Object.assign(newDriver(), { v: 27.8, damage, bent });
    drive(car, { brake: 1 }, 20, (c) => c.v < 0.1, { ...GEARED, brakes });
    return { long: car.x, aside: car.z };
  };
  const [sport, truck, wreck] = [stops(21), stops(7), stops(21, 1, 0.8)];
  assert.ok(sport.long < 25 && sport.long > 17, `${sport.long.toFixed(1)} m`);
  assert.ok(truck.long > sport.long * 1.9, `${truck.long.toFixed(1)} m`);
  assert.ok(wreck.long > sport.long * 1.3, `${wreck.long.toFixed(1)} m`);
  assert.ok(wreck.aside > 0.5 && Math.abs(sport.aside) < 0.1, `${wreck.aside.toFixed(1)} m aside`);
});
