import assert from "node:assert/strict";
import { test } from "node:test";
import { readOwnModel, trianglesIn, UnreadableModel } from "../../src/data/own-model.ts";
import { fitCar } from "../../src/world/life/cars/own-car.ts";

type Box = { name: string; at: [number, number, number]; size: [number, number, number] };
/** A .glb made of boxes, as a drawing program would write it. */
function glb(boxes: Box[], more: object = {}) {
  const corners = [0, 1, 2, 3, 4, 5, 6, 7].flatMap((i) => [i & 1 ? 0.5 : -0.5, i & 2 ? 0.5 : -0.5, i & 4 ? 0.5 : -0.5]);
  const faces = [0, 2, 1, 1, 2, 3, 4, 5, 6, 5, 7, 6, 0, 1, 4, 1, 5, 4, 2, 6, 3, 3, 6, 7, 0, 4, 2, 2, 4, 6, 1, 3, 5, 3, 7, 5];
  const numbers = new Uint8Array(96 + 72);
  numbers.set(new Uint8Array(Float32Array.from(corners).buffer), 0);
  numbers.set(new Uint8Array(Uint16Array.from(faces).buffer), 96);
  const text = JSON.stringify({
    asset: { version: "2.0" },
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: 96 },
      { buffer: 0, byteOffset: 96, byteLength: 72 },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 8, type: "VEC3" },
      { bufferView: 1, componentType: 5123, count: 36, type: "SCALAR" },
    ],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    nodes: boxes.map(({ name, at, size }) => ({ name, mesh: 0, translation: at, scale: size })),
    ...more,
  });
  const json = new TextEncoder().encode(text.padEnd(Math.ceil(text.length / 4) * 4));
  const file = new ArrayBuffer(12 + 8 + json.length + 8 + numbers.length);
  const view = new DataView(file);
  for (const [i, v] of [0x46546c67, 2, file.byteLength, json.length, 0x4e4f534a].entries()) view.setUint32(i * 4, v, true);
  new Uint8Array(file).set(json, 20);
  view.setUint32(20 + json.length, numbers.length, true);
  view.setUint32(24 + json.length, 0x004e4942, true);
  new Uint8Array(file).set(numbers, 28 + json.length);
  return file;
}
/** In centimeters, nose toward -x, floating above the origin: what one really finds. */
const CAR: Box[] = [
  { name: "body", at: [0, 170, 0], size: [500, 110, 195] },
  { name: "Headlight_L", at: [-240, 170, -70], size: [10, 20, 30] },
  { name: "taillight", at: [240, 170, 0], size: [10, 20, 150] },
  ...[-145, 150].flatMap((x) => [-82, 82].map((z): Box => ({ name: "wheel", at: [x, 135, z], size: [70, 70, 28] }))),
];

test("any car is put on the ground, at its size, nose ahead, and its four wheels turn on their own", () => {
  const car = fitCar(readOwnModel(glb(CAR), 1e5), { length: null, turned: false });
  assert.equal(car.length, 4.8);
  assert.ok(Math.abs(car.width - 1.87) < 0.03);
  assert.equal(car.wheels.length, 4);
  assert.ok(car.front > 1.2 && car.rear < -1.2 && Math.abs(car.radius - 0.336) < 0.01, `${car.front} ${car.rear} ${car.radius}`);
  // The wheel at -145 was in front: 1.39 m ahead once turned around.
  assert.ok(Math.abs(car.front - 1.39) < 0.02);
  const turned = fitCar(readOwnModel(glb(CAR), 1e5), { length: 5, turned: true });
  assert.ok(Math.abs(turned.front - 1.5) < 0.02 && turned.length === 5);
});

test("a model in one piece still drives, with wheels that do not turn", () => {
  const car = fitCar(readOwnModel(glb([CAR[0]]), 1e5), { length: null, turned: false });
  assert.deepEqual(car.wheels, []);
  assert.ok(car.radius > 0.2 && car.front > 1);
});

test("a file that is not a plain model is refused, with a reason", () => {
  const refused = (file: ArrayBuffer, why: RegExp, most = 1e5) =>
    assert.throws(
      () => readOwnModel(file, most),
      (e) => e instanceof UnreadableModel && why.test(e.message),
    );
  refused(new ArrayBuffer(64), /pas un .glb/);
  refused(glb(CAR).slice(0, 700), /abîmé/);
  refused(glb(CAR, { images: [{ uri: "https://example.org/spy.png" }] }), /ailleurs/);
  refused(glb(CAR, { extensionsRequired: ["KHR_draco_mesh_compression"] }), /Draco/);
  refused(glb(CAR), /trop détaillé/, 20);
});

test("its own lamps and steering wheel are found, and the driver sits at ease behind it", () => {
  // The nose is toward -x in the file: the wheel of a left-hand drive is then at +z.
  const rim: Box = { name: "Steering_Wheel", at: [-50, 200, 40], size: [6, 36, 36] };
  const car = fitCar(readOwnModel(glb([...CAR, rim]), 1e5), { length: 5, turned: false });
  assert.ok(car.steering && car.furnished);
  assert.ok(car.steering.at[2] < -0.3, "on the left");
  const [x, y, left] = car.eye;
  assert.ok(car.steering.at[0] - x > 0.6 && y > car.steering.at[1] - 0.05 && y < car.height && Math.abs(left - 0.4) < 0.02, `${car.eye}`);
  assert.ok(car.lamps.front && car.lamps.front[0] > 2.2, `${car.lamps.front}`);
  assert.ok(car.lamps.rear && car.lamps.rear[0] < -2.2, `${car.lamps.rear}`);
});

test("the triangles of a heavy file are known before it is read", () => {
  assert.equal(trianglesIn(glb(CAR)), CAR.length * 12);
});
