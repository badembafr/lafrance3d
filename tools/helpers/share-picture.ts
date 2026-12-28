import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";

/** Pictures of pull requests live on this branch of the contributor's own fork, never in the history of the game. */
const BRANCH = "pictures";
/** Nobody signs a picture. */
const NOBODY = { NAME: "La France 3D", EMAIL: "noreply@lafrance3d.invalid" };

/** What a picture could say about its author besides what it shows: place, camera, dates, software. */
export async function hiddenData(file: string) {
  const { exif, xmp, iptc, comments } = await sharp(file).metadata();
  return [exif && "exif", xmp && "xmp", iptc && "iptc", comments?.length && "comments"].filter(Boolean) as string[];
}

/**
 * Sends one picture to the branch `pictures` of `origin`, without touching the files or the branch in progress, and returns its public address.
 * Only for a picture that the person has seen and agreed to publish.
 */
export async function share(file: string, cwd = process.cwd()) {
  const hidden = await hiddenData(file);
  if (hidden.length) throw new Error(`${path.basename(file)} holds hidden data (${hidden.join(", ")}): draw it again with this tool`);
  const folder = mkdtempSync(path.join(tmpdir(), "picture-"));
  const env = {
    ...process.env,
    GIT_INDEX_FILE: path.join(folder, "index"),
    ...Object.fromEntries(["AUTHOR", "COMMITTER"].flatMap((who) => Object.entries(NOBODY).map(([k, v]) => [`GIT_${who}_${k}`, v]))),
  };
  const git = (...args: string[]) => execFileSync("git", args, { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  try {
    let parent = "";
    try {
      git("fetch", "--quiet", "origin", BRANCH);
      parent = git("rev-parse", "FETCH_HEAD");
      git("read-tree", parent);
    } catch {
      // the first picture of this fork
    }
    const blob = execFileSync("git", ["hash-object", "-w", "--stdin"], { cwd, env, input: readFileSync(file), encoding: "utf8" }).trim();
    const name = `${blob.slice(0, 10)}-${path.basename(file)}`;
    git("update-index", "--add", "--cacheinfo", `100644,${blob},${name}`);
    const commit = git("commit-tree", git("write-tree"), ...(parent ? ["-p", parent] : []), "-m", "Add a picture");
    git("push", "--quiet", "origin", `${commit}:refs/heads/${BRANCH}`);
    const repository = /github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?$/.exec(git("remote", "get-url", "origin"))?.[1];
    return repository ? `https://raw.githubusercontent.com/${repository}/${BRANCH}/${name}` : name;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
