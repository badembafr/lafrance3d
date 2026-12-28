import assert from "node:assert/strict";
import test from "node:test";
import { type Plane, planeOf, settle, underWheels } from "../../src/game/stance.ts";

const AXLES = { front: 1.4752, rear: -1.302, track: 0.7848 };
const CURB = 0.13;
/** A sidewalk that starts at x = 0. */
const ground = (x: number) => CURB * Math.max(0, Math.min(1, x / 0.06));

/** Drives onto the sidewalk; returns how deep a wheel sinks into it and how high one floats, at worst. */
function climb(degrees: number, kmh: number) {
  const heading = (degrees * Math.PI) / 180;
  const car = { x: -5 * Math.cos(heading), z: -5 * Math.sin(heading), heading };
  const travel = [0, 0, 0, 0];
  const shown: Plane = { y: 0, slope: 0, camber: 0 };
  let [sunk, afloat] = [0, 0];
  const dt = 1 / 60;
  for (let t = 0; t < 4; t += dt) {
    car.x += (Math.cos(heading) * kmh * dt) / 3.6;
    car.z += (Math.sin(heading) * kmh * dt) / 3.6;
    const under = underWheels(ground, car, AXLES);
    const plane = planeOf(under, AXLES);
    shown.y += (plane.y - shown.y) * dt * 14;
    shown.slope += (plane.slope - shown.slope) * dt * 10;
    shown.camber += (plane.camber - shown.camber) * dt * 10;
    settle(travel, under, shown, AXLES, dt);
    [
      [AXLES.front, -AXLES.track],
      [AXLES.front, AXLES.track],
      [AXLES.rear, -AXLES.track],
      [AXLES.rear, AXLES.track],
    ].forEach(([along, side], i) => {
      const bottom = shown.y + Math.tan(shown.slope) * along - Math.tan(shown.camber) * side + travel[i];
      sunk = Math.max(sunk, under[i] - bottom);
      afloat = Math.max(afloat, bottom - under[i]);
    });
  }
  return { sunk, afloat };
}

test("wheels: none sinks into the sidewalk, whatever the angle and the speed", () => {
  for (const degrees of [0, 45, 70, 85])
    for (const kmh of [5, 30, 60]) {
      const { sunk, afloat } = climb(degrees, kmh);
      assert.ok(sunk < 0.005, `${degrees} degrees, ${kmh} km/h: ${(sunk * 100).toFixed(1)} cm deep`);
      assert.ok(afloat < 0.06, `${degrees} degrees, ${kmh} km/h: ${(afloat * 100).toFixed(1)} cm high`);
    }
});

test("wheels: on a slope, the plane follows the ground", () => {
  const hill = (x: number, z: number) => x * 0.1 - z * 0.05;
  const under = underWheels(hill, { x: 3, z: 2, heading: 0 }, AXLES);
  const { y, slope, camber } = planeOf(under, AXLES);
  assert.ok(Math.abs(Math.tan(slope) - 0.1) < 1e-9 && Math.abs(Math.tan(camber) - 0.05) < 1e-9);
  assert.ok(Math.abs(y - hill(3, 2)) < 1e-9);
});
