/**
 * Six views of a district on a single picture, and what they cost to draw: enough to judge a change without playing.
 */
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import sharp from "sharp";
import { openGame } from "./game-page.ts";
import { findZone } from "./zone/zone-index.ts";

const { values } = parseArgs({ options: { zone: { type: "string" } } });
const id = findZone("public/zones", values.zone);
const { roads, origin, bounds } = JSON.parse(readFileSync(`public/zones/${id}/zone.json`, "utf8")) as {
  roads: { name: string | null; pts: [number, number][] }[];
  origin: { x: number; y: number };
  bounds: { xmin: number; ymin: number; xmax: number; ymax: number };
};
const VIEW = { width: 640, height: 360 };
/** What a view may cost: beyond this, a phone struggles. */
const BUDGET = { calls: 900, triangles: 6e6 };

/** A spot in each of the longest streets, away from the edge of the district. */
function spots() {
  const inside = ([x, y]: [number, number]) => x > bounds.xmin + 25 && x < bounds.xmax - 25 && y > bounds.ymin + 25 && y < bounds.ymax - 25;
  const streets = new Map<string, [number, number][]>();
  for (const r of roads) if (r.name) streets.set(r.name, [...(streets.get(r.name) ?? []), ...r.pts.filter(inside)]);
  return [...streets.values()]
    .filter((p) => p.length)
    .sort((a, b) => b.length - a.length)
    .slice(0, 4)
    .map((p) => p[Math.floor(p.length / 2)])
    .map(([x, y]): [number, number] => [x - origin.x, origin.y - y]);
}

const { page, errors, loading, close } = await openGame(id, VIEW);
try {
  await page.addStyleTag({ content: ".scene > *:not(canvas.view3d) { display: none }" });

  const [a, b = a, c = a, d = b] = spots();
  const views = [
    { name: "sky", time: "day", at: null },
    { name: "street 1", time: "day", at: a },
    { name: "street 2", time: "day", at: b },
    { name: "street 3", time: "golden", at: c },
    { name: "street 4", time: "morning", at: d },
    { name: "street 1", time: "night", at: a },
  ];
  const pictures: Buffer[] = [];
  for (const view of views) {
    const cost = await page.evaluate(async ({ time, at }) => {
      // biome-ignore lint/suspicious/noExplicitAny: the session is only exposed to tests
      const game = (window as any).lafrance3d;
      game.paused = true;
      game.pass(at ? "bike" : "flyover", false);
      if (at) game.goTo(at);
      await game.setTimeOfDay(time);
      for (let i = 0; i < 20; i++) game.advance(1 / 30);
      game.image.cut();
      const { info } = game.renderer;
      for (let i = 0; i < 6; i++) {
        info.autoReset = false;
        info.reset();
        game.draw();
      }
      return { calls: info.render.calls as number, triangles: info.render.triangles as number };
    }, view);
    pictures.push(await page.screenshot({ timeout: 120_000 }));
    const over = cost.calls > BUDGET.calls || cost.triangles > BUDGET.triangles ? "  OVER BUDGET" : "";
    console.log(`${view.name.padEnd(9)} ${view.time.padEnd(8)} ${cost.calls} draw calls, ${(cost.triangles / 1e6).toFixed(2)} M triangles${over}`);
  }
  const output = path.resolve("cache/look", `${id.split("/").slice(1).join("-")}.jpg`);
  mkdirSync(path.dirname(output), { recursive: true });
  await sharp({ create: { width: VIEW.width * 3, height: VIEW.height * 2, channels: 3, background: "#000" } })
    .composite(pictures.map((input, i) => ({ input, left: (i % 3) * VIEW.width, top: Math.floor(i / 3) * VIEW.height })))
    .jpeg({ quality: 82 })
    .toFile(output);
  console.log(`loaded in ${loading.toFixed(1)} s, budget ${BUDGET.calls} calls and ${BUDGET.triangles / 1e6} M triangles\n${output}`);
} finally {
  await close();
}
if (errors.length) {
  console.error([...new Set(errors)].slice(0, 5).join("\n"));
  process.exitCode = 1;
}
