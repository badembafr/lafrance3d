import assert from "node:assert/strict";
import test from "node:test";
import { forget, interrupted, remember } from "../../src/game/bookmark.ts";

const kept = new Map<string, string>();
Object.assign(globalThis, { localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v) } });

test("bookmark: a page closed by the phone goes on from the same place, for ten minutes", () => {
  const place = { mode: "car" as const, x: 12, z: -40, heading: 1.5, bare: false, panel: true };
  remember("a/b/c", place);
  assert.deepEqual(interrupted(), { id: "a/b/c", ...place, panel: false });
  assert.equal(interrupted(Date.now() + 11 * 60_000), null);
  forget();
  assert.equal(interrupted(), null);
});

test("bookmark: what is not a place is ignored", () => {
  for (const text of [
    "",
    "{",
    "null",
    "[]",
    '{"id":"a","at":1,"mode":"flyover"}',
    `{"id":"a","at":${Date.now()},"mode":"car","x":"1","z":2,"heading":0}`,
  ]) {
    kept.set("lafrance3d-place", text);
    assert.equal(interrupted(), null, text);
  }
});
