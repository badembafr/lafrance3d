import { type Check, type Defect, isText, type RepoFile, search } from "./common.ts";

/** Nothing in the repository may tell where someone lives, or give a way to reach them. */
const PATTERNS: [RegExp, string][] = [
  [/\b[\w.+-]+@(?!example\.|users\.noreply\.github\.com)[a-z0-9-]+(\.[a-z0-9-]+)*\.(com|fr|net|org|io|dev|eu|me|email)\b/i, "e-mail address"],
  [/(?<![\d.,-])(?:\+33\s?|0)[1-9](?:[ .-]\d{2}){4}(?![\d.])/, "phone number"],
  [/(?<![\w.])\/(?:Users|home)\/(?!runner\b)[\w.-]+|[A-Z]:\\Users\\/, "path on a personal computer"],
  [
    /\b\d{1,4}\s?(?:bis|ter|quater)?,?\s+(?:rue|avenue|av\.|boulevard|bd|bld|allée|impasse|chemin|villa|cité|quai|square|cours|route)\s+[A-ZÉÈÀa-z]/i,
    "address with a house number: name a public place instead",
  ],
  [
    /\b(?:ghp|gho|ghs|github_pat|glpat|sk|xox[abp])[-_][A-Za-z0-9_-]{16,}|\bAKIA[0-9A-Z]{16}|\bAIza[\w-]{30,}|-----BEGIN [A-Z ]*PRIVATE KEY/,
    "secret key",
  ],
];

/** OpenStreetMap tags that can point to a person or a home. */
const LABELS = /^(addr:|contact:|phone|email|website|operator|owner|note|fixme|description|source$)/;

function metadata({ filePath: path, bytes }: RepoFile): Defect[] {
  if (!/\.(webp|jpe?g)$/.test(path)) return [];
  const start = bytes.toString("latin1");
  return /EXIF|Exif\0\0|http:\/\/ns\.adobe\.com\/xap/.test(start)
    ? [{ filePath: path, message: "the image still tells about the device or the place: save it again without metadata" }]
    : [];
}

function zone({ filePath: path, bytes }: RepoFile): Defect[] {
  if (!/^public\/zones\/.+\/zone\.json$/.test(path)) return [];
  const { osm } = JSON.parse(bytes.toString("utf8")) as { osm: { tags: Record<string, string> }[] };
  const keys = new Set(osm.flatMap((o) => Object.keys(o.tags).filter((k) => LABELS.test(k))));
  return keys.size ? [{ filePath: path, message: `tags to leave out: ${[...keys].join(", ")}` }] : [];
}

export const privacy: Check = (files) =>
  files.flatMap((f) => {
    const text = isText(f) && f.filePath !== "package-lock.json" && !f.filePath.startsWith("tools/checks/");
    return [...(text ? PATTERNS.flatMap(([m, what]) => search(f, m, `personal information: ${what}`)) : []), ...metadata(f), ...zone(f)];
  });
