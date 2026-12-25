import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { FOLDERS } from "../config.ts";

/** Raw files: kept out of Git, reused at each run. */
export const settings = {
  folder: FOLDERS.cache,
  refresh: false,
  /** Introducing yourself is the polite rule of public map services. */
  agent: "lafrance3d (open source 3D mapping project)",
};

export class SourceError extends Error {}

/** Cloud machines reach the Internet through a proxy, which Node only uses when told before it starts: start again with it, once. */
export function throughProxy() {
  const { argv, env, execArgv, execPath } = process;
  if (!(env.HTTPS_PROXY ?? env.https_proxy) || env.NODE_USE_ENV_PROXY) return;
  const again = spawnSync(execPath, [...execArgv, ...argv.slice(1)], { stdio: "inherit", env: { ...env, NODE_USE_ENV_PROXY: "1" } });
  process.exit(again.status ?? 1);
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const latest = new Map<string, number>();

interface Options {
  source: string;
  ext: string;
  body?: string;
  type?: RegExp;
  delay?: number /** Write nothing to disk. */;
  transient?: boolean;
}

export async function download(url: string, o: Options): Promise<{ bytes: Buffer; date: string }> {
  const key = createHash("sha1")
    .update(url + (o.body ?? ""))
    .digest("hex")
    .slice(0, 20);
  const base = path.join(settings.folder, o.source, key);
  const file = `${base}.${o.ext}`;
  const factSheet = `${base}.source.json`;
  if (!settings.refresh && existsSync(file) && existsSync(factSheet)) {
    return { bytes: await readFile(file), date: JSON.parse(await readFile(factSheet, "utf8")).date };
  }
  const host = new URL(url).host;
  let last = "";
  for (let attempt = 0; attempt < 4; attempt++) {
    // At most 5 requests per second and per service.
    const waiting = (latest.get(host) ?? 0) + 200 - Date.now();
    if (waiting > 0) await pause(waiting);
    latest.set(host, Date.now());
    let response: Response;
    try {
      response = await fetch(url, {
        method: o.body ? "POST" : "GET",
        body: o.body,
        headers: { "User-Agent": settings.agent, ...(o.body ? { "Content-Type": "application/x-www-form-urlencoded" } : {}) },
        signal: AbortSignal.timeout(o.delay ?? 180_000),
      });
    } catch (e: any) {
      last = `cannot reach ${host} (${e?.cause?.code || e?.cause?.message || e?.message}). In a cloud session, allow the sites listed in docs/add-a-district.md`;
      await pause(1000 * 2 ** attempt);
      continue;
    }
    if (response.status === 429 || response.status >= 500) {
      last = `${host} answered ${response.status}`;
      const after = Number(response.headers.get("retry-after"));
      await pause(Math.min(60_000, after > 0 ? after * 1000 : 2000 * 2 ** attempt));
      continue;
    }
    const bytes = Buffer.from(await response.arrayBuffer());
    const type = response.headers.get("content-type") ?? "";
    if (!response.ok || (o.type && !o.type.test(type))) {
      throw new SourceError(`${host} answered ${response.status} (${type}): ${bytes.toString("utf8", 0, 300).replace(/\s+/g, " ")}`);
    }
    const date = new Date().toISOString();
    if (o.transient) return { bytes, date };
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(`${file}.tmp`, bytes);
    await rename(`${file}.tmp`, file);
    await writeFile(factSheet, JSON.stringify({ url, body: o.body, date, type }, null, 1));
    return { bytes, date };
  }
  throw new SourceError(last);
}

export async function downloadJSON(url: string, source: string, body?: string, transient = false) {
  const { bytes } = await download(url, { source, ext: "json", body, type: /json/, transient });
  return JSON.parse(bytes.toString("utf8"));
}
