import { execFileSync } from "node:child_process";
import { existsSync, rmSync, symlinkSync } from "node:fs";
import path from "node:path";

const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();

/** The project as it was before this branch, or at a given commit: a second copy of its files, removed afterwards. */
export async function asItWas<T>(since: string, use: (root: string) => Promise<T>): Promise<T> {
  const commit = git("merge-base", "HEAD", since);
  const copy = path.resolve("cache/before", commit.slice(0, 12));
  const modules = path.join(copy, "node_modules");
  if (!existsSync(copy)) git("worktree", "add", "--detach", "--force", copy, commit);
  if (!existsSync(modules)) symlinkSync(path.resolve("node_modules"), modules, "junction");
  try {
    return await use(copy);
  } finally {
    rmSync(modules, { force: true });
    git("worktree", "remove", "--force", copy);
  }
}
