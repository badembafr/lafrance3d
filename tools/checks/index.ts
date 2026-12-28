/**
 * Automatic checks for every contribution, run by `npm run checks`.
 * `--essential`: only what protects people, before a push. `--folder <path>`: judges another copy of the project with the rules of this one.
 */
import { parseArgs } from "node:util";
import { type Check, files } from "./common.ts";
import { learned } from "./learned.ts";
import { licenses } from "./licenses.ts";
import { privacy } from "./privacy.ts";
import { sameRulesAs } from "./protected.ts";
import { security } from "./security.ts";
import { zones } from "./zones.ts";

const { values: options } = parseArgs({ options: { essential: { type: "boolean" }, folder: { type: "string" } } });

const checks: [string, Check][] = [
  ["Security", security],
  ["Privacy", privacy],
  ["Licenses", licenses],
  ["What agents learn", learned],
];
if (!options.essential) checks.push(["Districts", zones]);
if (options.folder) {
  checks.push(["Protected files", sameRulesAs(files())]);
  process.chdir(options.folder);
}

const all = files();
let num = 0;
for (const [name, check] of checks) {
  const defects = check(all);
  num += defects.length;
  console.log(`${name}: ${defects.length ? `${defects.length} to fix` : "nothing to report"}`);
  for (const { filePath: path, line, message } of defects.slice(0, 40)) console.log(`  ${path}${line ? `:${line}` : ""}  ${message}`);
}
console.log(`${all.length} files read.`);
process.exitCode = num ? 1 : 0;
