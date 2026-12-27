import type { Page } from "playwright-core";

export interface RoadDefect {
  what: "blocked" | "step" | "map disagrees";
  x: number;
  z: number;
  street: string | null;
}
/** Follows the axis of every street, one meter at a time, and looks for a way through on its whole width. */
export const cross = (page: Page): Promise<RoadDefect[]> =>
  page.evaluate(() => {
    // biome-ignore lint/suspicious/noExplicitAny: the session is only exposed to tests
    const game = (window as any).lafrance3d;
    game.paused = true;
    const { scenery, zone } = game;
    const { city, walls } = scenery;
    const { x0, z0, x1, z1 } = zone.frame;
    const CAR = 0.95;
    const STEP = 0.2;
    const defects: RoadDefect[] = [];
    let last: { what: string; x: number; z: number; street: string | null } | null = null;
    /** One defect is told once, however long it is. */
    const note = (what: RoadDefect["what"], x: number, z: number, street: string | null) => {
      if (last?.what === what && last.street === street && Math.hypot(last.x - x, last.z - z) < 12) Object.assign(last, { x, z });
      else if (!defects.some((d) => d.what === what && Math.hypot(d.x - x, d.z - z) < 12))
        defects.push({ what, x: Math.round(x), z: Math.round(z), street });
      last = { what, x, z, street };
    };
    for (const road of zone.roads) {
      if (/Sentier|Escalier|Chemin|empierr/.test(road.nature) || (road.level ?? 0) !== 0) continue;
      const pts = road.pts as [number, number][];
      let before: { y: number } | null = null;
      for (let i = 1; i < pts.length; i++) {
        const [[ax, az], [bx, bz]] = [pts[i - 1], pts[i]];
        const length = Math.hypot(bx - ax, bz - az);
        const [ux, uz] = [(bx - ax) / (length || 1), (bz - az) / (length || 1)];
        for (let d = 0; d < length; d++) {
          const [x, z] = [ax + ux * d, az + uz * d];
          if (x < x0 + 5 || x > x1 - 5 || z < z0 + 5 || z > z1 - 5) {
            before = null;
            continue;
          }
          const half = Math.max(0, (road.width ?? 4) / 2 - CAR);
          let free = false;
          let drawn = false;
          for (let k = -4; k <= 4; k++) {
            const [px, pz] = [x - (uz * half * k) / 4, z + (ux * half * k) / 4];
            walls.y = scenery.ground(px, pz);
            drawn ||= city.road(px, pz) > 0.5;
            free ||= !walls.pushOut({ x: px, z: pz }, CAR).hit;
          }
          const beside = () => [-6, -4.5, -3, 3, 4.5, 6].some((w) => city.road(x - uz * w, z + ux * w) > 0.5);
          if (!drawn && !beside()) note("map disagrees", x, z, road.name);
          if (drawn && !free) note("blocked", x, z, road.name);
          const y = scenery.ground(x, z);
          if (before && drawn && Math.abs(y - before.y) > STEP) note("step", x, z, road.name);
          before = { y };
        }
      }
    }
    return defects;
  });

export interface Sunk {
  building: number;
  depth: number;
  x: number;
  z: number;
}
/** Street fronts whose foot is lower than the ground in front of them: their doors disappear into the sidewalk. The deepest point of each building. */
export const sunkFronts = (page: Page, panels: number[][]): Promise<Sunk[]> =>
  page.evaluate((panels) => {
    // biome-ignore lint/suspicious/noExplicitAny: the session is only exposed to tests
    const { scenery, zone } = (window as any).lafrance3d;
    const { x0, z0, x1, z1 } = zone.frame;
    const DOOR = 0.4;
    const worst = new Map<number, Sunk>();
    for (const [building, ax, az, bx, bz, foot] of panels.map((p) => p.map((v, i) => (i ? v / 100 : v)))) {
      const length = Math.hypot(bx - ax, bz - az);
      if (length < 1.5) continue;
      const [nx, nz] = [-(bz - az) / length, (bx - ax) / length];
      for (const t of [0.2, 0.5, 0.8])
        for (const side of [1, -1]) {
          const at = (d: number): [number, number] => [ax + (bx - ax) * t + nx * side * d, az + (bz - az) * t + nz * side * d];
          const [x, z] = at(0.7);
          if (x < x0 || x > x1 || z < z0 || z > z1) continue;
          if (![3, 5, 7].some((d) => scenery.city.road(...at(d)) > 0.5) || !scenery.city.isFree(x, z)) continue;
          const depth = scenery.ground(x, z) - foot;
          if (depth > DOOR && depth > (worst.get(building)?.depth ?? 0)) worst.set(building, { building, depth, x: Math.round(x), z: Math.round(z) });
        }
    }
    return [...worst.values()].sort((a, b) => b.depth - a.depth);
  }, panels);

export function summary(defects: RoadDefect[]) {
  if (!defects.length) return "every street can be driven.";
  // A square rebuilt since the map was drawn has no road where the map still shows one: a recent photo decides.
  const kinds = [...new Set(defects.map((d) => d.what))];
  return kinds
    .map((k) => {
      const here = defects.filter((d) => d.what === k);
      return `${k.padEnd(13)} ${here.length}: ${here
        .slice(0, 6)
        .map((d) => `${d.x},${d.z} ${d.street ?? ""}`.trim())
        .join("; ")}${here.length > 6 ? "; ..." : ""}`;
    })
    .join("\n");
}
