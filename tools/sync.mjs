/**
 * npm run sync
 * The latest version of the project, its packages, and the lists that every new district changes.
 * Somebody's own copy on GitHub (a fork) does not follow the project by itself: the project is found through it, and named `upstream` in git.
 * Nothing that was already sent is rewritten. Plain JavaScript, since the packages are replaced on the way.
 */
import { spawnSync } from "node:child_process";
import { install, npm } from "./install.mjs";

/** Made by the tools from the folders: two districts sent the same day both change them, and nobody has to choose between the two. */
const WRITTEN = /^(public\/zones\/index\.json|public\/surroundings\/.+|zones\/README\.md)$/;

const run = (command, ...args) => (spawnSync(command, args, { encoding: "utf8" }).stdout ?? "").trim();
const git = (...args) => spawnSync("git", args, { stdio: "inherit" }).status === 0;

function original() {
  if (run("git", "remote").split("\n").includes("upstream")) return "upstream";
  const mine = /(?:github\.com[/:]|\/git\/)([\w.-]+\/[\w.-]+?)(?:\.git)?$/.exec(run("git", "remote", "get-url", "origin"))?.[1];
  if (!mine) return "origin";
  try {
    // curl rather than fetch: it goes through the network settings of the machine, and every system has it.
    const project = JSON.parse(run("curl", "-s", "-m", "15", `https://api.github.com/repos/${mine}`)).source?.clone_url;
    if (project && git("remote", "add", "upstream", project)) return "upstream";
  } catch {
    console.log("GitHub ne répond pas : si c'est ta propre copie, appuie sur « Sync fork » sur sa page GitHub, puis relance.");
  }
  return "origin";
}

git("pull", "--no-rebase", "--no-edit", "--autostash", original(), "main");
const conflicts = run("git", "diff", "--name-only", "--diff-filter=U").split("\n").filter(Boolean);
const byHand = conflicts.filter((file) => !WRITTEN.test(file));
if (byHand.length) {
  console.error(`Deux personnes ont changé les mêmes lignes. Garde les deux idées dans :\n${byHand.map((f) => `  ${f}`).join("\n")}`);
  console.error("Puis : git add -A && git commit --no-edit && npm run sync");
  process.exit(1);
}
if (conflicts.length) git("checkout", "--theirs", "--", ...conflicts);
install();
npm("run", "-s", "lists");
if (conflicts.length && git("add", "--", ...conflicts)) git("commit", "-q", "--no-edit");
