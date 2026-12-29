/**
 * npm run closures -- --zone <id> [--sheet] [--write]
 * Asks every wall and every gate what it is for, as a player would. A wall closes something, or holds the ground: one that you walk around in ten steps is an error
 * of the laser, or a wall that nobody finished. A gate leads somewhere, nothing stands in front of it, and nobody walks around it.
 * `--sheet` shows each of them on the sharpest aerial photo: judge the ground there, and correct `structures.json`.
 * `--write` adds the walls of the laser to its `notWalls`: containers, awnings, trucks and edges of roofs, 23 times out of 24. `npm run restyle` then applies them.
 * A gate that one walks around is never taken away: what misses beside it is a fence, and that is what you add.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { openGame } from "../game-page.ts";
import type { P } from "../zone/geo.ts";
import { openDistrict } from "./district.ts";
import { sheet } from "./sheet.ts";

export interface Useless {
  what: string;
  a: P;
  b: P;
  more: string;
}

/** Everything is walked on a grid, with the gates shut and without the posts, which close nothing. */
export const useless = (page: Awaited<ReturnType<typeof openGame>>["page"]): Promise<Useless[]> =>
  page.evaluate(() => {
    type V = [number, number];
    // biome-ignore lint/suspicious/noExplicitAny: the session is only exposed to tests
    const game = (window as any).lafrance3d;
    game.paused = true;
    const { scenery, zone } = game;
    const { city, walls, gates } = scenery;
    const ground = scenery.ground as (x: number, z: number) => number;
    const { x0, z0, x1, z1 } = zone.frame;
    const CELL = 0.4;
    const [W, H] = [Math.ceil((x1 - x0) / CELL), Math.ceil((z1 - z0) / CELL)];
    const posts: [number, number, number][] = [...new Set<[number, number, number]>([...walls.discs.values()].flat())];
    const [discs, leaves] = [walls.discs, walls.leaves];
    walls.discs = new Map();
    walls.leaves = new Map();
    const free = new Uint8Array(W * H);
    for (let j = 0; j < H; j++)
      for (let i = 0; i < W; i++) {
        const p = { x: x0 + (i + 0.5) * CELL, z: z0 + (j + 0.5) * CELL };
        free[j * W + i] = walls.pushOut(p, 0.24).hit ? 0 : 1;
      }
    walls.discs = discs;
    walls.leaves = leaves;
    const cell = ([x, z]: V) => {
      const [i, j] = [Math.floor((x - x0) / CELL), Math.floor((z - z0) / CELL)];
      return i < 0 || j < 0 || i >= W || j >= H ? -1 : j * W + i;
    };
    /** Closest free cell on this side of a wall, up to 1.6 m from it. */
    const beside = (p: V, n: V): number => {
      for (const d of [0.6, 0.9, 1.2, 1.6]) {
        const c = cell([p[0] + n[0] * d, p[1] + n[1] * d]);
        if (c >= 0 && free[c]) return c;
      }
      return -1;
    };
    const seen = new Int32Array(W * H);
    let turn = 0;
    /** Meters to walk from one cell to another, Infinity beyond `reach`. Without a goal, square meters that one can reach. */
    const walk = (from: number, goal: number, reach: number) => {
      turn++;
      let edge = [from];
      seen[from] = turn;
      let area = 1;
      for (let step = 0; edge.length && step * CELL < reach; step++) {
        const next: number[] = [];
        for (const c of edge) {
          if (c === goal) return step * CELL * 0.9;
          const i = c % W;
          for (const [d, ok] of [
            [-1, i > 0],
            [1, i < W - 1],
            [-W, c >= W],
            [W, c < W * (H - 1)],
          ] as [number, boolean][])
            if (ok && free[c + d] && seen[c + d] !== turn) {
              seen[c + d] = turn;
              area++;
              next.push(c + d);
            }
        }
        edge = next;
      }
      return goal < 0 ? area * CELL * CELL : Number.POSITIVE_INFINITY;
    };
    const round = (v: number) => Math.round(v * 100) / 100;
    const found: { what: string; a: V; b: V; more: string }[] = [];

    // Walls: those of the laser, then those of the surveys, joined end to end.
    const pieces: { a: V; b: V; laser: boolean }[] = [
      ...(city.lowWalls as number[][]).filter((w) => w[4] > 0.45).map((w) => ({ a: [w[0], w[1]] as V, b: [w[2], w[3]] as V, laser: true })),
      ...((city.structures?.obstacles ?? []) as [V, V][]).map(([a, b]) => ({ a, b, laser: false })),
    ].filter(({ a, b }) => Math.hypot(b[0] - a[0], b[1] - a[1]) > 0.3);
    const chain = pieces.map((_, i) => i);
    const root = (i: number): number => (chain[i] === i ? i : root(chain[i]));
    const touch = (p: V, q: V) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.5;
    for (let i = 0; i < pieces.length; i++)
      for (let k = 0; k < i; k++) {
        const [p, q] = [pieces[i], pieces[k]];
        if (touch(p.a, q.a) || touch(p.a, q.b) || touch(p.b, q.a) || touch(p.b, q.b)) chain[root(i)] = root(k);
      }
    const groups = new Map<number, typeof pieces>();
    pieces.forEach((p, i) => {
      const r = root(i);
      (groups.get(r) ?? groups.set(r, []).get(r)!).push(p);
    });
    for (const group of groups.values()) {
      const length = group.reduce((s, { a, b }) => s + Math.hypot(b[0] - a[0], b[1] - a[1]), 0);
      let [longest, tried, holds] = [0, 0, false];
      for (const { a, b } of group) {
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const u: V = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
        const n = Math.max(1, Math.round(l / 1.5));
        for (let k = 0; k < n; k++) {
          const s = ((k + 0.5) * l) / n;
          const p: V = [a[0] + u[0] * s, a[1] + u[1] * s];
          const [left, right] = [beside(p, [-u[1], u[0]]), beside(p, [u[1], -u[0]])];
          if (left < 0 || right < 0) continue;
          tried++;
          if (Math.abs(ground(p[0] - u[1], p[1] + u[0]) - ground(p[0] + u[1], p[1] - u[0])) > 0.35) holds = true;
          longest = Math.max(longest, walk(left, right, 45));
        }
      }
      if (holds || !tried || longest > length + 5) continue;
      const long = group.reduce((p, q) => (Math.hypot(q.b[0] - q.a[0], q.b[1] - q.a[1]) > Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1]) ? q : p));
      found.push({
        what: group.some((g) => g.laser) ? "wall of the laser that closes nothing" : "wall of the survey that closes nothing",
        a: long.a.map(round) as V,
        b: long.b.map(round) as V,
        more: `${round(length)} m long, one walks around it in ${Math.round(longest)} m`,
      });
    }

    // Gates.
    for (const { a, b, wide, name } of gates.states as { a: V; b: V; wide: number; name?: string }[]) {
      const note = (what: string, more: string) =>
        found.push({ what, a: a.map(round) as V, b: b.map(round) as V, more: `${more}${name ? `, ${name.slice(0, 60)}` : ""}` });
      const u: V = [(b[0] - a[0]) / wide, (b[1] - a[1]) / wide];
      const m: V = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const [left, right] = [beside(m, [-u[1], u[0]]), beside(m, [u[1], -u[0]])];
      const depth = wide > 2.2 ? 4 : 1.4;
      for (const [x, z, r] of posts) {
        const [along, across] = [(x - a[0]) * u[0] + (z - a[1]) * u[1], -(x - a[0]) * u[1] + (z - a[1]) * u[0]];
        if (along > 0.15 - r && along < wide - 0.15 + r && Math.abs(across) < depth + r)
          note("something stands in front of a gate", `at ${round(x)},${round(z)}`);
      }
      if (left < 0 || right < 0) {
        note("gate against a wall", "no room on one side");
        continue;
      }
      const around = walk(left, right, 45);
      if (around < 45) note("gate that one walks around", `in ${Math.round(around)} m`);
      const room = Math.min(walk(left, -1, 60), walk(right, -1, 60));
      if (room < 14) note("gate that leads nowhere", `${Math.round(room)} square meters behind`);
    }
    return found;
  });

const { values } = parseArgs({
  options: { zone: { type: "string" }, sheet: { type: "boolean", default: false }, write: { type: "boolean", default: false } },
});
if (process.argv[1]?.endsWith("closures.ts")) {
  const { id, zone } = openDistrict(values.zone);
  const { page, close } = await openGame(id, { width: 480, height: 300 }, undefined, false);
  const found = await useless(page);
  await close();
  found.forEach((f, i) => {
    console.log(`${i + 1}. ${f.what}: ${f.a.join(",")} to ${f.b.join(",")}, ${f.more}`);
  });
  if (!found.length) console.log("every wall closes something, every gate leads somewhere");
  const file = `zones/${id}/structures.json`;
  const wrong = found.filter((f) => f.what.startsWith("wall of the laser")).map(({ a, b }) => [...a, ...b]);
  if (values.write && wrong.length) {
    const survey = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
    survey.notWalls = [...(survey.notWalls ?? []), ...wrong];
    writeFileSync(file, `${JSON.stringify(survey, null, 2)}\n`);
    console.log(`${file}: ${wrong.length} walls taken away. Now: npm run restyle -- --zone ${id}`);
  }
  if (values.sheet)
    for (let i = 0; i < found.length; i += 24)
      console.log(
        await sheet(
          found.slice(i, i + 24).map(({ a, b, what }) => ({
            at: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as P,
            name: what.split(" ").slice(0, 4).join(" "),
            line: [a, b] as [P, P],
          })),
          zone.origin,
          `cache/closures/${id.split("/").pop()}-${i / 24 + 1}.jpg`,
        ),
      );
}
