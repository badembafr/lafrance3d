import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

export interface RepoFile {
  filePath: string;
  bytes: Buffer;
  /** Symbolic link: never followed, it could point anywhere. */
  link?: boolean;
}
/** A defect in plain words: where, what, and how to fix it. */
export interface Defect {
  filePath: string;
  line?: number;
  message: string;
}
export type Check = (files: RepoFile[]) => Defect[];

const IGNORES = new Set(["node_modules", "dist", "artifact", "local", "cache", ".git", ".ruff_cache", "__pycache__"]);

/** Every file offered to the repository, including those not yet added to Git. */
export function files(): RepoFile[] {
  return paths().map((filePath) =>
    lstatSync(filePath).isSymbolicLink() ? { filePath, bytes: Buffer.alloc(0), link: true } : { filePath, bytes: readFileSync(filePath) },
  );
}

function paths(): string[] {
  if (existsSync(".git")) {
    const list = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { encoding: "utf8", maxBuffer: 1 << 26 });
    return list.split("\0").filter((c) => c && existsSync(c));
  }
  const walkDir = (folder: string): string[] =>
    readdirSync(folder, { withFileTypes: true }).flatMap((d) => {
      if (IGNORES.has(d.name)) return [];
      const filePath = path.join(folder, d.name);
      return d.isDirectory() ? walkDir(filePath) : statSync(filePath).isFile() ? [filePath] : [];
    });
  return walkDir(".");
}

export const isText = ({ filePath }: RepoFile) =>
  /\.(ts|mjs|css|html|json|md|mdc|ya?ml|toml|txt|py|c|svg|csv)$/.test(filePath) || /(^|\/)(LICENSE|\.[a-z]+)$/.test(filePath);

/** Looks for a pattern line by line. */
export function search(f: RepoFile, pattern: RegExp, message: string): Defect[] {
  return f.bytes
    .toString("utf8")
    .split("\n")
    .flatMap((text, i) => (pattern.test(text) ? [{ filePath: f.filePath, line: i + 1, message }] : []));
}
