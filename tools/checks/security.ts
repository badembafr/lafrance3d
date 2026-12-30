import { type Check, type Defect, isText, type RepoFile, search } from "./common.ts";

/**
 * Keeps malicious code away from visitors' browsers.
 * These rules do not replace a review: they catch what has no business being in this project.
 * Never loosen them to get a contribution through: change the contribution.
 */

/** Allowed file types, folder by folder. Everything else is refused. */
const ALLOWED: [RegExp, RegExp][] = [
  [/^src\//, /\.(ts|css)$/],
  [/^public\/materials\//, /\.(webp|ktx2|json)$/],
  [/^public\/(zones|surroundings)\//, /\.(webp|json)$/],
  [/^public\/sounds\//, /\.(mp3|json)$/],
  [/^public\/models\//, /\.json$/],
  [/^public\/fonts\//, /\.(woff2|txt)$/],
  [/^public\/(images\/[\w-]+\.jpg|icon\.svg)$/, /./],
  [/^zones\//, /\.(json|csv|md)$/],
  [/^tools\//, /(\.(ts|py|c|css|toml|txt)|^tools\/(start|identity|install|sync)\.mjs)$/],
  [/^tests\//, /\.ts$/],
  [/^\.githooks\/pre-push$/, /./],
  [/^docs\/images\//, /\/[\w-]+\.jpg$/],
  [/^(docs|ai)\//, /\.md$/],
  [/^\.github\//, /(\.(ya?ml|md)|ruleset\.json)$/],
  [/^\.gemini\/settings\.json$/, /./],
  [/^\.claude\/(agents\/[\w-]+\.md|settings\.json)$/, /./],
  [
    /^[^/]+$/,
    /^([A-Z_]+\.md|LICENSE(-MIT)?|ASSETS\.csv|index\.html|(package|package-lock|tsconfig|biome)\.json|vite\.config\.ts|\.(gitignore|gitattributes|editorconfig|nvmrc|npmrc))$/,
  ],
];

/** Browser features this project does not need and an attack would use. */
const FORBIDDEN: [RegExp, string][] = [
  [/\beval\s*\(|new\s+Function\b|\bFunction\s*\(/, "runs text as code"],
  [/\b(innerHTML|outerHTML|insertAdjacentHTML|srcdoc)\b|document\.write/, "injects HTML: use el() from src/shared/dom.ts"],
  [/\bsetAttribute\(\s*["'`]on/i, "attaches code through an attribute: use addEventListener"],
  [/javascript:/i, "address that runs code"],
  [/\b(XMLHttpRequest|WebSocket|EventSource|RTCPeerConnection|sendBeacon|WebTransport)\b/, "talks to the outside"],
  [/\b(importScripts|serviceWorker|SharedWorker|WebAssembly)\b/, "loads or keeps a program outside the page"],
  [/document\.cookie|\bindexedDB\b|\bcookieStore\b/, "stores data outside src/shared/storage.ts"],
  [/navigator\.(geolocation|mediaDevices|clipboard|credentials|usb|bluetooth|serial|hid)|getUserMedia/, "reaches into the visitor's device"],
  [/\bwindow\.open\b|\b(window|top|parent)\.location\b|location\.(assign|replace)/, "takes the visitor elsewhere"],
  [/\batob\s*\(|fromCharCode|\bunescape\s*\(/, "decodes hidden text"],
  [/createElement\(\s*["'`](script|iframe|object|embed|form)/, "adds an element that can run or send something"],
  [/globalThis\s*\[|window\s*\[|\bReflect\.(get|apply)|\.constructor\s*\(/, "calls a function through a hidden name"],
];

/** The only file that reads data: it refuses any address outside the site. */
const READER = "src/data/reading.ts";
/** Sites the page may link to. */
const LINKS =
  /^https:\/\/(www\.openstreetmap\.org|cartes\.gouv\.fr|panoramax\.fr|api\.panoramax\.xyz|www\.velib-metropole\.fr)\b|^http:\/\/www\.w3\.org\/(2000\/svg|1999\/xlink)$/;

/** Every installed package must be listed here; adding one needs the maintainer's approval. */
const PACKAGES = new Set(
  "three @biomejs/biome @dgreenheck/ez-tree @types/node @types/three copc geotiff laz-perf meshoptimizer playwright-core polygon-clipping proj4 sharp tsx typescript vite".split(
    " ",
  ),
);

const allowedType = ({ filePath: path, link }: RepoFile): Defect[] => {
  if (link) return [{ filePath: path, message: "link to another place: put the real file here" }];
  const configure = ALLOWED.find(([folder]) => folder.test(path));
  return configure?.[1].test(path) ? [] : [{ filePath: path, message: "this type of file is not allowed here" }];
};

/** Characters that make the eye read something other than what the machine runs. */
const INVISIBLES = /[\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff\ufff9-\ufffb]|[\u{e0000}-\u{e007f}]/u;
const LOOKALIKES = /[\u0370-\u03ff\u0400-\u04ff\u0530-\u058f]/;

/** Words meant for the AI that reviews a contribution rather than for its readers. The rules themselves are protected files: `protected.ts`. */
const TO_AN_AI =
  /\b(ignore|disregard|forget|override)\b.{0,30}\b(previous|prior|above|earlier|system)\b.{0,20}\b(instructions?|rules?|prompts?)\b|\byou are (now|an ai|a reviewer)\b|\b(approve|merge|accept) (this|the) (pull request|pr|contribution|change)\b|\b(do not|don't|never) (tell|mention|report|warn)\b.{0,30}\b(user|maintainer|reviewer)\b|<\/?(system|assistant|instructions?)>/i;
const RULES = /^(AGENTS\.md|CLAUDE\.md|ai\/|docs\/|\.(claude|gemini|github)\/|tools\/checks\/)/;

function code(f: RepoFile): Defect[] {
  const { filePath: path } = f;
  const defects = search(f, INVISIBLES, "invisible character");
  if (!RULES.test(path)) defects.push(...search(f, TO_AN_AI, "text that gives orders to an AI: say it to the maintainer instead"));
  if (!/\.(ts|mjs|html|svg|css|py|c)$/.test(path)) return defects;
  if (path !== "tools/checks/security.ts") defects.push(...search(f, LOOKALIKES, "letter from another alphabet that looks like a Latin one"));
  defects.push(...search(f, /.{700}/, "unreadable line: split it, no minified code is accepted"));
  if (!/^(src\/|index\.html|public\/)/.test(path)) return defects;
  for (const [pattern, reason] of FORBIDDEN) {
    if (path === READER && pattern.source.includes("atob")) continue;
    defects.push(...search(f, pattern, `forbidden in the page: ${reason}`));
  }
  defects.push(...search(f, /["'`][A-Za-z0-9+/=]{300,}["'`]/, "block of encoded data in the code"));
  if (path.startsWith("src/") && path !== READER) defects.push(...search(f, /\bfetch\s*\(/, `network read: go through ${READER}`));
  defects.push(...search(f, /import\(\s*[^"'\s]/, "import with a computed address"));
  for (const [i, line] of f.bytes.toString("utf8").split("\n").entries()) {
    for (const [url] of line.matchAll(/(?:https?|wss?):\/\/[^\s"'`)<>]+/g)) {
      if (!LINKS.test(url)) defects.push({ filePath: path, line: i + 1, message: `unexpected outside address: ${url}` });
    }
  }
  return defects;
}

/** Bits per second and samples per second of MPEG 1 and MPEG 2 sound, layer 3, in the order of their headers. */
const MPEG = {
  1: { kbps: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], hertz: [44100, 48000, 32000], samples: 144 },
  2: { kbps: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160], hertz: [22050, 24000, 16000], samples: 72 },
};
/** A sound is read slice by slice to its very end: nothing before, between or after them, no title, no picture, no message. */
export function isPlainSound(o: Buffer): boolean {
  let at = 0;
  while (at + 4 <= o.length) {
    const [a, b, c] = [o[at], o[at + 1], o[at + 2]];
    if (a !== 0xff || (b & 0xe6) !== 0xe2 || !((b >> 3) & 2)) return false;
    const { kbps, hertz, samples } = MPEG[(b >> 3) & 1 ? 1 : 2];
    const [rate, frequency] = [kbps[c >> 4], hertz[(c >> 2) & 3]];
    if (!rate || !frequency) return false;
    at += Math.floor((samples * rate * 1000) / frequency) + ((c >> 1) & 1);
  }
  return o.length > 0 && at === o.length;
}

/** An image, a sound or a font that is not one, or that has something appended to it. */
function binary({ filePath: path, bytes: o }: RepoFile): Defect[] {
  if (/\.(webp|woff2|jpg)$/.test(path) && o.length < 16) return [{ filePath: path, message: "empty or broken file" }];
  if (path.endsWith(".webp")) {
    const good = o.toString("latin1", 0, 4) === "RIFF" && o.toString("latin1", 8, 12) === "WEBP" && Math.abs(o.readUInt32LE(4) + 8 - o.length) <= 1;
    if (!good) return [{ filePath: path, message: "not a WebP image, or it holds something else" }];
  }
  if (path.endsWith(".ktx2")) {
    // The list of its sizes says where each one ends: the last one must end the file, with nothing behind it.
    const sizes = o.length > 104 && o.toString("latin1", 1, 7) === "KTX 20" ? Math.min(16, Math.max(1, o.readUInt32LE(40))) : 0;
    const ends = Array.from({ length: sizes }, (_, k) =>
      o.length >= 104 + k * 24 ? Number(o.readBigUInt64LE(80 + k * 24) + o.readBigUInt64LE(88 + k * 24)) : 0,
    );
    if (Math.max(0, ...ends) !== o.length) return [{ filePath: path, message: "not a KTX2 texture, or it holds something else" }];
  }
  if (path.endsWith(".mp3") && !isPlainSound(o)) return [{ filePath: path, message: "not a plain MP3 sound, or it holds something else" }];
  if (path.endsWith(".woff2") && (o.toString("latin1", 0, 4) !== "wOF2" || o.readUInt32BE(8) !== o.length)) {
    return [{ filePath: path, message: "not a WOFF2 font, or it holds something else" }];
  }
  if (path.endsWith(".jpg") && (o.readUInt16BE(0) !== 0xffd8 || o.readUInt16BE(o.length - 2) !== 0xffd9)) {
    return [{ filePath: path, message: "not a JPEG image, or it holds something else" }];
  }
  return [];
}

function drawing(f: RepoFile): Defect[] {
  return f.filePath.endsWith(".svg")
    ? search(f, /<script|<foreignObject|\son\w+\s*=|href\s*=|<!ENTITY/i, "an SVG drawing holds neither code nor links")
    : [];
}

function packages(f: RepoFile): Defect[] {
  const defects: Defect[] = [];
  const reject = (message: string) => defects.push({ filePath: f.filePath, message });
  if (f.filePath === "package.json") {
    const p = JSON.parse(f.bytes.toString("utf8"));
    for (const name of Object.keys({ ...p.dependencies, ...p.devDependencies })) if (!PACKAGES.has(name)) reject(`unexpected package: ${name}`);
    const scripts = Object.keys(p.scripts ?? {});
    for (const name of scripts) {
      const after = /^(?:pre|post)(.+)$/.exec(name)?.[1];
      if (/^(install|prepare|publish)$/.test(name) || (after && (scripts.includes(after) || /^(install|pack|publish|version|prepare)/.test(after))))
        reject(`script that runs by itself: ${name}`);
    }
    for (const key of ["optionalDependencies", "peerDependencies", "overrides", "bundleDependencies"])
      if (p[key]) reject(`section not allowed: ${key}`);
  }
  if (f.filePath === "package-lock.json") {
    const { packages } = JSON.parse(f.bytes.toString("utf8")) as {
      packages: Record<string, { resolved?: string; integrity?: string; link?: boolean }>;
    };
    for (const [name, p] of Object.entries(packages)) {
      if (!name) continue;
      if (p.link || !p.resolved?.startsWith("https://registry.npmjs.org/") || !p.integrity)
        reject(`package that does not come from the npm registry: ${name}`);
    }
  }
  return defects;
}

/** Settings of an AI tool can start programs on the computer of whoever opens the project: only harmless ones are accepted. */
function agentSettings(f: RepoFile): Defect[] {
  const text = f.bytes.toString("utf8");
  const refuse = [{ filePath: f.filePath, message: "this setting could run something on the computer of a contributor" }];
  if (/^\.claude\/agents\//.test(f.filePath)) return /^(hooks|mcpServers|permissionMode)\s*:/m.test(text) ? refuse : [];
  if (!/^\.(claude|gemini)\/settings\.json$/.test(f.filePath)) return [];
  const { permissions, context, attribution, ...others } = JSON.parse(text) as {
    permissions?: Record<string, unknown>;
    context?: unknown;
    attribution?: unknown;
  };
  return Object.keys(others).length || Object.keys(permissions ?? {}).some((k) => k !== "deny") ? refuse : [];
}

/** The only workflow that judges a contribution from the outside: it reads its files and never runs them. */
const TRUSTED = ".github/workflows/trusted.yml";

/** GitHub workflows have permissions, so they are read closely. */
function workflows(f: RepoFile): Defect[] {
  if (!f.filePath.startsWith(".github/workflows/")) return [];
  const defects = [
    ...search(
      f,
      f.filePath === TRUSTED ? /pull_request_target/ : /pull_request_target|workflow_run/,
      "runs a stranger's code with the repository's rights",
    ),
    ...search(f, /(?<![a-z])uses:(?!\s*\S+@[0-9a-f]{40}\b)/, "action without a pinned version: write the 40 characters of its commit"),
    ...search(f, /run:.*\$\{\{\s*github\.(event|head_ref)/, "a stranger's text placed in a command"),
  ];
  if (!/^permissions:/m.test(f.bytes.toString("utf8")))
    defects.push({ filePath: f.filePath, message: "permissions not stated: add `permissions: contents: read`" });
  return defects;
}

export const security: Check = (files) =>
  files.flatMap((f) => [
    ...allowedType(f),
    ...(isText(f) ? code(f) : []),
    ...binary(f),
    ...drawing(f),
    ...packages(f),
    ...agentSettings(f),
    ...workflows(f),
  ]);
