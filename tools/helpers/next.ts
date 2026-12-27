/**
 * npm run next -- --zone <id> [--many 3]
 * The most useful building to improve now, with everything needed to start: a small model can follow it without reading the project.
 */
import { existsSync } from "node:fs";
import { parseArgs } from "node:util";
import { GOALS, LEVELS } from "../zone/progress.ts";
import { businessesOf, inGame, openDistrict, photoFile, photosOf, streetAt } from "./district.ts";
import { score, why } from "./landmarks.ts";

const { values } = parseArgs({ options: { zone: { type: "string" }, many: { type: "string", default: "1" }, list: { type: "boolean" } } });
const { id, zone, landmarks, levels, folder } = openDistrict(values.zone);
/** The first tenth of a district, forty at most, deserves its real windows; the others keep the goal of their street. */
const main = new Set(landmarks.slice(0, Math.min(40, Math.max(8, Math.round(landmarks.length / 5)))).map((l) => l.id));

const todo = landmarks
  .flatMap((mark, rank) => {
    const level = levels.get(mark.id);
    if (level === undefined) return []; // no wall on a street
    const goal = main.has(mark.id) ? LEVELS.windows : GOALS.street;
    return level >= goal ? [] : [{ mark, rank: rank + 1, level, goal, value: score(mark) * (goal - level) }];
  })
  .sort((a, b) => b.value - a.value);

const finished = [...main].filter((b) => (levels.get(b) ?? 100) >= LEVELS.windows).length;
console.log(`${zone.name}: ${finished} of the ${main.size} buildings people recognize have their real windows.`);
if (values.list)
  for (const { mark, rank, level, goal } of todo.slice(0, main.size))
    console.log(`${String(rank).padStart(3)}  ${mark.id}  ${Math.round(level)}% to ${goal}%  ${streetAt(zone, mark.center)}: ${why(mark)}`);
else
  for (const { mark, rank, level, goal } of todo.slice(0, Number(values.many))) {
    const photos = photosOf(zone, mark.id).slice(0, 6);
    console.log(`
BUILDING  ${mark.id}, number ${rank} of ${landmarks.length} for recognition
WHERE     ${streetAt(zone, mark.center)}. Best seen from ${inGame(zone, mark.from).join(", ")} in the game
WHY       ${why(mark) || "ordinary building, seen often"}
LEVEL     ${Math.round(level)}% now, goal ${goal}%${goal === LEVELS.windows ? ": wall color, material, windows floor by floor, ground floor" : ": wall color and material"}
SHOPS     ${
      businessesOf(zone, mark.id)
        .map((b) => `${b.kind}: ${b.name} (${b.at.join(", ")})`)
        .join("\n          ") || "none on the map: check on a photo"
    }
PHOTOS    ${photos.length ? photos.map((p) => `${photoFile(folder, p)}${existsSync(photoFile(folder, p)) ? "" : " (npm run photos)"}, ${p.licence}`).join("\n          ") : "none faces it: npm run photos, then docs/photos.md"}
GUESS     only what no photo, map or record shows: what is usual for this kind of building, this shop and this street. Write "assumed" in the note
OPEN      ${folder}/facades.json, only the entry of this building and one that is well done
THEN      npm run restyle -- --zone ${id.split("/").at(-1)}, then npm run compare -- --zone ${id.split("/").at(-1)} --building ${mark.id}
DONE      when you, looking at the two pictures, would recognize the building without its name. No number replaces that look.`);
  }
if (!todo.length) console.log("Every building reached its goal: open a new street, npm run district.");
