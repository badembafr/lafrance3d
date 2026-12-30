import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { test } from "node:test";

test("the programs of the graphics card are asked for the image of the game, never for the bare screen", () => {
  const asks = globSync("src/**/*.ts").filter((file) => /\.compile(Async)?\(this\.s|renderer\.compile/.test(readFileSync(file, "utf8")));
  assert.deepEqual(asks, ["src/rendering/image-pipeline.ts"]);
  const [, before, after] = readFileSync(asks[0], "utf8").match(/([\s\S]*)renderer\.compileAsync([\s\S]*)/) as RegExpMatchArray;
  assert.match(before.slice(-400), /NoToneMapping;[\s\S]*setRenderTarget\(this\.small\)/);
  assert.match(after.slice(0, 200), /setRenderTarget\(null\)/);
});
