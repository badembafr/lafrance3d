/**
 * npm run inspect -- --zone <id>
 * Walks through a district like a tester would and lists what makes no sense, with coordinates: furniture on the road, bridges that cannot be crossed,
 * drops without a wall, cars that overlap, people on the tracks. Every bug found by a player should end up as one more detector here: see docs/lessons.md.
 */
import { parseArgs } from "node:util";
import { openGame } from "./game-page.ts";
import { findZone } from "./zone/zone-index.ts";

const { values } = parseArgs({ options: { zone: { type: "string" }, seconds: { type: "string", default: "90" } } });
const id = findZone("public/zones", values.zone);
const game = await openGame(id, { width: 320, height: 180 }, undefined, false);

interface Finding {
  what: string;
  where: string[];
}
try {
  const findings = await game.page.evaluate(async (seconds): Promise<Finding[]> => {
    // biome-ignore lint/suspicious/noExplicitAny: the session is only exposed to tests
    const g = (window as any).lafrance3d;
    g.paused = true;
    const { city, street, tracks, walls, ground } = g.scenery;
    const { x0, z0, x1, z1 } = g.zone.frame;
    const found = new Map<string, Set<string>>();
    const note = (what: string, x: number, z: number) =>
      void (found.get(what) ?? found.set(what, new Set()).get(what)!).add(`${x.toFixed(0)},${z.toFixed(0)}`);
    const within = (x: number, z: number) => x > x0 + 4 && x < x1 - 4 && z > z0 + 4 && z < z1 - 4;
    const parked = (x: number, z: number) => city.cars.some((c: number[]) => Math.hypot(c[0] - x, c[1] - z) < 2.9);
    const onTrack = (x: number, z: number, r: number) =>
      tracks.lines.some((l: { chainage: (p: number[]) => { d: number } }) => l.chainage([x, z]).d < r);

    // Street furniture on the carriageway.
    const matrix = g.camera.matrix.clone();
    // biome-ignore lint/suspicious/noExplicitAny: three.js objects seen from a test
    street.group.traverse((o: any) => {
      if (!o.isInstancedMesh) return;
      o.geometry.computeBoundingBox();
      if (o.geometry.boundingBox.min.y > 0.6) return; // hangs above the street
      for (let i = 0; i < o.count; i++) {
        o.getMatrixAt(i, matrix);
        const e = matrix.elements;
        if (Math.hypot(e[0], e[2]) > 0.1 && within(e[12], e[14]) && city.road(e[12], e[14]) > 0.55 && !parked(e[12], e[14]))
          note("furniture on the road", e[12], e[14]);
      }
    });

    // Tram masts belong to another group, and are the ones that stand closest to the traffic.
    const crossings = g.zone.osm.filter(
      (o: { pts: number[][]; tags: Record<string, string> }) => o.pts.length === 1 && /crossing/.test(`${o.tags.highway} ${o.tags.railway}`),
    );
    for (const [x, z] of tracks.posts as number[][]) {
      if (!within(x, z)) continue;
      if ([0, 1, 2, 3, 4, 5, 6, 7].some((k) => city.road(x + Math.cos(k) * 0.25, z + Math.sin(k) * 0.25) > 0.55)) note("tram mast on the road", x, z);
      if (crossings.some((o: { pts: number[][] }) => Math.hypot(o.pts[0][0] - x, o.pts[0][1] - z) < 2)) note("tram mast on a crossing", x, z);
    }

    // Each road sign, read again as a driver would.
    for (const { p, n, why } of street.badSigns() as { p: number[]; n: string; why: string }[]) note(`sign ${n}: ${why}`, p[0], p[1]);

    // Bridges and staircases: someone walks along each of them, both ways.
    const cross = (a: number[], b: number[]) => {
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const u = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
      const p = { x: a[0], z: a[1] };
      let y = 99;
      for (let i = 0; i < length * 20; i++) {
        walls.y = city.localFrame.y = y;
        p.x += u[0] * 0.1;
        p.z += u[1] * 0.1;
        const q = walls.pushOut(p, 0.3);
        p.x += q.x;
        p.z += q.z;
        y = ground(p.x, p.z);
        if ((p.x - a[0]) * u[0] + (p.z - a[1]) * u[1] > length - 0.5) return true;
      }
      return false;
    };
    const middle = (p: number[], q: number[]) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    for (const { quad } of city.stairs as { quad: number[][] }[]) {
      const [start, end] = [middle(quad[0], quad[1]), middle(quad[2], quad[3])];
      if (!cross(start, end) || !cross(end, start)) note("stairs that cannot be climbed", start[0], start[1]);
    }

    // Drops that nothing closes: a wall, a railing or a ramp is missing. The edge of a quay is open, as in every port.
    walls.y = city.localFrame.y = 99;
    const wet = (x: number, z: number) =>
      [0, 1, 2, 3, 4].some((k) => city.waterway.levelAt([x + (k ? Math.cos(k * 1.57) * 2 : 0), z + (k ? Math.sin(k * 1.57) * 2 : 0)]) !== null);
    // The ground jumps freely under a house: nobody goes there.
    const houses = (g.zone.buildings as { polys: number[][][][] }[]).flatMap((b) => b.polys.map((rings) => rings[0]));
    const indoors = (x: number, z: number) =>
      houses.some((ring) => {
        let inside = false;
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
          const [[ax, az], [bx, bz]] = [ring[i], ring[j]];
          if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
        }
        return inside;
      });
    for (let x = x0 + 4; x < x1 - 4; x += 1.5)
      for (let z = z0 + 4; z < z1 - 4; z += 1.5)
        for (const [dx, dz] of [
          [1.5, 0],
          [0, 1.5],
        ])
          if (
            Math.abs(ground(x, z) - ground(x + dx, z + dz)) > 1.3 &&
            city.isFree(x, z) &&
            city.isFree(x + dx, z + dz) &&
            walls.isFree([x, z], [x + dx, z + dz]) &&
            !wet(x, z) &&
            !wet(x + dx, z + dz) &&
            !indoors(x, z)
          )
            note("open drop", 6 * Math.round(x / 6), 6 * Math.round(z / 6));

    // Street life, for a while.
    const deep = (a: Body, b: Body) => {
      const [c, s] = [Math.cos(b.heading), Math.sin(b.heading)];
      const [ca, sa] = [Math.cos(a.heading), Math.sin(a.heading)];
      for (let i = -1; i <= 1; i += 0.25)
        for (const j of [-1, 0, 1]) {
          const [x, z] = [a.x + ca * i * a.half - sa * j * a.wide - b.x, a.z + sa * i * a.half + ca * j * a.wide - b.z];
          if (Math.abs(x * c + z * s) < b.half - 0.05 && Math.abs(z * c - x * s) < b.wide - 0.05) return true;
        }
      return false;
    };
    interface Body {
      x: number;
      z: number;
      heading: number;
      half: number;
      wide: number;
    }
    for (let i = 0; i < seconds * 30; i++) {
      g.advance(1 / 30);
      if (i < 90 || i % 15) continue;
      const bodies: Body[] = [...g.traffic.vehicles()];
      const cars = g.traffic.cars.length;
      for (let a = 0; a < cars; a++)
        for (let b = a + 1; b < bodies.length; b++)
          if (deep(bodies[a], bodies[b]) || deep(bodies[b], bodies[a])) note("cars that overlap", bodies[a].x, bodies[a].z);
      for (const { stuck, object } of g.traffic.cars) if (stuck > 10.5) note("car stuck for good", object.position.x, object.position.z);
      for (const w of g.crowd.walkers) {
        const { x, z } = w.human.group.position;
        // On a crossing, people look both ways and pass over the rails, as in the real street.
        if (!w.passage?.road && onTrack(x, z, 1.4)) note("person on the tram track", x, z);
        if (!w.passage?.road && city.road(x, z) > 0.9) note("person on the road", x, z);
      }
    }
    return [...found].map(([what, where]) => ({ what, where: [...where] }));
  }, Number(values.seconds));
  if (!findings.length) console.log(`${id}: nothing wrong found.`);
  for (const { what, where } of findings)
    console.log(
      `${what.padEnd(30)} ${where.length} place${where.length > 1 ? "s" : ""}: ${where.slice(0, 6).join("  ")}${where.length > 6 ? "  ..." : ""}`,
    );
  if (game.errors.length) console.error([...new Set(game.errors)].slice(0, 3).join("\n"));
  process.exitCode = findings.length ? 1 : 0;
} finally {
  await game.close();
}
