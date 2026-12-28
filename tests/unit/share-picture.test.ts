import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import sharp from "sharp";
import { hiddenData, share } from "../../tools/helpers/share-picture.ts";

const PLAIN = { create: { width: 8, height: 8, channels: 3 as const, background: "#468" } };

test("a shared picture goes to its own branch, signed by nobody, and leaves the work in progress alone", async () => {
  const folder = mkdtempSync(path.join(tmpdir(), "share-"));
  const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  try {
    const [origin, work] = [path.join(folder, "origin.git"), path.join(folder, "work")];
    git(folder, "init", "-q", "--bare", origin);
    git(folder, "init", "-q", "-b", "main", work);
    git(work, "remote", "add", "origin", origin);
    git(work, "config", "user.name", "Someone Real");
    git(work, "config", "user.email", "someone@example.org");
    git(work, "commit", "-q", "--allow-empty", "-m", "Start");
    const [one, two] = ["one.jpg", "two.jpg"].map((name) => path.join(folder, name));
    await sharp(PLAIN).jpeg().toFile(one);
    await sharp({ create: { ...PLAIN.create, background: "#a53" } })
      .jpeg()
      .toFile(two);
    const names = [await share(one, work), await share(two, work)];
    assert.deepEqual(git(origin, "ls-tree", "--name-only", "pictures").split("\n").sort(), names.sort());
    assert.match(git(origin, "log", "--format=%an %ae %cn %ce", "pictures"), /^(La France 3D noreply@lafrance3d\.invalid( |\n|$))+$/);
    assert.equal(git(work, "status", "--porcelain"), "");
    assert.equal(git(work, "branch", "--show-current"), "main");
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test("a picture that says where or by whom it was taken is refused", async () => {
  const folder = mkdtempSync(path.join(tmpdir(), "share-"));
  try {
    const file = path.join(folder, "phone.jpg");
    await sharp(PLAIN)
      .withExif({ IFD0: { Artist: "Someone" } })
      .jpeg()
      .toFile(file);
    assert.deepEqual(await hiddenData(file), ["exif"]);
    await assert.rejects(share(file, folder), /hidden data/);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
