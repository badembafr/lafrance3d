/** One command for everyone, players and developers: installs what is missing, then opens the game. Plain JavaScript, since nothing is installed yet. */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { hideEmail } from "./identity.mjs";
import { install } from "./install.mjs";

const NODE = 22;
if (Number(process.versions.node.split(".")[0]) < NODE) {
  console.error(`La France 3D a besoin de Node.js ${NODE} ou plus. Installe-le depuis https://nodejs.org, puis relance la commande.`);
  process.exit(1);
}
install();

// For those who contribute: a guard before each push, and an e-mail that stays private.
if (existsSync(".git")) spawnSync("git", ["config", "core.hooksPath", ".githooks"]);
hideEmail();

console.log("Le jeu s'ouvre dans ton navigateur. Pour l'arrêter : Ctrl + C.");
const game = ["node_modules/vite/bin/vite.js", "--open", ...(process.argv.includes("--phone") ? ["--host"] : [])];
process.exit(spawnSync(process.execPath, game, { stdio: "inherit" }).status ?? 1);
