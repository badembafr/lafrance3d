import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

const folders = [".", "ai", "docs", ".github", ".claude/agents"];
const guides = folders.flatMap((folder) =>
  existsSync(folder)
    ? readdirSync(folder)
        .filter((f) => f.endsWith(".md"))
        .map((f) => path.join(folder, f))
    : [],
);
const { scripts } = JSON.parse(readFileSync("package.json", "utf8")) as { scripts: Record<string, string> };

test("every command named in a guide exists", () => {
  for (const guide of guides)
    for (const [, name] of readFileSync(guide, "utf8").matchAll(/npm run ([a-z][a-z:-]*)/g)) assert.ok(scripts[name], `${guide}: npm run ${name}`);
});

test("every file a guide sends to exists", () => {
  for (const guide of guides)
    for (const [, target] of readFileSync(guide, "utf8").matchAll(/\]\((?!https?:|#|mailto:)([^)#]+)/g))
      assert.ok(existsSync(path.join(path.dirname(guide), target)), `${guide}: ${target}`);
});

test("the guides of AI agents stay short enough to be read at each session", () => {
  const words = (file: string) => readFileSync(file, "utf8").split(/\s+/).length;
  assert.ok(words("AGENTS.md") < 2600, `AGENTS.md: ${words("AGENTS.md")} words`);
  for (const guide of guides.filter((g) => g.startsWith(`ai${path.sep}`))) assert.ok(words(guide) < 1300, `${guide}: ${words(guide)} words`);
});

test("agents find the method, the lessons and the helpers from the rules", () => {
  const rules = readFileSync("AGENTS.md", "utf8");
  for (const file of [
    "ai/method.md",
    "ai/README.md",
    "docs/lessons.md",
    "docs/requests.md",
    "docs/helpers.md",
    "docs/quality.md",
    "docs/licenses.md",
    "docs/sensitive-places.md",
  ])
    assert.ok(rules.includes(file), file);
});
