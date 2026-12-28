import { type Detailed, GOALS, LANDMARK_MINIMUM, LEVELS, progressOf, type Surveys } from "./progress.ts";

const bar = (v: number) => `${"█".repeat(Math.round(v / 10))}${"░".repeat(10 - Math.round(v / 10))}`;
const TO_DO: Record<number, string> = {
  [LEVELS.colors]: "true wall color (`wall`, `accent`)",
  [LEVELS.windows]: "true color, windows and balconies (`wall`, `compositions`)",
  [LEVELS.photo]: "very detailed: true shape, stone, doors and windows, from a straightened free photo (`photos`)",
};
/** Longer lists are never read: the next ones show up once the first are done. */
const SHOWN = 12;

/** zones/<id>/PROGRESS.md: what is true in this district, and what to improve first. */
export function progressPage(zone: Detailed & { id: string; name: string }, surveys: Surveys) {
  const { lines, tasks, done, toGoal } = progressOf(zone, surveys);
  const row = (...cells: (string | number)[]) => `| ${cells.join(" | ")} |`;
  return `# Progress: ${zone.name}

**${done}% detailed, and ${toGoal}% of what is worth doing.**

Computed wall by wall from the files of the district, by \`npm run report -- --zone ${zone.id}\`. Nobody types these numbers: the checks compute them again and refuse a page that is out of date.

## What to improve, in this order

${
  tasks.length
    ? `| | Where | Building | What to do | Free photo | Gain | Name in \`facades.json\` |
|---|---|---|---|---|---|---|
${tasks
  .slice(0, SHOWN)
  .map((t, i) =>
    row(
      i + 1,
      t.where,
      `${t.height ? `${Math.round(t.height)} m high, ` : ""}${Math.round(t.meters)} m of walls`,
      TO_DO[t.to],
      t.photo ? "yes" : "to take from the street",
      `+${t.gain.toFixed(1)}%`,
      `\`${t.building}\``,
    ),
  )
  .join("\n")}
${tasks.length > SHOWN ? `\n${tasks.length - SHOWN} smaller ones will follow once these are done.\n` : ""}
Open the game at \`#${zone.id}-plan\` and click on a building: its photos, its name, and where to stand for a new photo. Write what you see in \`facades.json\`, then \`npm run district:build -- --zone ${zone.id}\`, \`npm run look\` and \`npm run report\`.`
    : "Everything worth doing is done. Open a new district."
}

## Street by street

| Place | Walls | Detailed | Worth it | State |
|---|---|---|---|---|
${lines
  .map((l) =>
    row(
      l.place,
      `${Math.round(l.meters)} m`,
      `${bar(l.done)} ${Math.round(l.done)}%`,
      `${l.goal}%`,
      l.done >= l.goal ? "enough" : l.goal === GOALS.landmark ? "**first**" : "to improve",
    ),
  )
  .join("\n")}

## What the numbers mean

- ${LEVELS.volume}%: true outline, height from the national map.
- ${LEVELS.roof}%: true volume and roof, measured by laser. Color and windows are those usual for the period.
- ${LEVELS.colors}%: true colors, seen on a photo.
- ${LEVELS.windows}%: true windows, doors and balconies on this very side. A side copied from another one does not count.
- ${LEVELS.photo}%: straightened free photo, with its relief.

Ground, trees, lawns and parked cars are measured by laser everywhere.

Worth it: ${GOALS.landmark}% for a monument, never published under ${LANDMARK_MINIMUM}%; ${GOALS.public}% for a school or a station, ${GOALS.shops}% for a shopping street, ${GOALS.street}% elsewhere. Beyond that, nobody sees the difference. What a street must look like: \`docs/quality.md\`.
`;
}

/** zones/README.md: every district, and what each file is for. */
export function districtList(districts: { id: string; name: string; place: string; zone: Detailed; surveys: Surveys }[]) {
  const towns = [...new Set(districts.map((z) => z.id.split("/").slice(0, 2).join("/")))].sort();
  return `# Districts

Written by \`npm run report\`: do not edit it. Two versions in conflict? \`npm run lists\` writes it again.

A folder is always \`department/town/district\`. \`npm run district\` chooses it by itself from the official address database, and gives the district the name of its monument, its station, its square or its longest street. Nobody types a folder name.

${towns
  .map((town) => {
    const here = districts.filter((z) => z.id.startsWith(`${town}/`));
    return `## ${here[0].place}

| District | Detailed | Of what is worth doing | First thing to improve |
|---|---|---|---|
${here
  .map((z) => {
    const { done, toGoal, tasks } = progressOf(z.zone, z.surveys);
    return `| [${z.name}](${z.id}/PROGRESS.md) | ${done}% | ${toGoal}% | ${tasks[0]?.where ?? "nothing"} |`;
  })
  .join("\n")}`;
  })
  .join("\n\n")}

## Inside a district

| File | What it holds |
|---|---|
| \`PROGRESS.md\` | how true each wall is, and what to improve first; written by \`npm run report\` |
| \`FIDELITY.md\` | what is measured, deduced or made up |
| \`facades.json\` | true colors, windows and balconies, building by building |
| \`photo-facades.json\` | facades taken from a free photo |
| \`structures.json\` | what makes the place recognizable: square, quay, stairs, walls, monument |
| \`surroundings.json\` | what one sees around: colors of the buildings read on photos, and levels of the water |
| \`sources.csv\` | links to the free photos, with author and license |

The files the browser reads are in \`public/zones/\`, in the same folders. They are generated: never edit them.
`;
}
