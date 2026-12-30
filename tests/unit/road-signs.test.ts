import assert from "node:assert/strict";
import test from "node:test";
import type { Zone } from "../../src/data/zone.ts";
import { Obstacles } from "../../src/game/obstacles.ts";
import type { V2 } from "../../src/shared/coordinates.ts";
import { mastFeet } from "../../src/world/life/tracks.ts";
import { Line, streets } from "../../src/world/street/network.ts";
import { Placing } from "../../src/world/street/placing.ts";
import { buildRoadSigns, judge } from "../../src/world/street/road-signs.ts";

const frame = { x0: -100, z0: -100, x1: 100, z1: 100 };
interface Road {
  pts: V2[];
  name: string | null;
  direction?: string;
  nature?: string;
  width?: number;
}
/** A made-up district: its streets are drawn exactly as wide as the map says. */
function district(roads: Road[], osm: { pts: V2[]; tags: Record<string, string> }[] = [], stops: V2[] = []) {
  const zone = {
    frame,
    roads: roads.map((r) => ({ width: 6, nature: "Route à 1 chaussée", direction: "Double sens", level: 0, ...r })),
    osm,
    water: [],
  } as unknown as Zone;
  const network = streets(zone);
  const road = (x: number, z: number) =>
    network.some((s) =>
      s.pts.some((q, i) => {
        if (!i) return false;
        const [a, b] = [s.pts[i - 1], q];
        const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
        const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz)));
        return Math.hypot(a[0] + dx * t - x, a[1] + dz * t - z) < s.l / 2;
      }),
    )
      ? 1
      : 0;
  const placing = new Placing(frame, new Obstacles([], zone), road, [], network);
  const { mats } = buildRoadSigns(zone, network, placing, stops);
  return { mats, bad: judge(mats, network, placing, stops), kinds: mats.flatMap((m) => m.l.map((l) => l.n)), zone, road };
}
/** A boulevard along z = 0, and a one-way street that reaches it from the north. */
const BOULEVARD: Road[] = [
  { pts: [[-80, 0], [0, 0]], name: "Boulevard" },
  { pts: [[0, 0], [80, 0]], name: "Boulevard" },
  { pts: [[0, -80], [0, 0]], name: "Rue", direction: "Sens direct" },
]; // biome-ignore format: one street per line

test("no entry: at the mouth of the one-way street, on the right of whoever would come in the wrong way, facing them", () => {
  const { mats, bad } = district(BOULEVARD);
  const [sign] = mats.filter((m) => m.l.some((l) => l.n === "noEntry"));
  assert.ok(sign, "there is one");
  // Coming from the boulevard and heading north, one's right is to the east.
  assert.ok(sign.p[0] > 3 && sign.p[0] < 6, `${sign.p}`);
  assert.ok(sign.p[1] < -3.5 && sign.p[1] > -14, `${sign.p}`);
  assert.ok(Math.sin(sign.heading) > 0.99, "it faces the boulevard, to the south");
  assert.deepEqual(bad, []);
});

test("a boulevard that splits into two carriageways is not a junction: no sign in the middle of a block", () => {
  const { mats } = district([
    { pts: [[-80, 0], [0, 0]], name: "Boulevard" },
    { pts: [[0, 0], [20, -8], [80, -8]], name: "Boulevard", direction: "Sens inverse", nature: "Route à 2 chaussées" },
    { pts: [[0, 0], [20, 8], [80, 8]], name: "Boulevard", direction: "Sens direct", nature: "Route à 2 chaussées" },
  ]); // biome-ignore format: one street per line
  assert.equal(mats.length, 0);
});

test("stop: `direction` follows the lane of the map, even when our street is drawn the other way", () => {
  const lane = { pts: [[0, 0], [0, -7], [0, -80]] as V2[], tags: { highway: "residential" } }; // biome-ignore format: three points
  const stop = { pts: [[0, -7]] as V2[], tags: { highway: "stop", direction: "backward" } };
  const { mats, bad } = district(BOULEVARD, [lane, stop]);
  const [sign] = mats.filter((m) => m.l.some((l) => l.n === "stop"));
  // Whoever drives south toward the boulevard has their right to the west, and must see the front of the sign.
  assert.ok(sign.p[0] < -3 && Math.sin(sign.heading) < -0.99, JSON.stringify(sign));
  assert.deepEqual(bad, []);
});

test("nothing is planted in front of a bus shelter", () => {
  const { mats } = district(BOULEVARD, [], [[4.5, -8]]);
  for (const { p } of mats) assert.ok(Math.hypot(p[0] - 4.5, p[1] + 8) > 4, `${p}`);
});

test("the second reading finds a sign on the road, on the wrong side, or turned away", () => {
  const { zone, road } = district(BOULEVARD);
  const network = streets(zone);
  const placing = new Placing(frame, new Obstacles([], zone), road, [], network);
  const why = (p: V2, heading: number) => judge([{ p, y: 0, heading, l: [{ n: "v30", heading }] }], network, placing, []).map((b) => b.why);
  assert.ok(why([40, 1], Math.PI).includes("on the carriageway"));
  // Heading east, one's right is to the south: a sign on the north side is on the left.
  assert.ok(why([40, -4.4], Math.PI).includes("on the left of whoever reads it"));
  assert.ok(why([40, 4.4], Math.PI / 2).includes("turned away from the traffic"));
  assert.deepEqual(why([40, 4.4], Math.PI), []);
});

test("tram mast: never on a street nor on a crossing; what a photo shows is kept as it is", () => {
  const tracks = [new Line([[-90, 40], [90, 40]]), new Line([[90, 44], [-90, 44]])]; // biome-ignore format: two tracks
  const street: Road = { pts: [[8, -80], [8, 80]], name: "Rue", width: 12 }; // biome-ignore format: two points
  const crossing = { pts: [[-46, 42]] as V2[], tags: { railway: "tram_crossing" } };
  const { zone, road } = district([street], [crossing]);
  const feet = mastFeet(zone, tracks, road, []);
  assert.ok(feet.length > 3);
  for (const [x, z] of feet) {
    assert.ok(Math.abs(x - 8) > 6, `mast on the street at ${x},${z}`);
    assert.ok(Math.hypot(x + 46, z - 42) > 3, `mast on the crossing at ${x},${z}`);
  }
  assert.ok(mastFeet(zone, tracks, road, [[8, 37]]).some(([x, z]) => x === 8 && z === 37));
});

test("two tram tracks are one crossing: whoever drives there reads one sign, not two side by side", () => {
  const lane = { pts: [[-80, 0], [80, 0]] as V2[], tags: { highway: "secondary" } }; // biome-ignore format: two points
  const track = (x: number) => ({ pts: [[x, 0]] as V2[], tags: { railway: "tram_level_crossing" } });
  const { kinds, bad } = district(BOULEVARD, [lane, track(-32), track(-28.5)]);
  assert.equal(kinds.filter((k) => k === "tram").length, 2, "one for each direction");
  assert.deepEqual(bad, []);
});
