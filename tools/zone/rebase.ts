/**
 * npm run district:rebase -- --zone <id> --to <id>
 * Gives a district the origin and the chain of another one, so that districts built from both ends can meet. Its hand surveys move with it.
 * Then: npm run district:build, npm run restyle.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { FOLDERS } from "./config.ts";
import { findZone, writeIndex } from "./zone-index.ts";

const { values } = parseArgs({ options: { zone: { type: "string" }, to: { type: "string" } } });
const [id, to] = [values.zone, values.to].map((asked) => findZone(FOLDERS.output, asked));
const file = `${FOLDERS.output}/${id}/zone.json`;
const zone = JSON.parse(readFileSync(file, "utf8"));
const goal = JSON.parse(readFileSync(`${FOLDERS.output}/${to}/zone.json`, "utf8"));
const [dx, dz] = [zone.origin.x - goal.origin.x, goal.origin.y - zone.origin.y];
const cents = (v: number) => Math.round(v * 100) / 100;

/** Every point of a survey is written [x, z, ...] under one of these names. */
const POINTS = /^(poly|pts|p|de|a|from|to)$/;
/** Lists of bare numbers that also start with a position: nobody has needed to move them yet. */
const BARE = ["bins", "open", "notWalls", "cars", "slopes", "moorings", "people", "joints"];
const isPoint = (v: unknown): v is number[] => Array.isArray(v) && v.length >= 2 && v.every((n) => typeof n === "number");
const moved = (v: unknown): unknown => (isPoint(v) ? [cents(v[0] + dx), cents(v[1] + dz), ...v.slice(2)] : Array.isArray(v) ? v.map(moved) : v);
const walk = (v: unknown): unknown =>
  Array.isArray(v)
    ? v.map(walk)
    : v && typeof v === "object"
      ? Object.fromEntries(Object.entries(v).map(([key, e]) => [key, POINTS.test(key) ? moved(e) : walk(e)]))
      : v;

if (dx || dz)
  // Facades are described along their own walls: nothing to move there.
  for (const name of ["structures", "surroundings", "enclosures"]) {
    const survey = `${FOLDERS.surveys}/${id}/${name}.json`;
    if (!existsSync(survey)) continue;
    const text = JSON.parse(readFileSync(survey, "utf8"));
    const bare = BARE.filter((key) => Array.isArray(text[key]) && text[key].some(isPoint));
    if (bare.length) throw new Error(`${survey}: ${bare.join(", ")} start with a position that this tool does not move yet`);
    writeFileSync(survey, `${JSON.stringify(walk(text), null, 1)}\n`);
  }
writeFileSync(file, JSON.stringify({ ...zone, origin: goal.origin, chain: goal.chain ?? goal.id }));
await writeIndex(FOLDERS.output);
console.log(`${id}: moved by ${dx}, ${dz}. Next: npm run district:build -- --zone ${id}, then npm run restyle -- --zone ${id}`);
