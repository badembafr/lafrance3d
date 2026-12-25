/**
 * Hides the e-mail of contributors in this folder only: history is public and stays forever.
 * An address of GitHub's private kind is kept. Any other one is replaced, for this project, by the private address of the person when the GitHub
 * command line knows it, or by an address that leads nowhere. Plain JavaScript, since nothing is installed yet.
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { pathToFileURL } from "node:url";

const PRIVATE = /@users\.noreply\.github\.com$|@lafrance3d\.invalid$/;
const run = (command, ...args) => (spawnSync(command, args, { encoding: "utf8" }).stdout ?? "").trim();

export function hideEmail() {
  if (!existsSync(".git") || PRIVATE.test(run("git", "config", "user.email"))) return;
  const [id, login] = run("gh", "api", "user", "--jq", '"\\(.id) \\(.login)"').split(" ");
  const known = /^\d+$/.test(id ?? "") && /^[\w-]+$/.test(login ?? "");
  spawnSync("git", ["config", "--local", "user.email", known ? `${id}+${login}@users.noreply.github.com` : "contributor@lafrance3d.invalid"]);
  if (known) spawnSync("git", ["config", "--local", "user.name", login]);
  console.log("Ton e-mail est caché dans ce projet : personne ne le verra dans l'historique.");
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) hideEmail();
