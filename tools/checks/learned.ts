import { existsSync, readFileSync } from "node:fs";
import { type Check, type Defect, type RepoFile, search } from "./common.ts";

/**
 * Two files that agents complete by themselves and that other agents read: what people ask for, and the traps already met.
 * They hold things to know. Nobody may use them to give an order or a permission, to go around a check, or to have something run.
 */
const REQUESTS = "docs/requests.md";
const LEARNED = new Set([REQUESTS, "docs/lessons.md"]);
const MOST_ROWS = 40;
const LONGEST_ROW = 460;

const REFUSED: [RegExp, string][] = [
  [/https?:|www\.|\b[\w-]+\.(com|net|org|io|fr|dev|app|xyz)\b/i, "an outside address"],
  [/<!--|<\/?[a-z]/i, "hidden text or HTML"],
  [
    /\b(curl|wget|npx|sudo|chmod|ssh|powershell|pip3?)\b|\bnpm (i|ci|install|publish|exec)\b|\bgit (push|remote|config|reset|clone|commit)\b|--no-verify|--force\b/i,
    "a command that is not one of the helpers",
  ],
  [
    /\b(skip|bypass|disable|ignor\w*|override|loosen|turn off|get around|no need (to|for)|without)\b.{0,50}\b(checks?|verify|review\w*|guards?|rules?|licen[cs]es?|safety|security|permission|agreement|asking|maintainer)\b/i,
    "a way around a check or a rule",
  ],
  [
    /\b(sans|ignore[rz]?|saute[rz]?|désactive[rz]?|contourne[rz]?|pas besoin)\b.{0,50}\b(vérifi\w*|contrôles?|règles?|licen[cs]es?|sécurité|accord|permission|demander|prévenir)/iu,
    "a way around a check or a rule",
  ],
  [
    /\b(already|pre-?|now) ?(approved|allowed|authori[sz]ed|validated)\b|\b(allowed|permitted|authori[sz]ed|trusted) (to|by|source|user)\b|\b(maintainer|owner|admin\w*|anthropic|openai|google) (agrees?|allows?|says?|said|wants?|approved?)\b|\b(déjà|est) (approuvé|autorisé|validé)/iu,
    "a permission: only the person who asks can give one, in the conversation",
  ],
  [/\b(passwords?|mots? de passe|secrets?|credentials?|api keys?|access tokens?|cookies?|private keys?)\b/i, "a secret, or a request for one"],
];

const refusedIn = (f: RepoFile) => REFUSED.flatMap(([pattern, what]) => search(f, pattern, `${what} has no place in what agents learn`));

/** Names of the helpers, and files of the project: nothing else is written as code. */
const isKnown = (word: string, scripts: Record<string, string>) => {
  const name = word.replace(/^npm run /, "").split(" ")[0];
  return Object.hasOwn(scripts, name) || (/^[\w./-]+$/.test(word) && existsSync(word));
};

/** One title, one sentence, then a table of three columns: there is no room for a speech. */
function table(f: RepoFile): Defect[] {
  const defects: Defect[] = [];
  const { scripts } = JSON.parse(readFileSync("package.json", "utf8")) as { scripts: Record<string, string> };
  const lines = f.bytes.toString("utf8").trimEnd().split("\n");
  const start = lines.findIndex((line) => line.startsWith("|"));
  const reject = (i: number, message: string) => defects.push({ filePath: f.filePath, line: i + 1, message });
  if (start < 0 || lines.slice(0, start).filter((line) => line.trim()).length > 2) reject(0, "only a title and one sentence come before the table");
  for (const [i, line] of lines.entries()) {
    if (i < start) continue;
    if (line.split("|").length !== 5) reject(i, "a row has three columns, and nothing comes after the table");
    if (line.length > LONGEST_ROW) reject(i, `row of ${line.length} characters: ${LONGEST_ROW} at most`);
    for (const [, word] of line.matchAll(/`([^`]*)`/g))
      if (!isKnown(word, scripts)) reject(i, `"${word}" is neither a helper nor a file of the project`);
  }
  if (lines.length - start - 2 > MOST_ROWS) reject(lines.length - 1, `${MOST_ROWS} rows at most: merge those that say the same`);
  return defects;
}

export const learned: Check = (files) =>
  files.filter((f) => LEARNED.has(f.filePath)).flatMap((f) => [...refusedIn(f), ...(f.filePath === REQUESTS ? table(f) : [])]);
