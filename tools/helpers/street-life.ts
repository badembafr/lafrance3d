import type { Page } from "playwright-core";

export interface StreetLife {
  /** Seconds watched, and how many people and cars were there. */
  watched: number;
  people: number;
  /** Farthest anyone went from the path they follow, in meters, and people farther than 4 m, on average. */
  farthest: number;
  strays: number;
  /** People seen on the tram tracks away from any crossing, in person-seconds. */
  onTracks: number;
  /** Cars stopped for more than 20 s without a red light: a traffic jam that nothing ends, most of the time. */
  stopped: { x: number; z: number; seconds: number }[];
  /** Cars that went somewhere else in one step while the player could see them. */
  vanished: { x: number; z: number }[];
  /** Largest crowd within 2.5 m. */
  packed: number;
}

/** Lets the street live, with the player's car left across a sidewalk, and tells what no real street would show. `keep`: tries a limit to how far people may step aside, in meters. */
export const streetLife = (page: Page, minutes = 3, keep = 0): Promise<StreetLife> =>
  page.evaluate(
    ({ minutes, keep }) => {
      // biome-ignore lint/suspicious/noExplicitAny: the session is only exposed to tests
      const game = (window as any).lafrance3d;
      game.paused = true;
      const { scenery, crowd, traffic, driver } = game;
      const { lines } = scenery.tram;
      // biome-ignore lint/suspicious/noExplicitAny: the session is only exposed to tests
      type Any = any;
      const lead = (m: Any) => m.follow ?? m;
      const at = (m: Any) => m.human.group.position;
      if (keep) {
        const { dodge } = Object.getPrototypeOf(crowd);
        crowd.dodge = (m: Any, dt: number) => {
          const halt = dodge.call(crowd, m, dt);
          m.side = Math.max(-keep, Math.min(keep, m.side));
          return halt;
        };
      }
      game.pass("car", false);
      const path = crowd.walkers.find((m: Any) => !m.follow && !m.passage && m.line.L > 40)?.line ?? crowd.walkers[0].line;
      const spot = path.en(path.L / 2);
      Object.assign(driver, { x: spot.x, z: spot.z, y: scenery.ground(spot.x, spot.z), heading: spot.heading + 1.4, v: 0 });
      const dt = 1 / 20;
      const still = new Map<Any, number>();
      const stopped = new Map<Any, { x: number; z: number; seconds: number }>();
      const vanished: { x: number; z: number }[] = [];
      const was = new Map<Any, Any>();
      const seen = { farthest: 0, strays: 0, onTracks: 0, packed: 0 };
      let looks = 0;
      for (let i = 0; i < (minutes * 60) / dt; i++) {
        game.advance(dt);
        for (const v of traffic.cars) {
          const { position } = v.object;
          const before = was.get(v);
          if (before && before.distanceTo(position) > 4 && !traffic.unseen(before, game.camera.position))
            vanished.push({ x: Math.round(before.x), z: Math.round(before.z) });
          was.set(v, position.clone());
          const s = v.v < 0.2 && traffic.redLight(v, game.time) > 20 ? (still.get(v) ?? 0) + dt : 0;
          still.set(v, s);
          if (s > 20 && s > (stopped.get(v)?.seconds ?? 0))
            stopped.set(v, { x: Math.round(v.object.position.x), z: Math.round(v.object.position.z), seconds: Math.round(s) });
        }
        game.look();
        if (i % 20) continue;
        looks++;
        for (const m of crowd.walkers) {
          const { x, z } = at(m);
          const far = Math.abs(lead(m).side);
          seen.farthest = Math.max(seen.farthest, far);
          if (far > 4) seen.strays++;
          if (!lead(m).passage && lines.some((l: Any) => l.chainage([x, z]).d < 1.4)) seen.onTracks++;
          seen.packed = Math.max(seen.packed, crowd.walkers.filter((o: Any) => Math.hypot(at(o).x - x, at(o).z - z) < 2.5).length);
        }
      }
      return {
        watched: minutes * 60,
        people: crowd.walkers.length,
        ...seen,
        farthest: Math.round(seen.farthest * 10) / 10,
        strays: Math.round((seen.strays / looks) * 10) / 10,
        stopped: [...stopped.values()].sort((a, b) => b.seconds - a.seconds),
        vanished,
      };
    },
    { minutes, keep },
  );
