import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { RepoFile } from "../../tools/checks/common.ts";
import { security } from "../../tools/checks/security.ts";

const real = readFileSync("public/materials/hedges-color.ktx2");
const judge = (bytes: Buffer, filePath = "public/materials/hedges-color.ktx2") => security([{ filePath, bytes } as RepoFile]).map((d) => d.message);

test("a compressed texture passes, and nothing can be hidden in one", () => {
  assert.deepEqual(judge(real), []);
  assert.equal(judge(Buffer.concat([real, Buffer.from("alert(1)")])).length, 1, "something behind it");
  assert.equal(judge(real.subarray(0, real.length - 40)).length, 1, "cut short");
  assert.equal(
    judge(Buffer.from("MZ not a picture at all, but long enough to hold a header of the right size".repeat(3))).length,
    1,
    "another kind of file",
  );
});
test("a compressed texture has one place only", () => {
  assert.equal(judge(real, "public/models/hedges-color.ktx2").length, 1);
  assert.equal(judge(real, "src/world/hedges-color.ktx2").length, 1);
});
