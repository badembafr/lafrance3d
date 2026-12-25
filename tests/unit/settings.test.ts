import assert from "node:assert/strict";
import test from "node:test";
import { recommended } from "../../src/game/device.ts";
import { defaultSettings, preset, presetOf, withQuality } from "../../src/game/settings.ts";
import { frameOf, inFrame, toMap, toScene } from "../../src/shared/coordinates.ts";

test("coordinates: scene and map convert without loss, north is toward negative z", () => {
  const origin = { x: 700000, y: 6600000 };
  assert.deepEqual(toScene(origin, [700100, 6600050]), [100, -50]);
  assert.deepEqual(toMap(origin, toScene(origin, [700100, 6600050])), [700100, 6600050]);
  const frame = frameOf(origin, { xmin: 700000, ymin: 6600000, xmax: 700250, ymax: 6600250 });
  assert.ok(inFrame([125, -125], frame));
  assert.ok(!inFrame([125, 10], frame));
});

test("settings: the recommended preset goes back exactly to the starting settings", () => {
  for (const mobile of [false, true]) {
    const initial = defaultSettings(mobile);
    assert.equal(presetOf(initial), recommended(mobile));
    const pushed = { ...initial, ...preset("ultra") };
    assert.equal(presetOf(pushed), "ultra");
    assert.deepEqual({ ...pushed, ...preset(recommended(mobile)) }, initial);
  }
});

test("settings: changing the quality keeps the sound and the look speed", () => {
  const custom = { ...defaultSettings(false), volume: 0.2, look: 2 };
  const low = withQuality(custom, "low");
  assert.deepEqual([low.volume, low.look, low.reflections], [0.2, 2, false]);
});

test("settings: the device decides the image, smooth first", () => {
  assert.equal(recommended(false, "ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)"), "high");
  assert.equal(recommended(false, "ANGLE (NVIDIA, NVIDIA GeForce RTX 4060 Direct3D11)"), "high");
  assert.equal(recommended(false, "ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11)"), "low");
  assert.equal(recommended(false, "Apple GPU"), "medium");
  assert.equal(recommended(true, "Adreno (TM) 740"), "medium");
  assert.equal(recommended(true, "Adreno (TM) 610"), "low");
  assert.equal(recommended(true, "Apple GPU"), "low");
});
