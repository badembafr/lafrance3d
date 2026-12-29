import assert from "node:assert/strict";
import test from "node:test";
import { joined } from "../../tools/helpers/arguments.ts";

test("commands accept coordinates that start with a minus", () => {
  assert.deepEqual(joined(["--zone", "canal", "--at", "-826,280", "--side", "30"]), ["--zone", "canal", "--at=-826,280", "--side", "30"]);
  assert.deepEqual(joined(["-640,512,-636,520"]), ["-640,512,-636,520"]);
});
