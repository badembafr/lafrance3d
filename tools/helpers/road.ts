/**
 * npm run road [-- --from saint-denis | villette]
 * The road from Saint-Denis to la Villette, piece by piece: which ones are done, which ones somebody is building, which one to take next from one end, and the command that starts it.
 * Two people never build the same piece: a piece is taken by an open issue or pull request whose title starts with "Morceau <number>".
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import type { Bounds } from "../zone/geo.ts";
import { boundsOf, readRoad, sameBounds } from "../zone/road.ts";
import { throughProxy } from "../zone/sources/cache.ts";

const { values } = parseArgs({ options: { from: { type: "string", default: "saint-denis" } } });
throughProxy();
const road = readRoad();
const ids = (JSON.parse(readFileSync("public/zones/index.json", "utf8")) as { id: string }[]).map((z) => z.id);
const built = ids.map((id) => JSON.parse(readFileSync(`public/zones/${id}/zone.json`, "utf8")) as { id: string; bounds: Bounds });

/** Who has said they are building what, on the site of the project. */
async function taken(): Promise<Map<number, string> | null> {
  try {
    const remotes = execFileSync("git", ["remote", "-v"], { encoding: "utf8" });
    // The project itself rather than a fork, when both are known.
    const found = /^upstream\s+\S*github\.com[/:](\S+?)(\.git)?\s/m.exec(remotes) ?? /github\.com[/:](\S+?)(\.git)?\s/.exec(remotes);
    if (!found) return null;
    const answer = await fetch(`https://api.github.com/repos/${found[1]}/issues?state=open&per_page=100`, { signal: AbortSignal.timeout(20_000) });
    if (!answer.ok) return null;
    const list = (await answer.json()) as { title: string; number: number; pull_request?: unknown }[];
    const who = new Map<number, string>();
    for (const { title, number, pull_request } of list) {
      const n = Number(/^\s*morceau\s*n?°?\s*(\d+)/i.exec(title)?.[1]);
      if (n) who.set(n, `${pull_request ? "pull request" : "issue"} #${number}`);
    }
    return who;
  } catch {
    return null;
  }
}
const claims = await taken();
const state = (n: number) => {
  const { frame } = road.pieces[n - 1];
  const done = built.find((z) => sameBounds(z.bounds, boundsOf(road, frame)));
  return done ? `done: ${done.id}` : claims?.has(n) ? `taken: ${claims.get(n)}` : "free";
};
console.log(`${road.name}\n`);
for (const { n, name } of road.pieces) console.log(`${String(n).padStart(3)}  ${name.padEnd(32)} ${state(n)}`);
if (!claims) console.log("\nGitHub did not answer: look at the open issues and pull requests before you take a piece.");

const south = /villette|paris|sud|south/i.test(values.from);
const order = south ? [...road.pieces].reverse() : road.pieces;
const next = order.find(({ n }) => state(n) === "free");
if (!next) console.log("\nEvery piece is done or taken. Improve one that is done: npm run next.");
else {
  const [neighbor] = [order[order.indexOf(next) - 1]];
  const beside = neighbor ? built.find((z) => sameBounds(z.bounds, boundsOf(road, neighbor.frame)))?.id : road.ends[south ? 1 : 0];
  console.log(`
Next from ${south ? "la Villette" : "Saint-Denis"}: piece ${next.n}, ${next.name}
1. Take it, with the yes of the person: an issue on the site of the project, "Morceau ${next.n} : ${next.name}", a sentence in French. Nobody else will start it.
2. ${
    beside
      ? `npm run district -- --place "${next.place}" --name "${next.name}" --joined ${beside} --frame=${next.frame.join(",")}`
      : `Piece ${neighbor?.n}, which it touches, is not in this copy yet: npm run sync, or help the person who builds it.`
  }
3. docs/add-a-district.md, "A district that touches another one".`);
}
