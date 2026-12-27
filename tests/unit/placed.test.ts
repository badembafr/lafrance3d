import assert from "node:assert/strict";
import { test } from "node:test";
import { misplaced } from "../../tools/helpers/placed.ts";

type P = [number, number];
const canal: P[][][] = [
  [
    [
      [0, 0],
      [10, 0],
      [10, 50],
      [0, 50],
    ],
  ],
];
const row = (x: number) => [{ de: [x, 5] as P, a: [x, 15] as P, stride: 2 }];

test("a row of blocks on the quay is fine, the same row over the water is told", () => {
  assert.equal(misplaced({ blocs: row(11) }, canal).length, 0);
  assert.equal(misplaced({ blocs: row(9) }, canal).length, 6);
});

test("whoever sits needs a seat within reach", () => {
  const people = [{ x: 11.2, z: 9, a: "seated", seat: 0.32 }];
  assert.equal(misplaced({ blocs: row(11), people }, canal).length, 0);
  assert.deepEqual(misplaced({ blocs: row(14), people }, canal), [{ what: "sitting on nothing", x: 11.2, z: 9 }]);
});
