import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { evidence, mappedSurvey } from "../../tools/zone/evidence.ts";
import { tileAround, toL93, toWGS } from "../../tools/zone/geo.ts";
import { azimuth, space } from "../../tools/zone/photo-coverage.ts";
import { PointCloud } from "../../tools/zone/point-cloud.ts";
import { references } from "../../tools/zone/reference-photos.ts";
import { PARIS, REGIONS, regionOf } from "../../tools/zone/regions.ts";
import { hollowOut, modelRoof, straighten } from "../../tools/zone/roofs.ts";
import { readCommons } from "../../tools/zone/sources/commons.ts";
import { withoutEmail } from "../../tools/zone/sources/panoramax.ts";
import { styleOf } from "../../tools/zone/style.ts";

test("projection: meridian 3° and parallel 46.5° give the Lambert-93 origin", () => {
  const [x, y] = toL93(3, 46.5);
  assert.ok(Math.hypot(x - 700000, y - 6600000) < 0.001);
  const [lon, lat] = toWGS(652000, 6871000);
  assert.ok(Math.hypot(...toL93(lon, lat).map((v, k) => v - [652000, 6871000][k])) < 0.001, "exact round trip");
});

test("a place gives a cell of the national grid, not a square around it", () => {
  assert.deepEqual(tileAround([700117.3, 6600120.9], 250), { xmin: 700000, ymin: 6600000, xmax: 700250, ymax: 6600250 });
  assert.deepEqual(tileAround([700001, 6600249], 250), tileAround([700249, 6600001], 250), "two places in the same cell give the same district");
});

test("azimuth and spacing of the photos", () => {
  assert.equal(azimuth([0, 0], [1, 0]), 90);
  assert.equal(azimuth([0, 0], [0, -1]), 180);
  const p = [0, 10, 20, 35, 70].map((x) => ({ p: [x, 0] as [number, number], date: "2026-01-01", fov: 360 }));
  assert.deepEqual(
    space(p, 30).map((o) => o.p[0]),
    [0, 35, 70],
  );
});

test("full pipeline on a made-up street", () => {
  const tmp = process.env.LAFRANCE3D_TEST_FOLDER ?? mkdtempSync(path.join(os.tmpdir(), "lafrance3d-"));
  const env = { ...process.env, LAFRANCE3D_CACHE: `${tmp}/raw`, LAFRANCE3D_OUTPUT: `${tmp}/zones`, LAFRANCE3D_SURVEYS: `${tmp}/surveys` };
  const run = () =>
    execFileSync(
      process.execPath,
      [
        "--import",
        "tsx",
        "--import",
        "./tests/unit/fake-network.ts",
        "tools/zone/download.ts",
        "--place",
        "made up",
        "--name",
        "Made-up street",
        "--side",
        "250",
        "--no-point-cloud",
      ],
      { env, encoding: "utf8" },
    );
  const output = run();
  const z = JSON.parse(readFileSync(`${tmp}/zones/93-seine-saint-denis/madeuptown/made-up-street/zone.json`, "utf8"));
  const f = (bat: string, direction: number) =>
    z.facades.find((o: any) => o.bat === bat && Math.sign(o.n[0]) === direction && Math.abs(o.n[0]) > 0.9);

  assert.equal(z.buildings.length, 6);
  assert.equal(z.summary.withoutHeight, 1);
  assert.equal(z.buildings.find((b: any) => b.id === "WEST1").lidar.median, 15, "missing height measured by LiDAR");
  assert.equal(z.summary.gapsOver1m, 1, "the 3 m error of EAST2 is spotted");

  assert.equal(f("WEST0", 1).state, "good");
  assert.equal(f("EAST1", -1).state, "good");
  assert.equal(f("WEST2", 1).state, "none", "the northern photo turns its back on this wall");
  assert.ok(f("WEST2", 1).from, "a place to stand is suggested");
  assert.ok(f("EAST2", -1).part > 0, "it faces this one");
  assert.equal(f("WEST0", -1), undefined, "rear facades, invisible from the street, are ignored");

  assert.deepEqual(z.bounds, { xmin: 700000, ymin: 6600000, xmax: 700250, ymax: 6600250 });
  assert.equal(z.place, "Madeuptown (93)");
  assert.doesNotMatch(JSON.stringify(z), /Made-up address|700117,6600120/, "the requested place is written nowhere");
  assert.deepEqual(z.osm[0].tags, { amenity: "doctors" }, "no practitioner's name");
  assert.equal(z.gaps.length, 1, "the refused layer is reported");
  assert.match(output, /unknown layer/);
  assert.ok(existsSync(`${tmp}/surveys/93-seine-saint-denis/madeuptown/made-up-street/2026-09-29_aaaaaaaa.jpg`));
  const credits = readFileSync(`${tmp}/surveys/93-seine-saint-denis/madeuptown/made-up-street/sources.csv`, "utf8");
  assert.match(credits, /"Tester","etalab-2.0","2026-09-29","360°"/);
  assert.match(credits, /"2020-05-26_commons-7.jpg",.*"Walker","CC BY-SA 4.0","2020-05-26",""/, "photos of Wikimedia Commons are credited too");
  assert.equal(
    z.photos.some((p: any) => p.id === "commons-7"),
    false,
    "they never count in the coverage",
  );

  const start = Date.now();
  run();
  assert.ok(Date.now() - start < 8000, "running again uses the cache");
});

test("a military site drawn as a relation, or no answer from OpenStreetMap: no district", () => {
  const tmp = mkdtempSync(path.join(os.tmpdir(), "lafrance3d-"));
  const folders = { LAFRANCE3D_CACHE: `${tmp}/raw`, LAFRANCE3D_OUTPUT: `${tmp}/zones`, LAFRANCE3D_SURVEYS: `${tmp}/surveys` };
  const command = ["--import", "tsx", "--import", "./tests/unit/fake-network.ts", "tools/zone/download.ts", "--place", "made up", "--no-point-cloud"];
  for (const [FAKE_OSM, reason] of Object.entries({ base: /sensitive place.*military site/, down: /overpass-api\.de answered 400/ })) {
    const { status, stderr } = spawnSync(process.execPath, command, {
      env: { ...process.env, ...folders, FAKE_OSM, LAFRANCE3D_CACHE: `${tmp}/${FAKE_OSM}` },
      encoding: "utf8",
    });
    assert.equal(status, 1);
    assert.match(stderr, reason);
    assert.ok(!existsSync(`${tmp}/zones`), "nothing is written");
  }
});

test("a photographer who signs with an e-mail is credited without it", () => {
  assert.equal(withoutEmail("first.last@example.fr"), "example.fr");
  assert.equal(withoutEmail("Jane <jane+maps@example.org>, Carto'Cité, @mapper"), "Jane <example.org>, Carto'Cité, @mapper");
});

test("gable roof: ridge at the right height, no hole", () => {
  // 10 x 8 m house, eaves at 3 m, ridge at 7 m along its length, ground at 30 m.
  const e = { xmin: 0, ymin: 0, xmax: 30, ymax: 30 };
  const pts = { x: [] as number[], y: [] as number[], z: [] as number[], c: [] as number[] };
  for (let x = 10; x < 20; x += 0.22)
    for (let y = 10; y < 18; y += 0.22) {
      pts.x.push(x);
      pts.y.push(y);
      pts.z.push(37 - Math.abs(y - 14));
      pts.c.push(6);
    }
  const m = modelRoof(
    [
      [
        [10, 10],
        [20, 10],
        [20, 18],
        [10, 18],
        [10, 10],
      ],
    ],
    new PointCloud(e, pts),
    () => 30,
    null,
    { x: 0, y: 0 },
  );
  assert.equal(m.source, "lidar");
  assert.equal(m.plans, 2);
  const h = m.roof.pos.filter((_, i) => i % 3 === 1);
  assert.ok(Math.abs(Math.max(...h) - 37) < 0.1);
  assert.ok(Math.abs(Math.min(...h) - 33) < 0.1);
  let area = 0;
  const p = m.roof.pos;
  for (let i = 0; i < p.length; i += 9) area += Math.abs((p[i + 3] - p[i]) * (p[i + 8] - p[i + 2]) - (p[i + 5] - p[i + 2]) * (p[i + 6] - p[i])) / 2;
  assert.ok(Math.abs(area - 80) < 0.1, `ground area ${area}`);
});

test("walls and roof always meet, under a dormer flush with the front and beside a lower wing", () => {
  const e = { xmin: 0, ymin: 0, xmax: 40, ymax: 30 };
  const pts = { x: [] as number[], y: [] as number[], z: [] as number[], c: [] as number[] };
  const height = (x: number, y: number) => (x > 20 ? 34 + (x - 20) * 0.1 : y < 12.5 && x > 13 && x < 16 ? 36.4 : 38 - Math.abs(y - 14));
  for (let x = 10; x < 28; x += 0.22)
    for (let y = 10; y < 18; y += 0.22) {
      pts.x.push(x);
      pts.y.push(y);
      pts.z.push(height(x, y));
      pts.c.push(6);
    }
  const ring: [number, number][] = [
    [10, 10],
    [28, 10],
    [28, 18],
    [10, 18],
    [10, 10],
  ];
  const { roof, panels } = modelRoof([ring], new PointCloud(e, pts), () => 30, null, { x: 0, y: 0 });
  /** Height of the highest triangle over a point; y is to the north, z to the south. */
  const over = (x: number, y: number) => {
    let found = Number.NaN;
    for (let i = 0; i < roof.pos.length; i += 9) {
      const [ax, ay, az, bx, by, bz, cx, cy, cz] = roof.pos.slice(i, i + 9);
      const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      if (Math.abs(d) < 1e-9) continue;
      const p = ((bz - cz) * (x - cx) + (cx - bx) * (-y - cz)) / d;
      const q = ((cz - az) * (x - cx) + (ax - cx) * (-y - cz)) / d;
      if (p < -1e-6 || q < -1e-6 || p + q > 1 + 1e-6) continue;
      const h = p * ay + q * by + (1 - p - q) * cy;
      if (!(found >= h)) found = h;
    }
    return found;
  };
  for (let x = 10.1; x < 28; x += 0.23) for (let y = 10.1; y < 18; y += 0.23) assert.ok(!Number.isNaN(over(x, y)), `hole at ${x}, ${y}`);
  for (const { a, b, ground, hA, hB } of panels)
    for (const t of [0.15, 0.5, 0.85]) {
      const [x, y] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      const inner = over(x + (19 - x) * 0.004, y + (14 - y) * 0.01);
      assert.ok(Math.abs(ground + hA + (hB - hA) * t - inner) < 0.2, `wall at ${x.toFixed(1)}, ${y.toFixed(1)}`);
    }
  assert.ok(Math.max(...panels.map((p) => p.hA)) > 6, "the wall rises under the dormer");
});

test("a wall above a lower roof is straight, even when the laser hesitates; a real offset stays", () => {
  const read = (rows: string[]) => Int32Array.from(rows.join(""), (c) => (c === "#" ? 1 : 0));
  const straight = (rows: string[]) => {
    const faces = read(rows);
    straighten(faces, rows[0].length, rows.length, (k, q) => (faces[k] - faces[q]) * 4);
    return faces;
  };
  const wall = (length: number, high: number) => Array(length).fill("#".repeat(high).padEnd(10, "."));
  assert.deepEqual(straight([...wall(4, 5), ...wall(2, 6), ...wall(5, 5), ...wall(2, 3), ...wall(3, 5)]), read(wall(16, 5)));
  const wing = [...wall(8, 2), ...wall(8, 7)];
  assert.deepEqual(straight(wing), read(wing));
  const slope = Array.from({ length: 9 }, (_, j) => "#".repeat(j + 1).padEnd(10, "."));
  assert.deepEqual(straight(slope), read(slope));
});

test("set-back terrace: the roof stops at the wall, nothing else is lost", () => {
  const roof = [0, 9, 0, 0, 9, 10, 10, 9, 10, 0, 9, 0, 10, 9, 10, 10, 9, 0]; // 10 m square, 9 m high
  const r = hollowOut(roof, [
    [
      [3, -1],
      [7, -1],
      [7, 2],
      [3, 2],
    ],
    [
      [8, 4],
      [12, 4],
      [12, 6],
      [8, 6],
    ],
  ]);
  let area = 0;
  for (let i = 0; i < r.length; i += 9) {
    area += Math.abs((r[i + 3] - r[i]) * (r[i + 8] - r[i + 2]) - (r[i + 5] - r[i + 2]) * (r[i + 6] - r[i])) / 2;
    assert.equal(r[i + 1], 9);
    const x = (r[i] + r[i + 3] + r[i + 6]) / 3;
    const z = (r[i + 2] + r[i + 5] + r[i + 8]) / 3;
    assert.ok(!(x > 3 && x < 7 && z < 2) && !(x > 8 && z > 4 && z < 6));
  }
  assert.ok(Math.abs(area - (100 - 4 * 2 - 2 * 2)) < 1e-6, `aire ${area}`);
});

const commonsPage = (title: string, licence: string) => ({
  pageid: 7,
  title,
  coordinates: [{ lat: 48.9325, lon: 2.3519 }],
  imageinfo: [
    {
      mime: "image/jpeg",
      thumburl: "https://thumb.wikimedia.org/a.jpg",
      descriptionurl: "https://commons.wikimedia.org/wiki/File:A.jpg",
      extmetadata: {
        LicenseShortName: { value: licence },
        Artist: { value: '<a href="//commons.wikimedia.org/wiki/User:Someone">Someone</a>' },
        DateTimeOriginal: { value: "2020-05-26 17:50:41" },
      },
    },
  ],
});

test("Wikimedia Commons: free photos of the street only, with their author", () => {
  const photo = readCommons(commonsPage("File:Station.jpg", "CC BY-SA 4.0"));
  assert.equal(photo?.author, "Someone");
  assert.equal(photo?.date, "2020-05-26");
  assert.equal(readCommons(commonsPage("File:Station.jpg", "")), null, "no license, no photo");
  assert.equal(readCommons(commonsPage("File:Plaque Rue X.jpg", "CC BY-SA 4.0")), null, "a street sign shows no building");
});

test("reference photos: a photo of unknown direction is offered as nearby, never as facing the wall", () => {
  const near = readCommons(commonsPage("File:Station.jpg", "CC0"))!;
  const [x, y] = near.p;
  const wall = {
    id: "w",
    bat: "B",
    a: [x, y + 10],
    b: [x + 10, y + 10],
    n: [0, -1],
    length: 10,
    street: 1,
    state: "none",
    part: 0,
    photos: [],
    from: null,
  };
  const [r] = references([wall] as unknown as Parameters<typeof references>[0], [near]);
  assert.deepEqual([r.seen.length, r.near.length], [0, 1]);
});

test("regions: every department of mainland France and Corsica belongs to one, and only one", () => {
  const all = REGIONS.flatMap((r) => r.departments);
  const expected = [...Array.from({ length: 95 }, (_, i) => String(i + 1).padStart(2, "0")).filter((d) => d !== "20"), "2A", "2B"];
  assert.deepEqual([...all].sort(), expected.sort());
  assert.equal(regionOf("29-finistere/quimper/cathedrale").name, "Brittany");
  assert.equal(regionOf("2a-corse-du-sud/ajaccio/port").name, "Corsica");
  assert.equal(regionOf("93-seine-saint-denis/saint-denis/canal"), PARIS);
});

test("old houses follow their region, beams are never assumed, and a survey always wins", () => {
  const house = (i: number, walls: string | null, year: number | null = null) => ({
    id: `H${i}`,
    nature: "Indifférenciée",
    usage: "Résidentiel",
    usage2: null,
    storeys: 2,
    year,
    walls,
    lite: false,
    polys: [
      [
        [
          [0, 0],
          [9, 0],
          [9, 8],
          [0, 8],
        ],
      ],
    ] as [number, number][][][],
  });
  const street = (region: string, walls: string | null, year: number | null = null) =>
    Array.from({ length: 60 }, (_, i) => styleOf(house(i, walls, year), 6, false, undefined, regionOf(`${region}-x/y/z`)).material);
  const brittany = street("29", null);
  assert.ok(brittany.includes("rubble") && brittany.includes("plaster"), "granite and plaster side by side");
  assert.ok(!street("67", null).includes("timber"), "nobody declared wood");
  assert.ok(street("67", "60").every((m) => m === "timber"));
  assert.ok(
    street("29", null, 1995).every((m) => m === undefined),
    "a recent house has no regional material",
  );
  const seen = styleOf(house(1, null), 6, false, { wall: "#123456", materialMap: "brick" }, regionOf("29-x/y/z"));
  assert.deepEqual([seen.wall, seen.material], ["#123456", "brick"]);
});

test("evidence: seen, then mapped, declared, like the neighbor, and a guess only when nothing is known", () => {
  const at = (id: string, x: number, walls: string | null) => ({
    id,
    walls,
    year: null,
    height: 9,
    polys: [
      [
        [
          [x, 0],
          [x + 8, 0],
          [x + 8, 8],
          [x, 8],
        ],
      ],
    ] as [number, number][][][],
  });
  const buildings = [at("SEEN", 0, "40"), at("MAPPED", 10, null), at("DECLARED", 20, "10"), at("NEXT", 30, null), at("ALONE", 300, null)];
  const osm = [
    { pts: [[14, 4]] as [number, number][], tags: { building: "yes", "building:colour": "lightyellow" } },
    { pts: [[4, 4]] as [number, number][], tags: { building: "yes", "building:colour": "red" } },
  ];
  const found = evidence(buildings, osm, { SEEN: { wall: "#112233" } });
  assert.deepEqual(
    [...found.values()].map((f) => f.proof),
    ["seen", "mapped", "declared", "neighbor", "assumed"],
  );
  assert.equal(found.get("SEEN")!.survey!.wall, "#112233", "a person who looked wins over the map");
  assert.equal(found.get("NEXT")!.walls, "10");
  assert.equal(mappedSurvey({ "building:colour": "javascript:alert(1)" }), null, "an unknown color is ignored");
});
