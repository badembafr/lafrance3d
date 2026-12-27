import type { Page } from "playwright-core";

export interface Nonsense {
  what: string;
  x: number;
  z: number;
  more?: string;
}
type P = [number, number];
interface P3 {
  x: number;
  y: number;
  z: number;
}

/**
 * Looks at the scene as it is really drawn: what floats, what is buried or over the water, who sits on nothing, crowds packed together, twins side by side.
 * `hide` moves things on purpose first, for the trial: the places it returns must all be found.
 */
export const nonsense = (page: Page, water: P[][][], hide = 0): Promise<{ found: Nonsense[]; hidden: Nonsense[] }> =>
  page.evaluate(
    ({ water, hide }) => {
      // biome-ignore lint/suspicious/noExplicitAny: the session is only exposed to tests
      const game = (window as any).lafrance3d;
      game.paused = true;
      const { scenery, scene, crowd, zone } = game;
      const { city, street } = scenery;
      const ground = scenery.ground as (x: number, z: number) => number;
      const { x0, z0, x1, z1 } = zone.frame;
      scene.updateMatrixWorld(true);
      const round = (v: number) => Math.round(v * 10) / 10;
      const found: Nonsense[] = [];
      const hidden: Nonsense[] = [];
      const note = (what: string, x: number, z: number, more?: string) => found.push({ what, x: round(x), z: round(z), more });
      const within = (x: number, z: number) => x > x0 + 4 && x < x1 - 4 && z > z0 + 4 && z < z1 - 4;
      const inside = (x: number, z: number, ring: P[]) => {
        let odd = false;
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
          const [[ax, az], [bx, bz]] = [ring[i], ring[j]];
          if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) odd = !odd;
        }
        return odd;
      };
      const wet = (x: number, z: number) => water.some((rings) => rings.filter((r) => inside(x, z, r)).length % 2 === 1);

      interface Thing {
        kind: "seat" | "object" | "standing";
        x: number;
        z: number;
        /** Height where something must be found just below. */
        y: number;
        name: string;
        /** As deep as an awning, not as a letter box. */
        wide?: boolean;
        best: number;
        // biome-ignore lint/suspicious/noExplicitAny: three.js objects seen from a test
        self: any;
      }
      const things: Thing[] = [];
      // biome-ignore lint/suspicious/noExplicitAny: three.js objects seen from a test
      const people: { frozen: { mesh: any; name: string }; x: number; z: number }[] = crowd.frozen;
      const spots = scenery.spots as { x: number; y: number; z: number; a: string; seat?: number }[];
      let seed = 7;
      const random = () => {
        seed = (seed * 16807) % 2147483647;
        return seed / 2147483647;
      };
      spots.forEach((s, i) => {
        const m = people[i].frozen.mesh;
        const seated = s.a.startsWith("seated");
        let [x, z] = [m.position.x, m.position.z];
        if (seated && hidden.length < hide && random() < 0.5) {
          m.position.x = x += 2.5;
          m.updateMatrixWorld(true);
          hidden.push({ what: "seat", x: round(x), z: round(z) });
        }
        things.push({
          kind: seated ? "seat" : "standing",
          x,
          z,
          y: m.position.y + (seated ? (s.seat ?? 0.45) : 0),
          name: s.a,
          best: Number.NEGATIVE_INFINITY,
          self: m,
        });
      });
      const matrix = game.camera.matrix.clone();
      // biome-ignore lint/suspicious/noExplicitAny: three.js objects seen from a test
      const instanced: any[] = [];
      // biome-ignore lint/suspicious/noExplicitAny: three.js objects seen from a test
      for (const root of [street.group, city.group]) root.traverse((o: any) => o.isInstancedMesh && !instanced.includes(o) && instanced.push(o));
      const furniture = (o: { geometry: { boundingBox: { min: P3; max: P3 } } }) => {
        const { min, max } = o.geometry.boundingBox;
        const [w, h, d] = [max.x - min.x, max.y - min.y, max.z - min.z];
        // Wide or low things (slabs, grass), flat plates (signs) and what hangs above the street are not furniture.
        return min.y <= 0.6 && h >= 0.15 && w <= 6 && d <= 6 && Math.min(w, d) >= 0.02;
      };
      for (const o of instanced) o.geometry.computeBoundingBox();
      for (
        let i = 0,
          standing = instanced.filter(
            (o) => furniture(o) && o.geometry.boundingBox.min.y > -0.1 && o.geometry.boundingBox.min.y < 0.1 && o.geometry.boundingBox.max.y < 3,
          );
        i < hide;
        i++
      ) {
        const o = standing[Math.floor(random() * standing.length)];
        o.getMatrixAt(Math.floor(random() * o.count), matrix);
        const [x, z] = [matrix.elements[12], matrix.elements[14]];
        if (!within(x, z)) continue;
        for (const part of instanced)
          for (let k = 0; k < part.count; k++) {
            part.getMatrixAt(k, matrix);
            if (Math.hypot(matrix.elements[12] - x, matrix.elements[14] - z) > 0.1) continue;
            matrix.elements[13] += 0.8;
            part.setMatrixAt(k, matrix);
          }
        hidden.push({ what: "object", x: round(x), z: round(z) });
      }
      for (const o of instanced) {
        if (!furniture(o)) continue;
        const { min, max } = o.geometry.boundingBox;
        const wide = Math.min(max.x - min.x, max.z - min.z) > 0.8;
        for (let i = 0; i < o.count; i++) {
          o.getMatrixAt(i, matrix);
          matrix.premultiply(o.matrixWorld);
          const e = matrix.elements;
          const size = Math.hypot(e[4], e[5], e[6]);
          if (size < 0.01 || !within(e[12], e[14])) continue;
          const y = e[13] + min.y * size;
          things.push({
            kind: "object",
            x: e[12],
            z: e[14],
            y,
            name: `${o.name || o.parent?.name || "?"}`,
            wide,
            best: Number.NEGATIVE_INFINITY,
            self: o,
          });
        }
      }
      // Whoever or whatever does not touch the ground needs something drawn just below.
      const doubtful = things.filter((t) => {
        const g = ground(t.x, t.z);
        if (t.kind !== "seat" && wet(t.x, t.z) && city.isFree(t.x, t.z)) return true;
        return t.kind === "seat" || t.y - g > 0.3;
      });
      const cells = new Map<string, Thing[]>();
      for (const t of doubtful)
        for (let i = -1; i <= 1; i++)
          for (let j = -1; j <= 1; j++) {
            const k = `${Math.floor(t.x / 4) + i},${Math.floor(t.z / 4) + j}`;
            (cells.get(k) ?? cells.set(k, []).get(k)!).push(t);
          }
      // biome-ignore lint/suspicious/noExplicitAny: three.js objects seen from a test
      const look = (geometry: any, e: number[], self: any, single = false) => {
        const p = geometry.attributes.position;
        if (!p) return;
        const index = geometry.index;
        const n = index ? index.count : p.count;
        const v = (k: number) => {
          const i = index ? index.getX(k) : k;
          const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
          return [e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]];
        };
        for (let k = 0; k + 2 < n; k += 3) {
          const a = v(k);
          const near = cells.get(`${Math.floor(a[0] / 4)},${Math.floor(a[2] / 4)}`);
          const [b, c] = [v(k + 1), v(k + 2)];
          const big = Math.abs(a[0] - b[0]) + Math.abs(a[2] - b[2]) + Math.abs(a[0] - c[0]) + Math.abs(a[2] - c[2]) > 4;
          for (const t of near ?? (big ? doubtful : [])) {
            if (t.self === self || (single && Math.hypot(e[12] - t.x, e[14] - t.z) < 0.1)) continue;
            for (const [ox, oz] of [
              [0, 0],
              [0.18, 0],
              [-0.18, 0],
              [0, 0.18],
              [0, -0.18],
            ]) {
              const [x, z] = [t.x + ox, t.z + oz];
              const d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
              if (Math.abs(d) < 1e-9) continue;
              const u = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / d;
              const w = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / d;
              if (u < 0 || w < 0 || u + w > 1) continue;
              const y = u * a[1] + w * b[1] + (1 - u - w) * c[1];
              if (y < t.y + 0.15 && y > t.best) t.best = y;
            }
          }
        }
      };
      // biome-ignore lint/suspicious/noExplicitAny: three.js objects seen from a test
      scene.traverse((o: any) => {
        if (!o.isMesh || o.isSkinnedMesh || !o.visible || o.name === "frozen" || !o.geometry) return;
        if (/^(water|shadow|sky|horizon)/.test(o.name)) return;
        if (!o.isInstancedMesh) return look(o.geometry, o.matrixWorld.elements, o);
        o.geometry.computeBoundingSphere();
        for (let i = 0; i < o.count; i++) {
          o.getMatrixAt(i, matrix);
          matrix.premultiply(o.matrixWorld);
          const e = matrix.elements;
          if (cells.has(`${Math.floor(e[12] / 4)},${Math.floor(e[14] / 4)}`)) look(o.geometry, [...e], null, true);
        }
      });
      const onWall = (x: number, z: number) =>
        (city.panels as number[][]).some((panel) => {
          const [ax, az, bx, bz] = panel.slice(1, 5).map((v) => v / 100);
          const [dx, dz] = [bx - ax, bz - az];
          const k = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
          return Math.hypot(ax + dx * k - x, az + dz * k - z) < 1.5;
        });
      const foot = (t: Thing) =>
        things.some((o) => o !== t && o.kind === "object" && Math.hypot(o.x - t.x, o.z - t.z) < 0.1 && o.y - ground(o.x, o.z) < 0.15);
      for (const t of doubtful) {
        const gap = t.y - t.best;
        if (t.kind === "seat") {
          if (gap > 0.22) note("sitting on nothing", t.x, t.z, `${gap.toFixed(2)} m of air`);
        } else if (gap > 0.3 && !wet(t.x, t.z) && t.kind === "object" && onWall(t.x, t.z)) {
          // Hung on a wall, such as an awning: one must be able to walk under it.
          const above = t.y - ground(t.x, t.z);
          const parked = (city.cars as number[][]).some((c) => Math.hypot(c[0] - t.x, c[1] - t.z) < 2.9);
          if (above < 1.5 && t.wide && !parked) note("too low to walk under", t.x, t.z, `${above.toFixed(2)} m above the sidewalk`);
        } else if (gap > 0.4 && !(t.kind === "object" && foot(t)))
          note(wet(t.x, t.z) ? "over the water" : "floating", t.x, t.z, `${t.name}, ${gap.toFixed(2)} m`);
      }
      const all = people.map(({ frozen, x, z }) => ({ name: frozen.name, x, z }));
      const told = new Set<number>();
      all.forEach((a, i) => {
        if (told.has(i)) return;
        const near = all.map((b, j) => ({ ...b, j })).filter((b) => Math.hypot(a.x - b.x, a.z - b.z) < 3);
        if (near.length > 5) {
          for (const { j } of near) told.add(j);
          note("crowd packed together", a.x, a.z, `${near.length} people within 3 m`);
        }
        const twins = all.map((b, j) => ({ ...b, j })).filter((b) => b.name === a.name && Math.hypot(a.x - b.x, a.z - b.z) < 8);
        if (twins.length > 1 && twins[0].j === i) note("twins", a.x, a.z, `${twins.length} times ${a.name} within 8 m`);
      });
      return { found, hidden };
    },
    { water, hide },
  );
