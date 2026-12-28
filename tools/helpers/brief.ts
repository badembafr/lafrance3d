/**
 * npm run brief -- "refais le grill du boulevard"
 * Turns a few words into a complete task: the place they name, what is known and what is missing there, the photos to open, the commands to run,
 * and what people usually mean by these words (docs/requests.md). It only reads the project, keeps nothing, and forgets house numbers.
 */
import { existsSync, readFileSync } from "node:fs";
import type { P } from "../zone/geo.ts";
import { type District, inGame, openDistrict, photoFile, streetAt } from "./district.ts";

const SMALL = new Set(
  "a au aux avec c ca ce ces cette d dans de des du elle en est et fais faire genre il ils j je l la le les leur m ma mais me mes mon n ne nos on ou par pas plus pour qu que qui s sa se ses si son stp sur t ta te toi tu un une y and in it my of on please the this to".split(
    " ",
  ),
);
/** What people call a kind of place, and what the map calls it. */
const KINDS: Record<string, RegExp> = {
  boulangerie: /bakery/,
  garage: /car_repair/,
  pharmacie: /pharmacy/,
  banque: /bank/,
  cafe: /cafe|bar/,
  coiffeur: /hairdresser/,
  epicerie: /convenience|grocery/,
  superette: /convenience|supermarket/,
  supermarche: /supermarket/,
  arret: /bus_stop|tram_stop/,
  gare: /station|platform/,
  ecole: /school/,
};
const plain = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 1 && !SMALL.has(w) && !/^\d/.test(w));
/** The same word, give or take an ending or one wrong letter. */
function alike(a: string, b: string) {
  if (a === b) return true;
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  if (short.length < 5 || long.length - short.length > 2) return false;
  if (long.startsWith(short)) return true;
  if (short.length !== long.length) return false;
  return [...short].filter((c, i) => c !== long[i]).length === 1;
}

interface Named {
  name: string;
  kind: string;
  at: P;
  street: boolean;
}
/** Everything of a district that has a name, real or invented, in game coordinates: the point closest to the middle, nothing outside. */
function named(zone: District, folder: string): Named[] {
  const { xmin, xmax, ymin, ymax } = zone.bounds;
  const middle = ([x, y]: P) => Math.max(Math.abs(x - (xmin + xmax) / 2) / (xmax - xmin), Math.abs(y - (ymin + ymax) / 2) / (ymax - ymin));
  const place = (name: string, kind: string, pts: P[], street = false): Named[] => {
    const at = [...pts].sort((a, b) => middle(a) - middle(b))[0];
    return at && middle(at) < 0.52 ? [{ name, kind, at: inGame(zone, at), street }] : [];
  };
  const roads = zone.roads.flatMap(({ name, pts }) => (name ? place(name, "street", pts, true) : []));
  const things = zone.osm.flatMap(({ tags: t, pts }) => {
    const kind = t.shop ?? t.amenity ?? t.railway ?? t.public_transport ?? t.highway ?? "place";
    return (t.name && !zone.roads.some((r) => r.name === t.name)) || t.shop ? place(t.name ?? "", kind, pts) : [];
  });
  const file = `${folder}/structures.json`;
  const { shops = [] } = existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as { shops?: { name: string; at: P; note?: string }[] }) : {};
  return [...roads, ...things, ...shops.map(({ name, at, note }) => ({ name, kind: note?.split(/[;,]/)[0] ?? "shop", at, street: false }))];
}
const matches = ({ name, kind }: Named, asked: string[]) => {
  const own = plain(name);
  const hits = own.filter((w) => asked.some((a) => alike(a, w))).length;
  return (own.length ? hits + hits / own.length : 0) + (asked.some((a) => KINDS[a]?.test(kind) || plain(kind).some((w) => alike(a, w))) ? 1.5 : 0);
};

const request = process.argv.slice(2).join(" ");
const asked = plain(request);
if (!asked.length) throw new Error('give the words of the person: npm run brief -- "refais le grill du boulevard"');
const index = JSON.parse(readFileSync("public/zones/index.json", "utf8")) as { id: string; name: string; place: string }[];
const districts = index
  .map(({ id, name }) => {
    const own = openDistrict(id);
    const best = named(own.zone, own.folder)
      .map((place) => ({ place, score: matches(place, asked) }))
      .sort((a, b) => b.score - a.score)[0];
    const itself = plain(name).filter((w) => asked.some((a) => alike(a, w))).length;
    return { ...own, name, best: best?.score > 1 ? best : null, score: Math.max(best?.score ?? 0, 0) + itself * 0.6 };
  })
  .sort((a, b) => b.score - a.score);
const [{ zone, folder, levels, landmarks, best, score, ...district }, ...others] = districts;
const lastPart = (id: string) => id.split("/").at(-1)!;
const short = lastPart(district.id);

const say = (title: string, lines: string[]) => console.log(`${title.padEnd(9)} ${lines.join(`\n${" ".repeat(10)}`)}`);
if (score < 0.6)
  say("PLACE", [
    `no name of an open district here (${index.map((z) => z.name).join(", ")})`,
    'If they name a place: npm run district -- --place "public place, town", never a house number. If not, see MEANS',
  ]);
else {
  const { xmin, xmax, ymin, ymax } = zone.bounds;
  const at = best?.place.at ?? inGame(zone, [(xmin + xmax) / 2, (ymin + ymax) / 2]);
  const onMap: P = [zone.origin.x + at[0], zone.origin.y - at[1]];
  const street = streetAt(zone, onMap);
  const far = (p: P) => Math.hypot(p[0] - at[0], p[1] - at[1]);
  const title = best ? `${best.place.name || best.place.kind} (${best.place.kind})${best.place.street ? "" : `, ${street}`}` : "the whole district";
  say("PLACE", [`${title}, in ${district.name} (${short}), around ${at.join(",")}`]);
  const twins = others.filter((o) => o.best && o.score > score * 0.8);
  if (twins.length)
    say("OR", [
      ...twins.map((o) => `${o.best!.place.name}, in ${o.name} (${lastPart(o.id)}), around ${o.best!.place.at.join(",")}`),
      "The words fit both: the last place you spoke about wins, and both deserve it",
    ]);
  const told = readFileSync(`${folder}/FIDELITY.md`, "utf8").split("\n");
  const about = told.filter((line) => [...plain(best?.place.name ?? ""), ...plain(street)].some((w) => w.length > 4 && plain(line).includes(w)));
  if (about.length)
    say(
      "KNOWN",
      about.slice(0, 5).map((line) => line.replace(/^- /, "").slice(0, 260)),
    );
  const reach = best && !best.place.street ? 45 : 90;
  const poor = landmarks.filter((l) => far(inGame(zone, l.center)) < reach && (levels.get(l.id) ?? 100) < 60);
  say("MISSING", [
    poor.length
      ? `${poor.length} fronts without a color seen on a photo: ${poor
          .slice(0, 4)
          .map((l) => `${l.id} ${Math.round(levels.get(l.id)!)}%`)
          .join(", ")}`
      : "every front here has its true color; look at the ground, signs, trees and parking",
  ]);
  const photos = zone.photos.filter((p) => far(inGame(zone, p.p)) < reach).sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
  say("PHOTOS", [
    `${photos.length} free photos within ${reach} m${photos.length ? ", the most recent first" : `: npm run photos -- --zone ${short}, then docs/photos.md`}`,
    ...photos
      .slice(0, 5)
      .map(
        (p) =>
          `${photoFile(folder, p)}${existsSync(photoFile(folder, p)) ? "" : " (not here yet: npm run photos)"}, taken at ${inGame(zone, p.p).join(",")}`,
      ),
  ]);
  // The street that passes here: seen from both sides of the place, then from across.
  const lines = zone.roads.flatMap(({ pts }) => pts.slice(1).map((b, i) => [inGame(zone, pts[i]), inGame(zone, b)]));
  const foot = ([a, b]: P[]): P => {
    const [ex, ez] = [b[0] - a[0], b[1] - a[1]];
    const t = Math.max(0, Math.min(1, ((at[0] - a[0]) * ex + (at[1] - a[1]) * ez) / (ex * ex + ez * ez || 1)));
    return [a[0] + t * ex, a[1] + t * ez];
  };
  const [a, b] = lines.sort((s, t) => far(foot(s)) - far(foot(t)))[0];
  const q = foot([a, b]);
  const long = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const [ux, uz] = [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
  const to = far(q) > 2 ? at : null;
  const view = (d: number) => `"${[q[0] + ux * d, q[1] + uz * d, ...(to ?? [q[0] - ux * d, q[1] - uz * d])].map((v) => v.toFixed(1)).join(",")}"`;
  say("SKY", [
    `npm run years -- --zone ${short} --at=${at.join(",")}`,
    `npm run overhead -- --zone ${short} --at=${at.join(",")} --side 60 --shadows`,
  ]);
  say("LOOK", [`npm run views -- --zone ${short} ${[14, -14, ...(to ? [0] : [])].map(view).join(" ")}`]);
  say("THEN", [
    `npm run restyle -- --zone ${short}, the same views with --since origin/main, npm run moved -- --zone ${short}, npm run drive -- --zone ${short}`,
  ]);
}

const rows = readFileSync("docs/requests.md", "utf8")
  .split("\n")
  .filter((line) => line.startsWith("| ") && !line.startsWith("| They write"))
  .map((line) =>
    line
      .split("|")
      .slice(1, 4)
      .map((cell) => cell.trim()),
  )
  .map((cells) => ({ cells, score: plain(cells[0]).filter((w) => asked.some((x) => alike(x, w))).length }))
  .sort((a, b) => b.score - a.score)
  // A place and nothing else: the first row, make it true again.
  .filter((row, i) => row.score || (score >= 0.6 && !i))
  .slice(0, 3);
say(
  "MEANS",
  rows.length
    ? rows.map(({ cells: [, means, all] }) => `${means}. ${all}`)
    : ["no row fits: work it out with AGENTS.md, and add one to docs/requests.md if they have to explain"],
);
