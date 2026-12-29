import assert from "node:assert/strict";
import { test } from "node:test";
import { readBands } from "../../tools/zone/crossings.ts";

/** A gray street that runs along x, with seven white bands across it, each one 0.3 m further than the last: an oblique crossing. A noise that never changes. */
const noise = (x: number, z: number) => (((Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1) + 1) % 1;
const zebra = (x: number, z: number) => {
  const k = Math.round(z / 1.1);
  const band = Math.abs(k) <= 3 && Math.abs(z - k * 1.1) < 0.25 && Math.abs(x - 0.6 - k * 0.3) < 1.5;
  return (band ? 190 : 90) + 20 * noise(Math.round(x * 10), Math.round(z * 10));
};

test("an oblique crossing is read band by band, even half in the shade", () => {
  for (const light of [zebra, (x: number, z: number) => zebra(x, z) * (z > 0.4 ? 0.35 : 1)]) {
    const bands = readBands(light, [0, 0], 0, 3.8);
    assert.ok(bands && bands.length >= 6 && bands.length <= 8, `${bands?.length} bands`);
    for (const [ax, az, bx, bz] of bands) {
      const [x, z] = [(ax + bx) / 2, (az + bz) / 2];
      const k = Math.round(z / 1.1);
      assert.ok(Math.abs(z - k * 1.1) < 0.12, `a band at z = ${z}`);
      assert.ok(Math.abs(x - 0.6 - k * 0.3) < 0.3, `it is ${x - 0.6 - k * 0.3} m off`);
      assert.ok(Math.abs(Math.hypot(bx - ax, bz - az) - 3) < 0.5, "three meters long");
    }
  }
});
test("nothing is imagined on bare ground, nor under a tree", () => {
  const ground = (x: number, z: number) => 90 + 25 * noise(Math.round(x * 10), Math.round(z * 10));
  const leaves = (x: number, z: number) => 50 + 40 * noise(Math.round(x * 5), Math.round(z * 5));
  for (const light of [ground, leaves]) assert.equal(readBands(light, [0, 0], 0, 3.8), null);
});
