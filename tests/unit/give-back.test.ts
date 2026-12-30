import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import * as THREE from "three";
import { Obstacles } from "../../src/game/obstacles.ts";
import { giveBack } from "../../src/rendering/give-back.ts";
import { atOnce } from "../../src/shared/pacing.ts";
import type { DistantLight } from "../../src/world/surroundings/materials.ts";
import type { Shapes } from "../../src/world/surroundings/square.ts";
import { Volumes } from "../../src/world/surroundings/volumes.ts";

test("surroundings: buildings leave and come back with a district, even after the page has given its copy back", () => {
  const folder = "public/surroundings/0651-6871/";
  const file = readdirSync(folder).find((name) => name.endsWith(".json"))!;
  const shapes = JSON.parse(readFileSync(folder + file, "utf8")) as Shapes;
  const volumes = atOnce(Volumes.raise(shapes, [0, 0], () => 0, new Obstacles([], { water: [] }), {} as DistantLight));
  const root = new THREE.Group().add(...volumes.meshes);
  const drawn = () => volumes.meshes.reduce((n, m) => n + Math.min(m.geometry.drawRange.count, m.geometry.index!.count), 0);
  const all = drawn();
  giveBack(root);
  // What the graphics card does once it has its copy.
  const upload = () => {
    for (const { geometry } of volumes.meshes) {
      assert.equal(geometry.index!.array.length || geometry.index!.count, geometry.index!.count);
      for (const a of [geometry.index!, ...Object.values(geometry.attributes)]) (a as THREE.BufferAttribute).onUploadCallback();
    }
  };
  upload();
  volumes.clear(([x]) => x < 500);
  assert.ok(drawn() < all && drawn() > 0);
  upload();
  volumes.clear(() => false);
  assert.equal(drawn(), all);
});
