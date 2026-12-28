import type { Check, RepoFile } from "./common.ts";

/** The rules of the game, and what builds and publishes the site: a contribution cannot loosen the checks that judge it, nor run its own code where the site is made. */
const PROTECTED =
  /^(\.github\/(.*\.(ya?ml|json)|copilot-instructions\.md)|\.(claude|cursor|gemini)\/.*|ai\/.*|CLAUDE\.md|\.githooks\/.*|tools\/checks\/.*|\.github\/[^/]*\.md|docs\/(licenses|quality|sensitive-places|architects)\.md|AGENTS\.md|LICENSE(-MIT)?|\.npmrc|\.nvmrc|package(-lock)?\.json|vite\.config\.ts|index\.html|tools\/site\/.*|tools\/(start|identity|install|sync)\.mjs)$/;

const contents = (files: RepoFile[]) => new Map(files.filter((f) => PROTECTED.test(f.filePath)).map((f) => [f.filePath, f.bytes.toString("base64")]));

/** Compares the protected files of a contribution with those of `main`. */
export function sameRulesAs(main: RepoFile[]): Check {
  const expected = contents(main);
  return (files) => {
    const proposed = contents(files);
    return [...new Set([...expected.keys(), ...proposed.keys()])]
      .filter((path) => expected.get(path) !== proposed.get(path))
      .map((filePath) => ({ filePath, message: "only the maintainer changes this file (if you did not touch it, update your branch)" }));
  };
}
