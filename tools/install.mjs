/** Installs the packages of the project, only when they have changed. Plain JavaScript, since nothing is installed yet. */
import { spawnSync } from "node:child_process";
import { existsSync, statSync } from "node:fs";

const INSTALLED = "node_modules/.package-lock.json";
const changedAt = (file) => (existsSync(file) ? statSync(file).mtimeMs : 0);

/** Any npm command, on every system: 0 when it went well. */
export function npm(...args) {
  const script = process.env.npm_execpath;
  const [command, first] = script ? [process.execPath, [script]] : ["npm", []];
  return spawnSync(command, [...first, ...args], { stdio: "inherit", shell: !script && process.platform === "win32" }).status ?? 1;
}
export function install() {
  if (changedAt(INSTALLED) >= changedAt("package-lock.json")) return;
  console.log("Installation, une seule fois (environ une minute)...");
  const status = npm("ci");
  if (status === 0) return;
  console.error("L'installation a échoué. Vérifie ta connexion, puis relance la commande.");
  process.exit(status);
}
