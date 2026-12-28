import type { Check, Defect } from "./common.ts";

/** See docs/licenses.md. Adding a license here is a decision of the maintainer. */
const ALLOWED = new Set(
  "Own work|CC0 1.0|Public domain|MIT|Apache 2.0|OFL 1.1|CC BY 3.0|CC BY 4.0|CC BY-SA 4.0|Licence Ouverte 2.0|ODbL 1.0".split("|"),
);
/** Car makers: their names and models have no place in the game. */
const BRANDS =
  /(?<![a-z])(tesla|bmw|audi|mercedes|renault|peugeot|citro[eë]n|dacia|toyota|volkswagen|porsche|ferrari|lamborghini|volvo|hyundai|nissan|honda|ford|opel|fiat|lexus|jaguar|maserati|bugatti|alpine)(?![a-z])/i;
const REGISTER = "ASSETS.csv";

const matches = (pattern: string, path: string) =>
  pattern.endsWith("*")
    ? path.startsWith(pattern.slice(0, -1))
    : pattern.includes("*")
      ? new RegExp(`^${pattern.replace(/[.+]/g, "\\$&").replaceAll("*", ".*")}$`).test(path)
      : pattern === path;

/** Every published file has an author and an allowed license; nothing private or branded slips in. */
export const licenses: Check = (files) => {
  const defects: Defect[] = [];
  const register = files.find((f) => f.filePath === REGISTER);
  const rows = (register?.bytes.toString("utf8") ?? "")
    .trim()
    .split("\n")
    .slice(1)
    .map((line) => line.split(","));
  rows.forEach(([path, author, license, source], i) => {
    const line = i + 2;
    if (!author) defects.push({ filePath: REGISTER, line, message: `${path}: author missing` });
    if (!ALLOWED.has(license)) defects.push({ filePath: REGISTER, line, message: `${path}: license "${license}" is not allowed (docs/licenses.md)` });
    if (license !== "Own work" && !/^https:\/\//.test(source ?? ""))
      defects.push({ filePath: REGISTER, line, message: `${path}: link to the source missing` });
  });
  for (const { filePath, bytes } of files) {
    if (/^local\//.test(filePath)) defects.push({ filePath, message: "private file: it must stay on your machine" });
    if (/^public\//.test(filePath) && !/^public\/(zones|surroundings)\/index\.json$/.test(filePath) && !rows.some(([p]) => matches(p, filePath)))
      defects.push({ filePath, message: `not in ${REGISTER}: add its author, license and source` });
    if (BRANDS.test(filePath) || (/^src\/world\/life\/cars\//.test(filePath) && BRANDS.test(bytes.toString("utf8"))))
      defects.push({ filePath, message: "names a car maker: invent it" });
  }
  return defects;
};
