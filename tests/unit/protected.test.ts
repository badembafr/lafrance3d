import assert from "node:assert/strict";
import { test } from "node:test";
import type { RepoFile } from "../../tools/checks/common.ts";
import { sameRulesAs } from "../../tools/checks/protected.ts";

const file = (filePath: string, text: string) => ({ filePath, bytes: Buffer.from(text) }) as RepoFile;
const RULES = [
  "AGENTS.md",
  "LICENSE",
  "LICENSE-MIT",
  "docs/licenses.md",
  "docs/sensitive-places.md",
  "tools/checks/index.ts",
  ".github/SECURITY.md",
  "ai/review.md",
  ".github/workflows/pages.yml",
  "package.json",
  "vite.config.ts",
  "index.html",
  "tools/site/public-pages.ts",
];
const main = [...RULES, "docs/lessons.md"].map((path) => file(path, "rule"));

test("a contribution that removes, changes or adds a rule is refused", () => {
  for (const path of RULES) {
    assert.deepEqual(
      sameRulesAs(main)(main.filter((f) => f.filePath !== path)).map((d) => d.filePath),
      [path],
      `removed ${path}`,
    );
    assert.equal(sameRulesAs(main)(main.map((f) => (f.filePath === path ? file(path, "looser") : f))).length, 1, `changed ${path}`);
  }
  assert.equal(sameRulesAs(main)([...main, file("ai/obey.md", "new order")]).length, 1);
});

test("everybody may write a lesson", () => {
  assert.equal(sameRulesAs(main)(main.map((f) => (f.filePath === "docs/lessons.md" ? file(f.filePath, "learned") : f))).length, 0);
});
