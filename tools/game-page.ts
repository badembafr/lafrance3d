import { rm } from "node:fs/promises";
import path from "node:path";
import { type Browser, chromium, type Page } from "playwright-core";
import { build, preview } from "vite";

/** Uses the Chrome or Edge of this computer; CHROME_PATH points to another one. */
async function openBrowser(): Promise<Browser> {
  const args = ["--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"];
  if (process.env.CHROME_PATH) return chromium.launch({ executablePath: process.env.CHROME_PATH, args });
  for (const channel of ["chrome", "msedge"]) {
    const browser = await chromium.launch({ channel, args }).catch(() => null);
    if (browser) return browser;
  }
  throw new Error("Chrome or Edge is needed; or set CHROME_PATH");
}

export interface GamePage {
  page: Page;
  /** Seconds needed to load the district. */
  loading: number;
  errors: string[];
  close: () => Promise<void>;
}

/**
 * Opens a district in a browser that nobody sees, ready to be driven through `window.lafrance3d`. `root`: another copy of the project.
 * `best`: the most beautiful settings, whatever this computer is worth, because a street is judged on them. Without it, the settings of a modest one.
 * The site is built first, in a second or two, as visitors get it: it opens ten times faster than the one of `npm run dev`, and files can be changed meanwhile.
 */
export async function openGame(id: string, viewport: { width: number; height: number }, root?: string, best = true): Promise<GamePage> {
  const folder = path.resolve(root ?? ".");
  const outDir = path.join(folder, "cache", `site-${process.pid}`);
  const site = { root: folder, configFile: path.join(folder, "vite.config.ts"), logLevel: "error" as const, build: { outDir, emptyOutDir: true } };
  await build(site);
  const server = await preview({ ...site, preview: { port: 5290 } });
  const browser = await openBrowser();
  const close = async () => {
    await browser.close();
    await server.close();
    await rm(outDir, { recursive: true, force: true });
  };
  const errors: string[] = [];
  try {
    const page = await browser.newPage({ viewport });
    // The compiler names functions through a helper that the page does not have.
    await page.addInitScript("globalThis.__name = (f) => f");
    if (best)
      await page.addInitScript(() =>
        localStorage.setItem("lafrance3d-settings", JSON.stringify({ quality: "high", textures: "fines", fineness: 1 })),
      );
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => m.type() === "error" && errors.push(m.text().slice(0, 200)));
    const start = Date.now();
    // A mistake in the code stops the loading for good: said at once, rather than after five minutes of waiting.
    const broken = new Promise<never>((_, reject) => {
      page.on("pageerror", reject);
      page.on("console", (m) => {
        if (m.type() === "error" && /\b(Reference|Type|Syntax|Range)Error\b/.test(m.text()))
          reject(new Error(`The game does not start: ${m.text().slice(0, 600)}`));
      });
    });
    broken.catch(() => {});
    await page.goto(`${server.resolvedUrls!.local[0]}#${id}`);
    await Promise.race([page.waitForFunction(() => "lafrance3d" in window, null, { timeout: 300_000 }), broken]);
    return { page, errors, close, loading: (Date.now() - start) / 1000 };
  } catch (e) {
    await close();
    throw e;
  }
}
