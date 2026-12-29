import assert from "node:assert/strict";
import test from "node:test";
import { type Bumper, type Floor, JOINTS, Ragdoll } from "../../src/world/life/ragdoll.ts";

/** Somebody of average size, standing, who looks toward +x. */
const BODY = [
  [0, 0.95, 0],
  [0.02, 1.25, 0],
  [0.03, 1.68, 0],
  [0, 1.42, -0.18],
  [0, 1.14, -0.24],
  [0.05, 0.88, -0.26],
  [0, 1.42, 0.18],
  [0, 1.14, 0.24],
  [0.05, 0.88, 0.26],
  [0, 0.9, -0.1],
  [0.03, 0.5, -0.1],
  [-0.02, 0.09, -0.1],
  [0, 0.9, 0.1],
  [0.03, 0.5, 0.1],
  [-0.02, 0.09, 0.1],
].flat();
const street: Floor = { ground: () => 0, push: () => ({ x: 0, z: 0 }) };
const car = (v: number): Bumper => ({
  x: -2.45,
  y: 0,
  z: 0.2,
  heading: 0,
  half: 2.2,
  wide: 0.9,
  v,
  top: (a) => (a > 0.42 ? 0.9 : a > -0.6 ? 1.42 : 1),
});

/** Lets a car hit somebody, then brake. */
function hit(v: number, floor = street) {
  const bumper = car(v);
  const doll = new Ragdoll(BODY, () => [0, 0, 0]);
  let [time, highest] = [0, 0];
  for (; time < 9 && !doll.still; time += 1 / 60) {
    doll.step(1 / 60, floor, [bumper]);
    bumper.x += bumper.v / 60;
    if (time > 0.2) bumper.v *= 0.94;
    highest = Math.max(highest, doll.at[JOINTS.pelvis * 3 + 1]);
  }
  return { doll, time, highest, far: doll.at[0] };
}
const apart = (doll: Ragdoll, a: number, b: number) => Math.hypot(...[0, 1, 2].map((c) => doll.at[a * 3 + c] - doll.at[b * 3 + c]));

test("the faster the car, the farther the body flies, and it always comes to rest", () => {
  const [slow, usual, fast] = [4, 10, 18].map((v) => hit(v));
  assert.ok(slow.far < usual.far && usual.far < fast.far, `${slow.far} ${usual.far} ${fast.far}`);
  assert.ok(fast.highest > 1.2 && fast.highest < 5, `${fast.highest}`);
  for (const { doll, time } of [slow, usual, fast]) {
    assert.ok(doll.still && time < 7);
    assert.ok(doll.at.every(Number.isFinite));
  }
});

test("bones keep their length, and nothing sinks into the ground", () => {
  const { doll } = hit(14);
  assert.ok(Math.abs(apart(doll, JOINTS.leftHip, JOINTS.leftKnee) - 0.401) < 0.03);
  assert.ok(Math.abs(apart(doll, JOINTS.rightShoulder, JOINTS.rightElbow) - 0.286) < 0.03);
  for (let i = 1; i < doll.at.length; i += 3) assert.ok(doll.at[i] > 0.02);
});

test("a wall stops the body", () => {
  const wall = { ground: () => 0, push: ({ x }: { x: number }, r: number) => ({ x: Math.min(0, 4 - r - x), z: 0 }) };
  assert.ok(hit(14, wall).far < 4.1);
});

test("a car passes over whoever lies on the ground", () => {
  const { doll } = hit(8);
  const before = [...doll.at];
  const bumper = { ...car(6), x: doll.at[0] - 4, z: doll.at[2] };
  for (let i = 0; i < 90; i++) {
    doll.step(1 / 60, street, [bumper]);
    bumper.x += bumper.v / 60;
  }
  assert.ok(Math.hypot(doll.at[0] - before[0], doll.at[2] - before[2]) < 0.6);
});
