/** One command for everyone, players and developers: installs what is missing, then opens the game. Plain JavaScript, since nothing is installed yet. */
import { spawnSync } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { hideEmail } from "./identity.mjs";

const NODE = 22;
const INSTALLED = "node_modules/.package-lock.json";

const run = (command, args, options = {}) => spawnSync(command, args, { stdio: "inherit", ...options }).status ?? 1;

if (Number(process.versions.node.split(".")[0]) < NODE) {
  console.error(`La France 3D a besoin de Node.js ${NODE} ou plus. Installe-le depuis https://nodejs.org, puis relance la commande.`);
  process.exit(1);
}

const changedAt = (file) => (existsSync(file) ? statSync(file).mtimeMs : 0);
if (changedAt(INSTALLED) < changedAt("package-lock.json")) {
  console.log("Installation, une seule fois (environ une minute)...");
  const npm = process.env.npm_execpath;
  const status = npm ? run(process.execPath, [npm, "ci"]) : run("npm", ["ci"], { shell: process.platform === "win32" });
  if (status !== 0) {
    console.error("L'installation a échoué. Vérifie ta connexion, puis relance la commande.");
    process.exit(status);
  }
}

// For those who contribute: a guard before each push, and an e-mail that stays private.
if (existsSync(".git")) spawnSync("git", ["config", "core.hooksPath", ".githooks"]);
hideEmail();

console.log("Le jeu s'ouvre dans ton navigateur. Pour l'arrêter : Ctrl + C.");
process.exit(run(process.execPath, ["node_modules/vite/bin/vite.js", "--open", ...(process.argv.includes("--phone") ? ["--host"] : [])]));
