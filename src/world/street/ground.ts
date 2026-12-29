import * as THREE from "three";
import type { Zone } from "../../data/zone.ts";
import { applyLighting, shared } from "../../rendering/lighting.ts";
import type { V2 } from "../../shared/coordinates.ts";
import { d2, inPolygon, inRing, untilWall, wrapAngle } from "../../shared/geometry.ts";
import type { Work } from "../../shared/pacing.ts";
import { GLSL_MATERIAL, materialMaps } from "../material-maps.ts";
import type { Support } from "../structures.ts";
import { closing, roomBehind } from "./car-parks.ts";
import { clearUnder, type Flight } from "./flights.ts";
import { closest, streets as network, tramTracks } from "./network.ts";
import { cutCells, drawRamps, rampCollar, streetAt, withRamps } from "./ramps.ts";
import { besideWalls, headroom, holdGround, inRamp, layGround, levelBeside, type RampSurvey, rampFrom, readRelief } from "./relief.ts";
import { type WorkshopSurvey, workshopDoor, workshopRoom } from "./workshops.ts";

export interface Terrain {
  X0: number;
  Z0: number;
  L: number;
  H: number;
  l: number;
  h: number;
  alt: Float32Array;
}
/** `heading`: of the street, in degrees, for pavers laid across it. */
interface Surface {
  s: string;
  poly: V2[];
  heading?: number;
}
/** Hand surveys that take precedence over deduction: surfaces and retaining walls. */
export interface Surveys {
  surfaces: Surface[];
  /** Car parks drawn by hand: what the map says of the same ones is left out. */
  lots?: V2[][];
  supports: Support[];
  /** Staircases: those that rest on the ground replace it. */
  flights?: Flight[];
  /** Walls drawn by hand. */
  drawn: V2[][];
  carriageways: { poly: V2[] }[];
  islands: Surface[];
  /** Strips where cars park along the carriageway, up to the curb of the sidewalk. */
  parking: { poly: V2[]; cobbles: boolean }[];
  pits: number[][] /** Hand-drawn walls and fences: dust and weeds gather at their foot. */;
  feet?: V2[][] /** Feet of hedges and bushes, as soil: [x, z, radius]. */;
  flowerBeds: number[][] /** Larger cobbles beyond a corner: west of x and south of z. */;
  cobbleBond?: { west: number; south: number; scale: number };
  /** Ways down to car parks, and ground laid by hand: corners `[x, z, height]`. */
  carParks?: RampSurvey[];
  slopes?: [number, number, number][][];
  workshops?: WorkshopSurvey[];
  /** Gates wide enough for a car, from one post to the other. */
  gateways?: [V2, V2][];
}
/** Pavers keep the direction of their rows in the blue of the plan: half a turn takes this many levels. */
const HALF_TURN = 70;
const colorOf = ({ s, heading = 0 }: Surface) =>
  s === "pavers" ? `rgb(255,220,${Math.round(((((heading % 180) + 180) % 180) / 180) * HALF_TURN)})` : (GROUNDS[s] ?? GROUNDS.cobbles);
const HOLLOW = 0.13;
/** Width of the slabs where people cross the tram tracks, in meters: measured on aerial photos at 5 cm a pixel. */
const TRAM_CROSSING = 4;
const THRESHOLD = 0.7;
/** Parking spaces paved with cobbles, at the level of the carriageway: a color that no surface of the sidewalks has. */
const COBBLED_BAY = "rgb(255,120,0)";
/** What each kind of surveyed surface writes in the second plan of the ground. `friche`: wasteland, bare between its tufts. Two grays: fresh tarmac, and the lighter one of an old car park. */
const GROUNDS: Record<string, string> = {
  asphalt: "#000",
  cobbles: "rgb(255,0,0)",
  slabs: "rgb(0,0,255)",
  plates: "rgb(0,200,0)",
  grass: "rgb(0,255,255)",
  friche: "rgb(0,170,255)",
  soil: "rgb(255,0,255)",
  tarmac: "rgb(72,72,72)",
  "worn-tarmac": "rgb(104,104,104)",
};
const BAND = 1.6;

/** Meters of track judged at once: a tram line changes from lawn to paving at a street, not every two steps. */
const WINDOW = 12;
/** A lawn that would end this close after a crossing stops at the crossing, in meters. */
const STUB = 9;
/**
 * Stretches of tram track laid in a lawn. The aerial photo is full of shadows and dry patches: each stretch takes the look most of it has.
 */
function tramLawns(zone: Zone, T: Terrain, photo: THREE.Texture): V2[][] {
  const tracks = tramTracks(zone);
  if (!tracks.length) return [];
  const image = photo.image as CanvasImageSource & { width: number; height: number };
  const canvas = document.createElement("canvas");
  canvas.width = Math.min(image.width, 1200);
  canvas.height = Math.round((canvas.width * T.H) / T.L);
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  const green = (x: number, z: number) => {
    const o = (Math.floor(((z - T.Z0) / T.H) * canvas.height) * canvas.width + Math.floor(((x - T.X0) / T.L) * canvas.width)) * 4;
    return data[o + 1] > data[o] + 3 && data[o + 1] > data[o + 2] + 5;
  };
  const crossings = zone.osm.filter((o) => o.pts.length === 1 && /^tram_(level_)?crossing$/.test(o.tags.railway ?? "")).map((o) => o.pts[0]);
  return tracks.flatMap((track) => {
    const crossed = crossings.map((p) => track.chainage(p)).filter(({ d }) => d < 1);
    const share = Array.from({ length: Math.ceil(track.L / WINDOW) }, (_, k) => {
      let n = 0;
      for (let s = 0; s < WINDOW; s++)
        for (const w of [-1.4, -0.5, 0.5, 1.4]) {
          const q = track.en(k * WINDOW + s);
          if (green(q.x - Math.sin(q.heading) * w, q.z + Math.cos(q.heading) * w)) n++;
        }
      return n / (WINDOW * 4);
    });
    // A stretch follows its neighbors when it hesitates.
    const lawn = share.map((v, k) => (v + 0.6 * (share[k - 1] ?? v) + 0.6 * (share[k + 1] ?? v)) / 2.2 > 0.36);
    const runs: [number, number][] = [];
    lawn.forEach((yes, k) => {
      if (yes && lawn[k - 1]) runs[runs.length - 1][1] = Math.min(track.L, (k + 1) * WINDOW);
      else if (yes) runs.push([k * WINDOW, Math.min(track.L, (k + 1) * WINDOW)]);
    });
    return runs.map(([from, to]) => {
      for (const { s } of crossed) {
        if (s > from && s - from < STUB && from > 0) from = s;
        if (s < to && to - s < STUB && to < track.L) to = s;
      }
      return track.p.slice(from, to + 1);
    });
  });
}

/** Surface plan: a = carriageway (255), gutter (215), curb (140), markings, water; b = cobbles, concrete, slabs. BD TOPO axes and widths, OpenStreetMap surfaces. */
function* plans(zone: Zone, T: Terrain, px: number, rel: Surveys, lawns: V2[][]): Work<Plans> {
  const done = () => {
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(T.L * px);
    canvas.height = Math.round(T.H * px);
    const context = canvas.getContext("2d", { willReadFrequently: true })!;
    context.fillStyle = "#000";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.lineCap = context.lineJoin = "round";
    return { c: canvas, x: context };
  };
  const A = done();
  const B = done();
  const q = (p: number[]): V2 => [(p[0] - T.X0) * px, (p[1] - T.Z0) * px];
  const line = (context: CanvasRenderingContext2D, l: number[][], w: number, c: string, t: number[] = []) => {
    context.strokeStyle = c;
    context.lineWidth = w * px;
    context.setLineDash(t.map((v) => v * px));
    context.beginPath();
    l.forEach((p, i) => {
      i ? context.lineTo(...q(p)) : context.moveTo(...q(p));
    });
    context.stroke();
    context.setLineDash([]);
  };
  const area = (context: CanvasRenderingContext2D, l: number[][][], c: string) => {
    context.fillStyle = c;
    context.beginPath();
    for (const a of l)
      a.forEach((p, i) => {
        i ? context.lineTo(...q(p)) : context.moveTo(...q(p));
      });
    context.fill("evenodd");
  };
  const RC = network(zone).filter((street) => street.road);
  const osm = zone.osm.map((o) => ({
    t: o.tags,
    p: o.pts,
    close: o.pts.length > 3 && o.pts[0][0] === o.pts[o.pts.length - 1][0] && o.pts[0][1] === o.pts[o.pts.length - 1][1],
  }));
  // Pedestrian surfaces
  B.x.globalCompositeOperation = "source-over";
  const wdt: Record<string, number> = { pedestrian: 5.5, footway: 2.8, cycleway: 3, path: 2.6, track: 3, service: 3.4, steps: 2.4 };
  const tint = (s?: string) =>
    s === "sett" || s === "cobblestone"
      ? "rgb(255,0,0)"
      : s === "concrete:plates" || s === "concrete"
        ? "rgb(0,255,0)"
        : s === "paving_stones" || s === "paved"
          ? "rgb(0,0,255)"
          : "";
  for (const f of ["paving_stones", "paved", "sett", "concrete:plates", "concrete"])
    for (const o of osm)
      if (o.t.surface === f && o.p.length > 1) {
        if (o.close && !/footway|cycleway/.test(o.t.highway ?? "")) area(B.x, [o.p], tint(f));
        else if (!/tertiary|secondary|residential|living/.test(o.t.highway ?? ""))
          line(B.x, o.p, f === "sett" ? 6 : (wdt[o.t.highway ?? ""] ?? 2.6), tint(f));
      }
  yield;
  // Carriageways: four nested rings
  for (const o of osm)
    if (o.t.amenity === "parking" && o.close && !rel.lots?.some((lot) => lot.some((p) => inRing(p, o.p)) || o.p.some((p) => inRing(p, lot))))
      area(A.x, [o.p], "rgb(255,0,0)");
  // Hand-drawn carriageways: they replace the theoretical widths of the streets they cover.
  const inP = (p: V2, q: V2[]) => {
    let r = false;
    for (let i = 0, j = q.length - 1; i < q.length; j = i++)
      if (q[i][1] > p[1] !== q[j][1] > p[1] && p[0] < ((q[j][0] - q[i][0]) * (p[1] - q[i][1])) / (q[j][1] - q[i][1]) + q[i][0]) r = !r;
    return r;
  };
  const overlap = (r: { pts: V2[] }) => {
    let d = 0;
    let n = 0;
    r.pts.forEach((p, i) => {
      if (!i) return;
      for (let k = 0; k <= 4; k++) {
        const a = r.pts[i - 1];
        const m: V2 = [a[0] + ((p[0] - a[0]) * k) / 4, a[1] + ((p[1] - a[1]) * k) / 4];
        if (m[0] < T.X0 || m[1] < T.Z0 || m[0] > T.X0 + T.L || m[1] > T.Z0 + T.H) continue;
        n++;
        if (rel.carriageways.some((c) => inP(m, c.poly))) d++;
      }
    });
    return n > 0 && d / n > 0.8;
  };
  const RP = rel.carriageways.length ? RC.filter((street) => !overlap(street)) : RC;
  const collar = (l: V2[], w: number, c: string) => line(A.x, [...l, l[0], l[1]], w, c);
  const within = (l: V2[], f: () => void) => {
    A.x.save();
    A.x.beginPath();
    l.forEach((p, i) => {
      i ? A.x.lineTo(...q(p)) : A.x.moveTo(...q(p));
    });
    A.x.closePath();
    A.x.clip();
    f();
    A.x.restore();
  };
  for (const c of rel.carriageways) {
    collar(c.poly, 0.36, "rgb(140,0,0)");
    area(A.x, [c.poly], "rgb(255,0,0)");
    within(c.poly, () => collar(c.poly, 0.5, "rgb(215,0,0)"));
  }
  A.x.globalCompositeOperation = "lighten";
  for (const [e, c] of [
    [0.36, 140],
    [0, 215],
    [-0.5, 255],
  ])
    for (const street of RP) line(A.x, street.pts, street.l + e, `rgb(${c},0,0)`);
  for (const street of RP) line(A.x, street.pts, street.l - 0.5, "rgb(255,0,0)");
  for (const { poly, cobbles } of rel.parking) {
    collar(poly, 0.36, "rgb(140,0,0)");
    area(A.x, [poly], "rgb(255,0,0)");
    if (cobbles) area(B.x, [poly], COBBLED_BAY);
  }
  A.x.globalCompositeOperation = "source-over";
  yield;
  // Islands, medians and tree pits: at sidewalk level, with curbs
  for (const s of [
    ...rel.islands.map((q) => ({ ...q, smooth: false })),
    ...rel.pits.map(([x, y, a, c]) => ({
      s: "soil",
      smooth: c < 1.6,
      poly: (c < 1.6
        ? [
            [-1, -1],
            [1, -1],
            [1, 1],
            [-1, 1],
          ]
        : Array.from({ length: 20 }, (_, k) => {
            const t = ((k + 0.5) * Math.PI) / 10;
            const s = (w: number) => Math.sign(w) * Math.abs(w) ** 0.82;
            return [s(Math.cos(t)), s(Math.sin(t))];
          })
      ).map(([u, v]): V2 => [x + ((Math.cos(a) * u - Math.sin(a) * v) * c) / 2, y + ((Math.sin(a) * u + Math.cos(a) * v) * c) / 2]),
    })),
  ]) {
    if (s.smooth) {
      A.x.globalCompositeOperation = "lighten";
      within(s.poly, () => collar(s.poly, 0.3, "rgb(140,0,0)"));
      A.x.globalCompositeOperation = "source-over";
    } else {
      area(A.x, [s.poly], "#000");
      within(s.poly, () => collar(s.poly, 0.36, "rgb(140,0,0)"));
    }
    area(B.x, [s.poly], s.s === "pavers" || GROUNDS[s.s] ? colorOf(s) : "#000");
  }
  const rails = tramTracks(zone).flatMap((line) => line.p.filter((_, i) => i % 2 === 0));
  for (const [x, y, r] of rel.flowerBeds)
    if (!rails.some((q) => Math.hypot(q[0] - x, q[1] - y) < 2.8))
      line(
        B.x,
        [
          [x - 0.02, y],
          [x + 0.02, y],
        ],
        r * 2,
        "rgb(255,0,255)",
      );
  B.x.lineCap = "butt";
  for (const l of lawns) line(B.x, l, 3.5, GROUNDS.grass);
  // Where people cross the tracks, large concrete slabs go from one sidewalk to the other: an opening in a lawn or a fence has a reason that one can see.
  const across = osm.filter((o) => o.p.length === 1 && /^tram_(level_)?crossing$/.test(o.t.railway ?? "")).map((o) => o.p[0]);
  for (const o of osm)
    if (o.p.length > 1 && /footway|path|pedestrian|cycleway/.test(o.t.highway ?? "") && o.p.some((p) => across.some((q) => d2(p, q) < 0.3)))
      line(B.x, o.p, TRAM_CROSSING, tint(o.t.surface) || "rgb(0,200,0)");
  B.x.lineCap = "round";
  // Railway land: gravel, whatever the aerial photo shows between the trains.
  for (const o of zone.osm)
    if (o.tags.railway === "rail" && o.pts.length > 1) {
      line(A.x, o.pts, 9, "#000");
      line(B.x, o.pts, 9, GROUNDS.soil);
    }
  // Hand-surveyed surfaces; on each side of a retaining wall, the terrain gives way to two clean strips.
  for (const s of rel.surfaces) {
    area(A.x, [s.poly], "#000");
    area(B.x, [s.poly], colorOf(s));
  }
  A.x.lineCap = "butt";
  A.x.globalCompositeOperation = "lighter";
  for (const s of rel.supports) line(A.x, s.p, BAND * 2, "rgb(0,0,255)");
  A.x.lineCap = "round";
  A.x.globalCompositeOperation = "source-over";
  for (const f of rel.flights ?? []) if (!f.open) area(A.x, [f.quad], "rgb(0,0,255)");
  for (const poly of zone.water.flat()) area(A.x, poly, "rgb(0,0,255)");
  // Foot of facades and walls: 75 cm gradient, where dust and damp gather
  A.x.globalCompositeOperation = "lighter";
  const foot = (l: number[][]) => {
    for (const w of [1.5, 0.95, 0.5]) line(A.x, l, w, "rgb(0,70,0)");
  };
  for (const [k, building] of zone.buildings.entries()) {
    if (k % 16 === 0) yield;
    for (const poly of building.polys) for (const an of poly) foot(an);
  }
  for (const l of rel.feet ?? []) foot(l);
  A.x.globalCompositeOperation = "source-over";
  // Two streets that part leave a sliver of sidewalk between them: under 12 m², it joins the carriageway. Between two walls, it is a garden.
  {
    const pc = Math.max(1, Math.round(px / 2));
    const w = Math.floor(A.c.width / pc);
    const h = Math.floor(A.c.height / pc);
    yield;
    const d = A.x.getImageData(0, 0, A.c.width, A.c.height).data;
    const seen = new Uint8Array(w * h);
    for (let k = 0; k < w * h; k++) {
      if (k % SLICE === 0) yield;
      const x = (k % w) * pc + (pc >> 1);
      const y = Math.floor(k / w) * pc + (pc >> 1);
      const o = (y * A.c.width + x) * 4;
      seen[k] = d[o] > THRESHOLD * 255 ? ROAD : d[o + 2] > 128 ? 1 : 0;
    }
    for (const [x, y, , c] of rel.pits) {
      const r = Math.ceil(((c * 0.72 + 0.2) * px) / pc);
      const [a, b] = q([x, y]).map((k) => Math.floor(k / pc));
      for (let j = -r; j <= r; j++)
        for (let i = -r; i <= r; i++) if (a + i >= 0 && a + i < w && b + j >= 0 && b + j < h) seen[(b + j) * w + a + i] = 1;
    } // a tree pit between two parking spaces is not a sliver
    A.x.globalCompositeOperation = "lighter";
    A.x.fillStyle = "rgb(255,0,0)";
    const pier: number[] = [];
    for (let k0 = 0; k0 < w * h; k0++) {
      if (k0 % SLICE === 0) yield;
      if (seen[k0]) continue;
      const l: number[] = [];
      let beside = false;
      seen[k0] = 1;
      pier.push(k0);
      while (pier.length) {
        const k = pier.pop()!;
        const x = k % w;
        if (l.length < 4000) l.push(k);
        for (const [q, ok] of [
          [k - 1, x > 0],
          [k + 1, x < w - 1],
          [k - w, k >= w],
          [k + w, k < w * (h - 1)],
        ] as [number, boolean][]) {
          if (!ok) continue;
          beside ||= seen[q] === ROAD;
          if (seen[q]) continue;
          seen[q] = 1;
          pier.push(q);
        }
      }
      if (beside && l.length < 12 * (px / pc) ** 2)
        for (const k of l) A.x.fillRect(((k % w) - 0.7) * pc, (Math.floor(k / w) - 0.7) * pc, pc * 2.4, pc * 2.4);
    }
    A.x.globalCompositeOperation = "source-over";
  }
  const tex = (canvas: HTMLCanvasElement) => {
    const texture = new THREE.CanvasTexture(canvas);
    texture.flipY = false;
    texture.anisotropy = 8;
    texture.colorSpace = THREE.NoColorSpace;
    return texture;
  };
  return { A, B, tA: tex(A.c), tB: tex(B.c), osm };
}

/** Drawings of the ground, their textures, and the map they come from. */
interface Plans {
  A: { c: HTMLCanvasElement; x: CanvasRenderingContext2D };
  B: { c: HTMLCanvasElement; x: CanvasRenderingContext2D };
  tA: THREE.Texture;
  tB: THREE.Texture;
  osm: { t: Record<string, string>; p: V2[]; close: boolean }[];
}
/** Turn of a wall, in radians, that needs one more point on its outer side: the strip follows the round edge of the ground around it. */
const TURN = 0.3;
/** Each point of a wall with the direction that leaves it on one side, `c`: 1 for its left. Around the outside of a corner, the same point comes back with several directions. */
function aroundCorners(wall: number[][], c: number): { q: number[]; n: V2 }[] {
  const heading = (i: number) => Math.atan2(wall[i][1] - wall[i - 1][1], wall[i][0] - wall[i - 1][0]);
  return wall.flatMap((q, i) => {
    const before = heading(Math.max(1, i));
    const turn = i && i < wall.length - 1 ? wrapAngle(heading(i + 1) - before) : 0;
    const outside = turn * c > 0;
    const steps = outside ? Math.ceil(Math.abs(turn) / TURN) : 0;
    return Array.from({ length: steps + 1 }, (_, k) => {
      const a = before + (steps ? (turn * k) / steps : turn / 2);
      return { q, n: [Math.sin(a) * c, -Math.cos(a) * c] as V2 };
    });
  });
}
/** Mark of a cell that belongs to the carriageway. */
const ROAD = 2;
/** Cells of a drawing read before the work may be interrupted. */
const SLICE = 30_000;

/** The ground of a district. It yields often: a game that is running builds it little by little. */
export function* buildGround(zone: Zone, T: Terrain, photo: THREE.Texture, px: number, rel: Surveys) {
  const { X0, Z0, L, H, l, h, alt } = T;
  yield* holdGround(T, rel.supports);
  clearUnder(rel.flights ?? [], T);
  if (rel.slopes?.length) {
    layGround(T, rel.slopes);
    levelBeside(T, rel.supports);
  }
  // Whatever was drawn by hand, dug or flooded is not guessed.
  const dug = [
    ...rel.supports.flatMap((s) => s.p),
    ...(rel.flights ?? []).flatMap((f) => f.quad),
    ...zone.water.flat(2).flat(),
    ...rel.drawn.flat(),
    ...zone.roads.filter((r) => r.level < 0).flatMap((r) => r.pts),
    ...(rel.slopes ?? []).flat().map(([x, z]): V2 => [x, z]),
  ];
  const carriageways = network(zone).filter((street) => street.road);
  const carParks = zone.osm.filter((o) => o.tags.amenity === "parking" && o.pts.length > 3).map((o) => o.pts);
  const surveyed = (rel.carParks ?? []).map(rampFrom);
  const found = yield* readRelief(
    zone,
    T,
    (p) => dug.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 4),
    (p) => {
      const street = closest(p, carriageways);
      return street.d < street.r.l / 2 + 9 || carParks.some((c) => inRing(p, c));
    },
  );
  const ramps = [...surveyed, ...found.filter((r) => !surveyed.some((s) => Math.hypot(s.q[0] - r.q[0], s.q[1] - r.q[1]) < 12))];
  yield;
  const lawns = tramLawns(zone, T, photo);
  yield;
  const P = yield* plans(zone, T, px, rel, lawns);
  yield;
  const W = P.A.c.width;
  const Ht = P.A.c.height;
  const raw = P.A.x.getImageData(0, 0, W, Ht).data;
  const R = new Uint8Array(W * Ht);
  for (let i = 0; i < R.length; i++) R[i] = raw[i * 4];
  // Seam between two carriageways drawn side by side: a gap under 90 cm is not a sidewalk
  {
    const s = THRESHOLD * 255;
    const k = Math.max(2, Math.round(px * 0.45));
    const l1: number[] = [];
    const D = [1, W, W + 1, W - 1];
    for (let y = k; y < Ht - k; y++) {
      if (y % 12 === 0) yield;
      for (let i = y * W + k; i < y * W + W - k; i++) {
        if (R[i] > s || R[i] < 90 || raw[i * 4 + 2] > 100) continue;
        for (const d of D) {
          let a = false;
          let b = false;
          for (let e = 1; e <= k; e++) {
            a ||= R[i + d * e] > s;
            b ||= R[i - d * e] > s;
          }
          if (a && b) {
            l1.push(i);
            break;
          }
        }
      }
    }
    const context = P.A.x;
    context.globalCompositeOperation = "lighter";
    context.fillStyle = "rgb(255,0,0)";
    for (const i of l1) {
      R[i] = 255;
      context.fillRect(i % W, Math.floor(i / W), 1, 1);
    }
    context.globalCompositeOperation = "source-over";
  }
  const read = (x: number, y: number) => R[Math.max(0, Math.min(Ht - 1, y)) * W + Math.max(0, Math.min(W - 1, x))];
  const road = (x: number, zz: number) => {
    const a = (x - X0) * px - 0.5;
    const b = (zz - Z0) * px - 0.5;
    const i = Math.floor(a);
    const j = Math.floor(b);
    const f = a - i;
    const g = b - j;
    return ((read(i, j) * (1 - f) + read(i + 1, j) * f) * (1 - g) + (read(i, j + 1) * (1 - f) + read(i + 1, j + 1) * f) * g) / 255;
  };
  // The carriageway runs 13 cm below the sidewalk, except where it crosses the tram; sidewalks are lowered at pedestrian crossings.
  const trams = tramTracks(zone);
  const stride = P.osm
    .filter((o) => o.p.length === 1 && o.t.highway === "crossing")
    .map((o) =>
      closest(
        o.p[0],
        network(zone).filter((street) => street.road),
      ),
    )
    .filter((k) => k.d < 8);
  // In front of a gate for cars, the curb goes down to the carriageway.
  const driveways = [
    ...(rel.gateways ?? []),
    ...ramps.map(({ q, out, width, length }): [V2, V2] => {
      const [x, z] = [q[0] + out[0] * length, q[1] + out[1] * length];
      const half = width / 2;
      return [
        [x - out[1] * half, z + out[0] * half],
        [x + out[1] * half, z - out[0] * half],
      ];
    }),
  ].flatMap(([a, b]) => {
    const wide = d2(a, b);
    const u: V2 = [(b[0] - a[0]) / wide, (b[1] - a[1]) / wide];
    const middle: V2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    return [1, -1].flatMap((side) => {
      for (let t = 0.4; t < 9; t += 0.3) {
        const p: V2 = [middle[0] - u[1] * side * t, middle[1] + u[0] * side * t];
        if (road(...p) > THRESHOLD) return [{ p, u, half: wide / 2 }];
      }
      return [];
    });
  });
  const scl = trams.flatMap((line) => line.p.filter((_, i) => i % 2 === 0));
  const cellsT = new Map<string, V2[]>();
  for (const p of scl)
    for (let a = -1; a < 2; a++)
      for (let b = -1; b < 2; b++) {
        const k = `${Math.floor(p[0] / 8) + a},${Math.floor(p[1] / 8) + b}`;
        (cellsT.get(k) ?? cellsT.set(k, []).get(k)!).push(p);
      }
  const smoothed = (a: number, b: number, x: number) => {
    const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  const backdrop = (x: number, zz: number) => {
    let d = 99;
    for (const p of cellsT.get(`${Math.floor(x / 8)},${Math.floor(zz / 8)}`) ?? []) d = Math.min(d, Math.hypot(p[0] - x, p[1] - zz));
    return HOLLOW * smoothed(2.4, 5.5, d);
  };
  const altT = Float32Array.from(alt);
  const altR = Float32Array.from(alt);
  const hollow = new Float32Array(l * h);
  for (let j = 0, k = 0; j < h; j++) {
    if (j % 8 === 0) yield;
    for (let i = 0; i < l; i++, k++) {
      const x = X0 + i;
      const zz = Z0 + j;
      const c = backdrop(x, zz);
      hollow[k] = c;
      altR[k] -= c;
      let ab = 0;
      for (const q of stride) {
        const ux = x - q.q[0];
        const uz = zz - q.q[1];
        const s = Math.abs(ux * Math.cos(q.heading) + uz * Math.sin(q.heading));
        const t = Math.abs(-ux * Math.sin(q.heading) + uz * Math.cos(q.heading)) - q.r.l / 2;
        if (s < 5 && t > -2 && t < 3) ab = Math.max(ab, smoothed(3.6, 1.6, s) * smoothed(2.6, 0.6, t));
      }
      for (const { p, u, half } of driveways) {
        const [dx, dz] = [x - p[0], zz - p[1]];
        const s = Math.abs(dx * u[0] + dz * u[1]);
        const t = Math.abs(-dx * u[1] + dz * u[0]);
        if (s < half + 1.2 && t < 2.6) ab = Math.max(ab, smoothed(half + 1.2, half, s) * smoothed(2.6, 1.1, t));
      }
      altT[k] -= ab * Math.max(0, c - 0.02);
    }
  }
  const tri = (A: Float32Array, x: number, zz: number) => {
    const i = Math.max(0, Math.min(l - 2, Math.floor(x - X0)));
    const j = Math.max(0, Math.min(h - 2, Math.floor(zz - Z0)));
    const f = Math.max(0, Math.min(1, x - X0 - i));
    const g = Math.max(0, Math.min(1, zz - Z0 - j));
    const k = j * l + i;
    return f + g <= 1
      ? A[k] + (A[k + 1] - A[k]) * f + (A[k + l] - A[k]) * g
      : A[k + l + 1] + (A[k + l] - A[k + l + 1]) * (1 - f) + (A[k + 1] - A[k + l + 1]) * (1 - g);
  };
  const sidewalk = besideWalls(T, rel.supports, (x, zz) => tri(altT, x, zz));
  const carriageway = besideWalls(T, rel.supports, (x, zz) => tri(altR, x, zz));
  const ground = withRamps(ramps, (x, zz) => (road(x, zz) > THRESHOLD ? carriageway : sidewalk)(x, zz), sidewalk);
  const cut = cutCells(ramps, X0, Z0);
  // A car park needs a building or enough ground above it, and stays on its side of the street.
  const built = (p: V2) => zone.buildings.some(({ polys }) => polys.some((poly) => inPolygon(p, poly)));
  const rooms = ramps.flatMap((r) => {
    const top = r.floor + headroom(r) + 0.07;
    const others = ramps.filter((o) => o !== r);
    const room = roomBehind(r, ([x, z]) => {
      if (x < X0 + 2 || z < Z0 + 2 || x > X0 + L - 2 || z > Z0 + H - 2) return true;
      if (road(x, z) > THRESHOLD && closest([x, z], carriageways).d < 5) return true;
      if (others.some((o) => inRamp(o, x, z, 1)) || zone.water.flat().some((poly) => inPolygon([x, z], poly))) return true;
      return sidewalk(x, z) < top && !built([x, z]);
    });
    return room ? [room] : [];
  });
  const workshops = (rel.workshops ?? []).map((w) => workshopRoom(w, sidewalk));
  // Under a building, the ground may be lower than the ceiling of its car park, and above the floor of its garage.
  for (const room of [...rooms, ...workshops])
    for (let u = 1; u < room.depth; u += 0.5)
      for (let w = -room.sides[0] + 1; w < room.sides[1]; w += 0.5) {
        const x = room.q[0] + room.a[0] * u - room.a[1] * w;
        const z = room.q[1] + room.a[1] * u + room.a[0] * w;
        if (sidewalk(x, z) < room.ceiling + 0.1 && built([x, z])) cut.add(`${Math.floor(x - X0)},${Math.floor(z - Z0)}`);
      }
  const streets = ramps.map((r) => streetAt(r, sidewalk));

  yield;
  const sheet = function* (A: Float32Array, keep: ((i: number, j: number) => boolean) | null, what: number): Work<THREE.BufferGeometry> {
    const pos = new Float32Array(l * h * 3);
    const uv = new Float32Array(l * h * 2);
    const cr = new Float32Array(l * h * 2);
    const ind: number[] = [];
    for (let j = 0, k = 0; j < h; j++) {
      if (j % 16 === 0) yield;
      for (let i = 0; i < l; i++, k++) {
        pos.set([X0 + i, A[k], Z0 + j], k * 3);
        uv.set([i / L, j / H], k * 2);
        cr.set([hollow[k], what], k * 2);
        if (i + 1 < l && j + 1 < h && !cut.has(`${i},${j}`) && (!keep || keep(i, j))) ind.push(k, k + l, k + 1, k + 1, k + l, k + l + 1);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    geometry.setAttribute("cr", new THREE.BufferAttribute(cr, 2));
    geometry.setIndex(new THREE.BufferAttribute(Uint32Array.from(ind), 1));
    geometry.computeVertexNormals();
    return geometry;
  };
  const touches = (i: number, j: number) => {
    let c = 0;
    for (let k = j * l + i, q = 0; q < 4; q++) c = Math.max(c, hollow[k + (q & 1) + (q >> 1) * l]);
    if (c < 0.004) return false;
    for (let b = -1; b <= 5; b++) for (let a = -1; a <= 5; a++) if (road(X0 + i + a / 4, Z0 + j + b / 4) > THRESHOLD - 0.05) return true;
    return false;
  };
  const material = groundMaterial(photo, P.tA, P.tB, rel.cobbleBond);
  const group = new THREE.Group();
  const pose = (geometry: THREE.BufferGeometry, mat: THREE.Material, name: string, shadow = false) => {
    const mesh = new THREE.Mesh(geometry, mat);
    mesh.name = name;
    mesh.receiveShadow = true;
    mesh.castShadow = shadow;
    group.add(mesh);
    return mesh;
  }; /** Sheet cut into 64 m tiles: those out of view are not drawn. */
  const tiles = (geometry: THREE.BufferGeometry, name: string) => {
    const ix = geometry.index!.array;
    const p = geometry.attributes.position.array;
    const l2 = new Map<string, number[]>();
    for (let k = 0; k < ix.length; k += 3) {
      const c = `${Math.floor((p[ix[k] * 3] - X0) / 64)},${Math.floor((p[ix[k] * 3 + 2] - Z0) / 64)}`;
      const q = l2.get(c) ?? l2.set(c, []).get(c)!;
      q.push(ix[k], ix[k + 1], ix[k + 2]);
    }
    for (const q of l2.values()) {
      const geometry2 = new THREE.BufferGeometry();
      const b = new THREE.Box3();
      const v = new THREE.Vector3();
      for (const a of Object.keys(geometry.attributes)) geometry2.setAttribute(a, geometry.attributes[a]);
      geometry2.setIndex(new THREE.BufferAttribute(Uint32Array.from(q), 1));
      for (const k of q) b.expandByPoint(v.fromArray(p, k * 3));
      geometry2.boundingBox = b;
      geometry2.boundingSphere = b.getBoundingSphere(new THREE.Sphere());
      pose(geometry2, material, name);
    }
  };
  tiles(yield* sheet(altT, null, 0), "ground");
  yield;
  tiles(yield* sheet(altR, touches, 1), "ground-carriageway");
  yield;
  for (const r of ramps) {
    const { points, triangles } = rampCollar(r, X0, Z0);
    const geometry = new THREE.BufferGeometry();
    const position = points.flatMap(([x, zz]) => [x, sidewalk(x, zz), zz]);
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
    geometry.setAttribute(
      "uv",
      new THREE.Float32BufferAttribute(
        points.flatMap(([x, zz]) => [(x - X0) / L, (zz - Z0) / H]),
        2,
      ),
    );
    geometry.setAttribute(
      "cr",
      new THREE.Float32BufferAttribute(
        points.flatMap(() => [0, 2]),
        2,
      ),
    );
    const up = ([a, b2, c]: number[]) =>
      (points[b2][0] - points[a][0]) * (points[c][1] - points[a][1]) - (points[b2][1] - points[a][1]) * (points[c][0] - points[a][0]) < 0;
    geometry.setIndex(triangles.flatMap((t) => (up(t) ? t : [t[0], t[2], t[1]])));
    geometry.computeVertexNormals();
    pose(geometry, material, "ground-collar");
  }

  // Ground strips at the foot and top of retaining walls: they reach the wall line, without a stray slope.
  if (rel.supports.length) {
    const p: number[] = [];
    const uv: number[] = [];
    const c2: number[] = [];
    const id: number[] = [];
    const walls = rel.supports.flatMap((s) => s.p.slice(1).map((q, i) => [s.p[i], q]));
    for (const s of rel.supports)
      for (const c of [1, -1]) {
        const b0 = p.length / 3;
        aroundCorners(s.p, c).forEach(({ q, n }, i) => {
          const y = c === s.side ? q[3] : q[2];
          // In the corner between two walls, a strip stops at the other one.
          const wide = Math.min(BAND + 0.12, ...walls.map(([v, w]) => untilWall([q[0], q[1]], n, [v[0], v[1]], [w[0], w[1]])));
          [0, 0.55, 1].forEach((f) => {
            const e = f * wide;
            const x = q[0] + n[0] * e;
            const zz = q[1] + n[1] * e;
            p.push(x, f < 1 ? y : Math.abs(ground(x, zz) - y) < 1 ? ground(x, zz) : y, zz);
            uv.push((x - X0) / L, (zz - Z0) / H);
            c2.push(0, 2);
          });
          if (i)
            for (let k = 0; k < 2; k++) {
              const o = b0 + i * 3 + k;
              if (c > 0) id.push(o - 3, o, o - 2, o - 2, o, o + 1);
              else id.push(o - 3, o - 2, o, o - 2, o + 1, o);
            }
        });
      }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    geometry.setAttribute("cr", new THREE.Float32BufferAttribute(c2, 2));
    geometry.setIndex(id);
    geometry.computeVertexNormals();
    {
      const n = geometry.attributes.normal;
      let bottom = 0;
      for (let k = 0; k < n.count; k++) if (n.getY(k) < 0) bottom++;
      if (bottom > n.count / 2) {
        const attr = geometry.index!;
        for (let k = 0; k < attr.count; k += 3) {
          const t = attr.getX(k + 1);
          attr.setX(k + 1, attr.getX(k + 2));
          attr.setX(k + 2, t);
        }
        geometry.computeVertexNormals();
      }
    }
    pose(geometry, material, "ground-bands");
  }

  // Curbs: exact outline of the carriageway, granite face and chamfered edge
  const strideM = 0.25;
  const nx = Math.floor(L / strideM);
  const nz = Math.floor(H / strideM);
  const V = new Float32Array((nx + 1) * (nz + 1));
  for (let j = 0, k = 0; j <= nz; j++) {
    if (j % 16 === 0) yield;
    for (let i = 0; i <= nx; i++, k++) V[k] = road(X0 + i * strideM, Z0 + j * strideM);
  }
  const nextOf = new Map<string, [V2, V2]>();
  const key = (p: V2) => `${Math.round(p[0] * 200)},${Math.round(p[1] * 200)}`;
  for (let j = 0; j < nz; j++) {
    if (j % 32 === 0) yield;
    for (let i = 0; i < nx; i++) {
      const k = j * (nx + 1) + i;
      const a = V[k];
      const b = V[k + 1];
      const c = V[k + nx + 2];
      const d = V[k + nx + 1];
      const m4 = (a > THRESHOLD ? 1 : 0) | (b > THRESHOLD ? 2 : 0) | (c > THRESHOLD ? 4 : 0) | (d > THRESHOLD ? 8 : 0);
      if (!m4 || m4 === 15) continue;
      const x = X0 + i * strideM;
      const y = Z0 + j * strideM;
      const t = (p: number, q: number) => (THRESHOLD - p) / (q - p);
      const h0 = (): V2 => [x + t(a, b) * strideM, y];
      const d0 = (): V2 => [x + strideM, y + t(b, c) * strideM];
      const b0 = (): V2 => [x + t(d, c) * strideM, y + strideM];
      const g0 = (): V2 => [x, y + t(a, d) * strideM];
      const s = (p: V2, q: V2) => {
        if (key(p) !== key(q)) nextOf.set(key(p), [p, q]);
      };
      switch (m4) {
        case 1:
          s(g0(), h0());
          break;
        case 2:
          s(h0(), d0());
          break;
        case 3:
          s(g0(), d0());
          break;
        case 4:
          s(d0(), b0());
          break;
        case 6:
          s(h0(), b0());
          break;
        case 7:
          s(g0(), b0());
          break;
        case 8:
          s(b0(), g0());
          break;
        case 9:
          s(b0(), h0());
          break;
        case 11:
          s(b0(), d0());
          break;
        case 12:
          s(d0(), g0());
          break;
        case 13:
          s(d0(), h0());
          break;
        case 14:
          s(h0(), g0());
          break;
        case 5:
          s(g0(), h0());
          s(d0(), b0());
          break;
        case 10:
          s(h0(), d0());
          s(b0(), g0());
          break;
      }
    }
  }
  const pos: number[] = [];
  const normals: number[] = [];
  const uvb: number[] = [];
  const ib: number[] = [];
  const arrivals = new Set([...nextOf.values()].map((s) => key(s[1])));
  const departures = [...nextOf.keys()].filter((k) => !arrivals.has(k));
  for (const k0 of [...departures, ...nextOf.keys()]) {
    let s = nextOf.get(k0);
    if (!s) continue;
    let c: V2[] = [s[0]];
    while (s) {
      nextOf.delete(key(s[0]));
      c.push(s[1]);
      s = nextOf.get(key(s[1]));
    }
    if (c.length < 2) continue;
    yield;
    const loop = key(c[0]) === key(c[c.length - 1]);
    for (let k = 0; k < 2; k++)
      c = c.map((p, i) => (i && i < c.length - 1 ? [(c[i - 1][0] + 2 * p[0] + c[i + 1][0]) / 4, (c[i - 1][1] + 2 * p[1] + c[i + 1][1]) / 4] : p));
    const f: V2[] = [c[0]];
    for (let i = 1; i < c.length - 1; i++) {
      const p = f[f.length - 1];
      const n = c[i + 1];
      const q = c[i];
      const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const co = ((q[0] - p[0]) * (n[0] - q[0]) + (q[1] - p[1]) * (n[1] - q[1])) / (d * Math.hypot(n[0] - q[0], n[1] - q[1]) || 1);
      if (d > 1.5 || (co < 0.998 && d > 0.3)) f.push(q);
    }
    f.push(c[c.length - 1]);
    void loop;
    let u = 0;
    f.forEach((p, i) => {
      const a = f[Math.max(0, i - 1)];
      const b = f[Math.min(f.length - 1, i + 1)];
      const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const n: V2 = [-(b[1] - a[1]) / d, (b[0] - a[0]) / d];
      if (i) u += Math.hypot(p[0] - f[i - 1][0], p[1] - f[i - 1][1]);
      const top = tri(altT, ...p);
      const bottom = tri(altR, ...p);
      let N = n;
      if (road(p[0] + n[0] * 0.3, p[1] + n[1] * 0.3) < THRESHOLD) N = [-n[0], -n[1]];
      const q = pos.length / 3;
      for (const [o, y, ny, v] of [
        [-0.17, top + 0.004, 1, 0.31],
        [-0.03, top + 0.004, 1, 0.17],
        [0.0, top - 0.018, 0.5, 0.13],
        [0.012, bottom - 0.03, 0.05, 0],
      ]) {
        pos.push(p[0] + N[0] * o, y, p[1] + N[1] * o);
        const k = Math.hypot(1 - ny, ny);
        normals.push((N[0] * (1 - ny)) / k, ny / k, (N[1] * (1 - ny)) / k);
        uvb.push(u, v);
      }
      if (i && top - bottom > 0.004) for (let k = 0; k < 3; k++) ib.push(q - 4 + k, q - 3 + k, q + k, q + k, q - 3 + k, q + 1 + k);
    });
  }
  if (ib.length) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
    geometry.setAttribute("uvm", new THREE.Float32BufferAttribute(uvb, 2));
    geometry.setIndex(ib);
    pose(geometry, curbMaterial(), "bordures");
  }
  yield;
  // Where grass grows: greenery read on the ground photo, outside carriageway, water and hard surfaces
  const im = photo.image as CanvasImageSource & { width: number; height: number };
  const wV = Math.min(im.width, 1600);
  const hV = Math.round((wV * H) / L);
  const push = new Uint8Array(wV * hV);
  const waste = new Uint8Array(wV * hV);
  {
    const canvas = document.createElement("canvas");
    canvas.width = wV;
    canvas.height = hV;
    const context = canvas.getContext("2d", { willReadFrequently: true })!;
    const lis = (s: CanvasImageSource) => {
      context.drawImage(s, 0, 0, wV, hV);
      return context.getImageData(0, 0, wV, hV).data;
    };
    const c0 = lis(im);
    const a = lis(P.A.c);
    const b = lis(P.B.c);
    for (let k = 0, o = 0; k < push.length; k++, o += 4) {
      if (k % SLICE === 0) yield;
      const li = (v: number) => (v / 255) ** 2.2;
      const f = b[o + 1] > 115 && b[o + 2] > 115;
      const hard = Math.max(b[o], b[o + 1], b[o + 2]);
      let v = Math.max(0, Math.min(1, (li(c0[o + 1]) - Math.max(li(c0[o]), li(c0[o + 2]) * 1.02)) / 0.03));
      if (f) v = 1;
      else if (hard > 110) v = 0;
      waste[k] = f && b[o + 1] < 212 ? 1 : 0;
      if (a[o] > 60 || a[o + 2] > 60) v = 0;
      push[k] = v * 255;
    }
  }
  const readIn = (values: Uint8Array, x: number, zz: number) => {
    const i = Math.floor(((x - X0) / L) * wV);
    const j = Math.floor(((zz - Z0) / H) * hV);
    return i < 0 || j < 0 || i >= wV || j >= hV ? 0 : values[j * wV + i];
  };
  const grass = (x: number, zz: number) => readIn(push, x, zz) / 255;
  const wild = (x: number, zz: number) => readIn(waste, x, zz) === 1;
  return {
    group,
    ground,
    road,
    grass,
    wild,
    sidewalk,
    ramps,
    rampWork: drawRamps(ramps, sidewalk),
    lawns,
    rooms: [...rooms, ...workshops],
    closings: [
      ...rooms.map((room) => {
        const k = ramps.findIndex((r) => r.q === room.q);
        return closing(ramps[k], room, streets[k]);
      }),
      ...workshops.map(workshopDoor),
    ],
  };
}

const uniGrounds = (s: THREE.WebGLProgramParametersWithUniforms) => {
  s.uniforms.planC = materialMaps.groundsC;
  s.uniforms.planR = materialMaps.groundsR;
  s.uniforms.wear = materialMaps.wear;
  s.uniforms.scl = materialMaps.groundScale;
};
function curbMaterial() {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.8, side: THREE.DoubleSide });
  material.onBeforeCompile = (s) => {
    uniGrounds(s);
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec2 uvm; varying vec2 vUvM; varying vec3 vNo;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\n vUvM = uvm; vNo = normal;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec2 vUvM; varying vec3 vNo;\n${GLSL_MATERIAL}`)
      .replace(
        "#include <map_fragment>",
        `
          vec3 cM, rM, nMac = normalize(vNo);
          materialMap(vUvM, 6., 0., 0., cM, rM);
          float jo = abs(fract(vUvM.x + .5) - .5);
          diffuseColor.rgb = cM * .92 * (.82 + .3 * ha(vec2(floor(vUvM.x), 3.))) *
                             mix(.35, 1., smoothstep(.004, .010 + fwidth(vUvM.x), jo)) * mix(.55, 1., smoothstep(-.02, .09, vUvM.y));
        `,
      )
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = rM.z;")
      .replace("#include <normal_fragment_maps>", "normal = normalize((viewMatrix * vec4(localFrame(nMac, rM.xy * 2. - 1.), 0.)).xyz);");
  };
  material.userData.key = "curb";
  return applyLighting(material, { height: 5 });
}
/** Tram track: concrete of the sleepers, rusty at the edge of the rail, and steel of the rail, polished where the wheel runs. */
export function trackMaterials(): [THREE.Material, THREE.Material] {
  const done = (key: string, body: string, rug: string, metal: number, off: number) => {
    const material = new THREE.MeshStandardMaterial({
      roughness: 1,
      metalness: metal,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -off,
      polygonOffsetUnits: -off * 2,
    });
    material.onBeforeCompile = (s) => {
      uniGrounds(s);
      s.vertexShader = s.vertexShader
        .replace("#include <common>", "#include <common>\nattribute vec2 uvm; varying vec2 vUvM; varying vec3 vNo;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\n vUvM = uvm; vNo = vec3(0., 1., 0.);");
      s.fragmentShader = s.fragmentShader
        .replace("#include <common>", `#include <common>\nvarying vec2 vUvM; varying vec3 vNo;\n${GLSL_MATERIAL}`)
        .replace(
          "#include <map_fragment>",
          `
            vec3 cM, rM, nMac = vec3(0., 1., 0.);
            vec2 P = vec2(vML.x, -vML.z);
            materialMap(P, 2., 0., 0., cM, rM);
            vec3 g1 = texture2D(wear, P / 5.3).rgb, g2 = texture2D(wear, P.yx / 1.9 + .3).rgb;
            float bV = abs(vUvM.x);
            ${body}
          `,
        )
        .replace("#include <roughnessmap_fragment>", `float roughnessFactor = ${rug};`)
        .replace(
          "#include <normal_fragment_maps>",
          `normal = normalize((viewMatrix * vec4(localFrame(nMac, (rM.xy * 2. - 1.) * ${metal ? ".12" : "1."}), 0.)).xyz);`,
        );
    };
    material.userData.key = key;
    return applyLighting(material, { fixed: "ground" });
  };
  return [
    done(
      "longrine",
      `
        diffuseColor.rgb = mix(vec3(dot(cM, vec3(.3, .6, .1))), cM, .45) * (.40 + .20 * g1.g + .16 * g2.g);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.105, .072, .052) * (.7 + .6 * g2.g), .58 * exp(-max(bV - .075, 0.) * 34.));
        float jV = abs(fract(vUvM.y / 3. + .5) - .5) * 3.;
        diffuseColor.rgb *= mix(.45, 1., smoothstep(.004, .010 + fwidth(vUvM.y), jV));
      `,
      "rM.z",
      0,
      5,
    ),
    done(
      "rail",
      `
        float poli = smoothstep(.052, .040, abs(vUvM.x) + (g2.g - .5) * .008);
        diffuseColor.rgb = mix(vec3(.13, .085, .06) * (.7 + .6 * g2.g), vec3(.60, .60, .61), poli);
      `,
      "mix(.74, .16 + .16 * g1.g, poli)",
      1,
      6,
    ),
  ];
}
/** Ground: tarmac, asphalt, cobbles, concrete, slabs, grass; wear, cracks, patches, manholes; wet at night. */
function groundMaterial(photo: THREE.Texture, texture: THREE.Texture, texture2: THREE.Texture, cobbles: Surveys["cobbleBond"]) {
  const largeCobbles = cobbles
    ? `mix(1., ${cobbles.scale.toFixed(3)}, step(P.x, ${cobbles.west.toFixed(2)}) * step(${cobbles.south.toFixed(2)}, P.y))`
    : "1.";
  const material = new THREE.MeshStandardMaterial({ map: photo, roughness: 1 });
  material.onBeforeCompile = (s) => {
    uniGrounds(s);
    s.uniforms.planA = { value: texture };
    s.uniforms.planB = { value: texture2 };
    for (const k of ["wet", "time"] as const) s.uniforms[k] = shared[k];
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec2 cr; varying vec2 vCr; varying vec3 vNo;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\n vCr = cr; vNo = normal;");
    s.fragmentShader = s.fragmentShader
      .replace(
        "#include <common>",
        `
          #include <common>
          varying vec2 vCr;
          varying vec3 vNo;
          uniform sampler2D planA, planB;
          uniform float time;
          ${GLSL_MATERIAL}
          vec4 adouci(sampler2D t, vec2 u) {
            vec2 s = vec2(textureSize(t, 0)), p = u * s - .5, f = fract(p), i = p - f, o = 1. - f, w0 = o * o * o / 6.,
                 w1 = (4. - 6. * f * f + 3. * f * f * f) / 6., w3 = f * f * f / 6., w2 = 1. - w0 - w1 - w3, g0 = w0 + w1, g1 = w2 + w3,
                 a = (i - .5 + w1 / g0) / s, b = (i + 1.5 + w3 / g1) / s;
            return (texture2D(t, a) * g0.x + texture2D(t, vec2(b.x, a.y)) * g1.x) * g0.y +
                   (texture2D(t, vec2(a.x, b.y)) * g0.x + texture2D(t, b) * g1.x) * g1.y;
          } // surface edges without jaggies
          float bs(vec2 p) {
            vec2 i = floor(p), f = fract(p);
            f = f * f * (3. - 2. * f);
            return mix(mix(ha(i), ha(i + vec2(1, 0)), f.x), mix(ha(i + vec2(0, 1)), ha(i + vec2(1, 1)), f.x), f.y);
          }
          /** Rain rings in puddles: one drop per cell and per cycle. */
          vec2 discs(vec2 P, float t) {
            vec2 s = vec2(0.);
            for (int k = 0; k < 2; k++) {
              vec2 q = P * (k == 0 ? 2.6 : 4.1) + float(k) * 7.3, c = floor(q), f = fract(q);
              float h = ha(c + float(k) * 31.), T = t * 1.35 + h * 9., n = floor(T), a = T - n;
              vec2 o = vec2(ha(c + n * 1.7), ha(c.yx + n * 2.3)) * .5 + .25, d = f - o;
              float l = length(d), e = (l - a * .24) * 42.;
              s += d / max(l, 1e-3) * sin(e) * exp(-e * e * .16) * (1. - a) * .22;
            }
            return s;
          }
          /** Sandstone cobbles laid in rows perpendicular to the quay, surveyed on a straightened photo: 18 cm by 20, soil and grass joints. */
          void cobbles(vec2 P, vec2 dx, vec2 dy, vec3 u1, vec3 u2, out vec3 c, out vec3 r) {
            float gE = ${largeCobbles};
            P /= gE;
            dx /= gE;
            dy /= gE;
            const vec2 ax = vec2(.4556, -.8902), ay = vec2(-.8902, -.4556);
            vec2 W = abs(vec2(dot(dx, ax), dot(dx, ay))) + abs(vec2(dot(dy, ax), dot(dy, ay)));
            float w = max(W.x, W.y);
            vec2 q = vec2(dot(P, ax), dot(P, ay)) + (vec2(bs(P * .55), bs(P * .55 + 9.)) - .5) * .045;
            float ro = q.x / .178, j = floor(ro), l = .182 + .075 * ha(vec2(j, 3.)), s = q.y / l + 9. * ha(vec2(j, 7.)), i = floor(s);
            if (s < i + (ha(vec2(i, j)) - .5) * .42)
              i -= 1.;
            else if (s > i + 1. + (ha(vec2(i + 1., j)) - .5) * .42)
              i += 1.;
            float g = i + (ha(vec2(i, j)) - .5) * .42, d = i + 1. + (ha(vec2(i + 1., j)) - .5) * .42, id = ha(vec2(i * 3.7 + 1., j * 1.9)),
                  i2 = ha(vec2(j * 5.3, i + 11.));
            vec2 k = vec2((fract(ro) - .5) * .178, (s - (g + d) * .5) * l), b = vec2(.089, (d - g) * l * .5) - .008 - .009 * i2,
                 a = abs(k) - b + .046;
            float e = length(max(a, 0.)) + min(max(a.x, a.y), 0.) - .046 + (u2.g - .5) * .016 + (bs(P * 7.3 + id * 9.) - .5) * .022,
                  far = smoothstep(.022, .085, w), loi2 = smoothstep(.10, .34, w);
            vec2 s2 = vec2(1.) - smoothstep(-.004 - W * .55, vec2(.005) + W * .55, abs(k) - b);
            s2 = mix(s2, vec2(.93), smoothstep(vec2(.06), vec2(.17), W));
            float pi = mix(1. - smoothstep(-.003 - w * .6, .004 + w * .6, e), s2.x * s2.y,
                           smoothstep(.006, .020, w)); // the joint stays sharp in the direction the view allows, as on a photo
            vec3 t = id < .34   ? vec3(.212, .188, .172)
                     : id < .62 ? vec3(.186, .172, .164)
                     : id < .84 ? vec3(.206, .180, .164)
                                : vec3(.236, .212, .196);
            t = mix(t * (.78 + .42 * i2) * mix(vec3(1.), vec3(1.05, .985, .93), step(.55, ha(vec2(i * 1.3, j * 7.1)))),
                    vec3(.206, .184, .168), loi2);
            float nv = clamp(log2(w * 2200.), 0., 9.), z0 = textureLod(wear, P / .24, nv).r;
            vec2 gz = vec2(textureLod(wear, P / .24 + vec2(.012, 0.), nv).r, textureLod(wear, P / .24 + vec2(0., .012), nv).r) - z0;
            t *= (.70 + .62 * u2.g) *
                 mix((.58 + .84 * z0) * mix(.80, 1.03, smoothstep(.0, .034, -e)), 1., far); /* grain of the stone, dirty edges */
            vec3 jo = mix(mix(vec3(.120, .104, .086), vec3(.176, .156, .136), smoothstep(.42, .62, u2.r)), vec3(.074, .090, .040),
                          smoothstep(.50, .66, u1.g * .62 + u2.b * .3 + .1 * i2));
            c = mix(jo, t, pi);
            vec2 v = a.x > a.y ? vec2(sign(k.x), 0.) : vec2(0., sign(k.y));
            v = mix(v, k / max(length(k), .001), .35) * smoothstep(-.044, .004, e) * (1. - far) * .21 +
                (vec2(id, i2) - .5) * .06 * (1. - far);
            vec2 vP = ax * v.x + ay * v.y - gz * 1.15 * (1. - far) * pi;
            r = vec3(.5 + .5 * clamp(vP, -1., 1.), mix(.95, .54 + .3 * z0, pi));
          }
          /** Concrete pavers of a tram stop or of a square, 10 cm by 20, each row shifted by half. \`h\`: heading of the street they are laid across. */
          void pavers(vec2 P, vec2 dx, vec2 dy, float h, vec3 u2, out vec3 c, out vec3 r) {
            vec2 ax = vec2(cos(h), -sin(h)), ay = vec2(-ax.y, ax.x), q = vec2(dot(P, ax), dot(P, ay));
            float w = sqrt(length(dx) * length(dy)), j = floor(q.x / .1), s = q.y / .2 + .5 * mod(j, 2.), id = ha(vec2(floor(s) * 3.1, j * 1.7));
            vec2 k = vec2((fract(q.x / .1) - .5) * .1, (fract(s) - .5) * .2), a = vec2(.05, .1) - abs(k);
            float e = min(a.x, a.y), far = smoothstep(.02, .07, w), joint = mix(1. - smoothstep(.002, .005 + w * .7, e), .12, far);
            float patch1 = texture2D(wear, P / 2.1).g, patch2 = texture2D(wear, P.yx / .7 + .3).g;
            c = mix(vec3(.255, .248, .236), vec3(.345, .335, .32), mix(id, .5, far)) * (.66 + .36 * u2.g + .34 * patch1 + (patch2 - .44) * .4);
            c = mix(c, vec3(.15, .138, .118), joint * .8);
            vec2 n = (a.x < a.y ? vec2(sign(k.x), 0.) : vec2(0., sign(k.y))) * (1. - smoothstep(0., .008, e)) * (1. - far) * .5;
            r = vec3(.5 + .5 * clamp(ax * n.x + ay * n.y + (vec2(id, ha(vec2(j, floor(s)))) - .5) * .03 * (1. - far), -1., 1.), .72 + .2 * joint);
          }
        `,
      )
      .replace(
        "#include <map_fragment>",
        `
          #include <map_fragment>
          vec4 vA = length(vViewPosition) < 32. ? adouci(planA, vMapUv) : texture2D(planA, vMapUv), vB = adouci(planB, vMapUv);
          float side = step(.5, vCr.y);
          if (vCr.y < 1.5) {
            if (vA.b > .5) discard;
            if (side > .5 ? vA.r < (vCr.x > .05 ? .3 : ${THRESHOLD}) : (vA.r > ${THRESHOLD} && vCr.x > .008)) discard;
          } // the carriageway continues under the curb: no gap at the foot of the stone
          vec3 o = diffuseColor.rgb, nMac = normalize(vNo);
          vec2 P = vec2(vML.x, -vML.z);
          float dM = length(vViewPosition), near = 1. - .55 * smoothstep(120., 380., dM), end = 1. - smoothstep(9., 34., dM);
          vec3 g1 = texture2D(wear, P / 13.).rgb, g2 = texture2D(wear, P.yx / 4.7 + .37).rgb, g3 = texture2D(wear, P / 47. + .13).rgb;
          float rt = max(side * step(vCr.y, 1.5), smoothstep(${THRESHOLD} - .02, ${THRESHOLD} + .02, vA.r)), can = rt * (1. - smoothstep(.86, .95, vA.r)),
                bor = (1. - rt) * smoothstep(.22, .4, vA.r) * smoothstep(.0, .02, vCr.x);
          float green = smoothstep(.0, .03, o.g - max(o.r, o.b * 1.02)) * (1. - rt) * (1. - bor), hard = max(vB.r, max(vB.g, vB.b));
          green *= 1. - smoothstep(.3, .6, hard) * .95;
          bool soilF = vB.r > .45 && vB.b > .45, grassF = vB.g > .45 && vB.b > .45, wildF = grassF && vB.g < .83;
          if (rt < .5 && bor < .5) {
            if (grassF)
              green = 1.;
            else if (soilF)
              green = 0.;
          }
          bool bitF = hard > .25 && hard < .46 && min(vB.r, min(vB.g, vB.b)) > .25;
          if (bitF) green = 0.;
          bool bay = vB.r > .6 && vB.g > .3 && vB.g < .6 && vB.b < .3, paveF = vB.r > .36 && abs(vB.g - .863 * vB.r) < .13 && vB.b < .5 * vB.r;
          float lay = rt > .5 ? (bay ? 3. : 0.) : bor > .5 ? 6. : bitF ? 0. : soilF ? 5. : grassF ? 1. : vB.r > .45 ? 3. : vB.g > .45 ? 2. : vB.b > .45 ? 7. : 1.;
          if (can > .5) lay = 1.;
          vec3 cM, rM;
          materialMap(P, lay, step(lay, 1.5), g1.g * .5 + g2.g * .5, cM, rM);
          vec2 dPx = dFdx(P), dPy = dFdy(P);
          float lu = dot(o, vec3(.3, .6, .1)), avg = lay < .5    ? .078
                                                     : lay < 1.5 ? .165
                                                     : lay < 2.5 ? .245
                                                     : lay < 3.5 ? (paveF ? .31 : .185)
                                                     : lay < 5.5 ? .11
                                                                 : .29;
          if (abs(lay - 3.) < .5) {
            float gr = dot(cM, vec3(.3, .6, .1)) / .185;
            if (paveF)
              pavers(P, dPx, dPy, floor(vB.b / vB.r * ${((255 / HALF_TURN) * 36).toFixed(1)} + .5) * ${(Math.PI / 36).toFixed(5)}, g2, cM, rM);
            else {
              cobbles(P, dPx, dPy, g1, g2, cM, rM);
              cM *= mix(1., clamp(gr, .5, 1.6), .22 * (1. - smoothstep(6., 22., dM)));
            }
          }
          if (lay > .5 && lay < 1.5 && can < .5) {
            float mT = .15;
            cM = mix(cM, vec3(mT) * vec3(1.04, 1., .95), .22);
          } // poured asphalt of the sidewalks: finer grain than the tarmac
          // Real brightness and tint of the ground, read on the shadow-free aerial photo
          {
            float target = mix(avg * (lay < 1.5 ? .85 : 1.), max(.94 * pow(lu, 1.35), avg * .55), lay < .5 ? .45 : lay < 1.5 ? .8 : .55);
            cM *= target / avg * (lay < .5 ? 1.24 : lay < 1.5 ? .9 : 1.);
            vec3 tO = clamp(o / max(lu, .02), .78, 1.28);
            tO.g = min(tO.g, max(tO.r, tO.b) * 1.01);
            cM *= mix(vec3(1.), tO, (lay < 1.5 ? .30 : .55) * (1. - rt));
          }
          if (bitF && lay < .5) cM *= mix(.72, 1.35, smoothstep(.30, .39, hard));
          cM *= 1. + (g1.g - .5) * .34 + (g3.g - .5) * .3 + (g2.g - .5) * .16;
          if (abs(lay - 2.) < .5) cM = mix(vec3(dot(cM, vec3(.3, .6, .1))), cM, .42) * vec3(1.035, 1., .935); // quay slabs: beige grey
          // Mottling, stains and gravel: the surface is never uniform
          if (lay < 2.5) {
            float g4 = texture2D(wear, P / 1.55 + .71).g, g5 = texture2D(wear, P.yx / .43 + .2).g,
                  ta = smoothstep(.66, .80, texture2D(wear, P / 3.9 + .11).g) * smoothstep(.45, .7, g3.g + .1);
            cM *= 1. + (g4 - .44) * .46 * near + (g5 - .44) * .50 * (1. - smoothstep(10., 45., dM));
            cM *= 1. - .30 * ta;
          }
          // Bituminous surfaces: chips of stone in black binder, coarse and bare on the carriageway, fine and pale on the sidewalk
          float step1 = sqrt(length(dPx) * length(dPy)), grit = (1. - smoothstep(.006, .017, step1)) * step(lay, 1.5) * (1. - can);
          if (lay < 1.5 && can < .5) {
            // The same chips, melted by distance: a speckle that stays visible across the street
            float s1 = 1. - smoothstep(.012, .05, step1), s2 = 1. - smoothstep(.006, .022, step1);
            if (s1 > .01) cM *= 1. + (bs(P * 23.) - .5) * .55 * s1 + (bs(vec2(P.x * .8 - P.y * .6, P.x * .6 + P.y * .8) * 57.) - .5) * .7 * s2;
          }
          if (grit > .01) {
            bool drive = rt > .5 || bitF;
            float size = drive ? .017 : .0095, base = dot(cM, vec3(.3, .6, .1));
            vec3 seen = cM * (drive ? .50 : .74);
            vec2 lean = vec2(0.);
            for (int k = 0; k < 2; k++) {
              vec2 q = (k == 0 ? P : vec2(P.x * .8 - P.y * .6, P.x * .6 + P.y * .8) * 1.37 + 3.7) / size, c = floor(q),
                   o = (vec2(ha(c + 11.3), ha(c + 47.1)) - .5) * .5, f = fract(q) - .5 - o;
              float id = ha(c + 83.7), round1 = .24 + .20 * id, d = length(f * vec2(1., .72 + .5 * ha(c + 5.9))),
                    chip = (1. - smoothstep(round1 - .10, round1, d)) * step(.16, id);
              vec3 hue = mix(vec3(.82, .92, 1.06), vec3(1.14, 1., .84), ha(c + 29.4));
              seen = mix(seen, cM * hue * (drive ? mix(.75, 2.5, pow(ha(c + 61.8), 2.2)) : mix(.80, 1.65, pow(ha(c + 61.8), 1.8))), chip);
              lean = mix(lean, f / round1, chip);
            }
            cM = mix(cM, seen, grit);
            rM.xy = clamp(rM.xy + lean * (drive ? .20 : .10) * grit, 0., 1.);
            rM.z = mix(rM.z, .9, grit * .5);
          }
          // Carriageway: tarmac patches, sealed cracks, tire tracks, cast iron covers
          vec2 cel = floor(P / vec2(11., 8.)), lo = fract(P / vec2(11., 8.)) * vec2(11., 8.);
          float hc = ha(cel + 7.), an = ha(cel + 3.) * .5 - .25;
          vec2 ce = vec2(3.5 + 4. * ha(cel + 1.), 2.5 + 3. * ha(cel + 2.)), re = lo - ce;
          re = mat2(cos(an), -sin(an), sin(an), cos(an)) * re;
          vec2 dr = abs(re) - (ha(cel + 9.) > .5 ? vec2(2.2 + 2.2 * ha(cel + 5.), .28 + .2 * ha(cel + 6.)) : vec2(.6 + 1.6 * ha(cel + 5.), .4 + .9 * ha(cel + 6.)));
          float rp = max(dr.x, dr.y);
          if (lay < 1.5 && can < .5) {
            float w = fwidth(rp) + .01;
            if (hc > (rt > .5 ? .74 : .88)) {
              float dn = 1. - smoothstep(-w, w, rp), tone = ha(cel + 13.);
              cM *= mix(1., tone > .5 ? .60 + .3 * ha(cel + 17.) : 1.06 + .2 * tone, dn);
              rM.xy = mix(rM.xy, vec2(.5), dn * .35);
              float jt = (1. - smoothstep(.018, .034 + w, abs(rp + (g2.r - .5) * .03))) * smoothstep(.15, .5, g2.g + .2);
              jt *= step(.45, ha(cel + 19.));
              cM = mix(cM, vec3(.014), jt * .85);
              rM.z = mix(rM.z, .38, jt);
            }
            float fi = max(max(g1.b, texture2D(wear, P / 6.1 + .5).b),
                           max(texture2D(wear, P.yx / 8.7 + .21).b, texture2D(wear, P / 4.3 + .77).b * .7)) *
                       smoothstep(.16, .48, g3.g + .12),
                  fk = smoothstep(.30, .62, fi) * (1. - .75 * smoothstep(.72, .95, fi)) * near;
            cM = mix(cM, cM * .30, fk * .9);
            rM.z = mix(rM.z, .6, fk * step(.45, g3.r));
          }
          float seam = bs(P * .11 + 3.), wide = abs(seam - .5) / max(length(vec2(dFdx(seam), dFdy(seam))) / max(step1, 1e-5), .02);
          if (rt > .5) {
            // Long cracks closed with a wavy band of tar
            float tar = (1. - smoothstep(.030, .042 + step1, wide + (g2.g - .5) * .02)) * smoothstep(.40, .52, bs(P * .031 + 9.)) * (1. - smoothstep(18., 60., dM));
            cM = mix(cM, vec3(.018, .018, .019), tar * .85);
            rM.z = mix(rM.z, .72, tar);
            rM.xy = mix(rM.xy, vec2(.5), tar * .7);
            cM *= 1. - .16 * smoothstep(.45, .8, g3.r);
            if (can > .5) {
              vec2 pv = abs(fract(P / vec2(.18, .13)) - .5);
              cM *= .8;
            }
            vec2 tc = floor(P / 17.), tp = (fract(P / 17.) - .3 - .4 * vec2(ha(tc + 21.), ha(tc + 22.))) * 17.;
            float td = length(tp);
            if (td < .34 && ha(tc + 23.) > .45) {
              vec2 q = abs(fract(tp / .07) - .5);
              float f = step(.3, max(q.x, q.y));
              cM = vec3(.075, .07, .066) * (.7 + .6 * f) * (.8 + .5 * g2.g);
              rM = vec3(.5, .5, .42 + .2 * f);
              if (td > .305) cM = vec3(.03);
            }
          } else if (lay < 1.5) {
            cM *= 1. - .22 * smoothstep(.86, .89, bs(P * 14.)) * smoothstep(.5, .75, g2.g) * end;
            vec2 tc = floor(P / 13.), tp = abs((fract(P / 13.) - .3 - .4 * vec2(ha(tc + 31.), ha(tc + 32.))) * 13.);
            float e = max(tp.x - .42, tp.y - .3);
            if (e < 0. && ha(tc + 33.) > .6) {
              cM = mix(vec3(.17, .165, .155), vec3(.06), step(-.02, e) + step(tp.x, .006)) * (.75 + .5 * g2.g);
              rM.z = .6;
            }
          }
          if (lay > 1.5 && lay < 2.5 && vB.g > .9) {
            float jo = abs(fract((P.x * .72 + P.y * .69) / 3.9) - .5) * 3.9;
            cM *= mix(.4, 1., smoothstep(.006, .014 + fwidth(jo), jo));
            cM *= 1. - .14 * smoothstep(.5, .9, g1.r);
          }
          if (green > .02 && rt < .5) {
            vec3 cH, rH;
            materialMap(P, 4., 1., g2.g, cH, rH);
            vec3 cT, rT;
            materialMap(P, 5., 0., 0., cT, rT);
            float te = smoothstep(.70, .84, g1.g * .6 + g2.g * .4);
            if (wildF) {
              te = max(te, smoothstep(.40, .56, g1.g * .45 + g2.g * .55));
              cH *= .72;
            } else
              te *= .3;
            cH = mix(cH * mix(vec3(1.), clamp(o / vec3(.06, .085, .03), .6, 1.7), wildF ? .4 : .15), cT, te * .8);
            float gH = dot(cH, vec3(.3, .6, .1));
            if (wildF)
              cH = mix(vec3(gH), cH, .70) * vec3(1.10, .98, .92);
            else {
              // A lawn that is mown and watered by the rain: green, a little lighter where the mower turned, with clover in flower.
              cH = gH * mix(vec3(.78, 1.42, .34), vec3(1.02, 1.36, .42), smoothstep(.35, .7, g3.g)) * mix(.86, 1.12, g2.g);
              vec2 q = P / .11, c = floor(q), at = fract(q) - .2 - .6 * vec2(ha(c + 11.), ha(c + 17.));
              float many = smoothstep(.50, .72, bs(P * .55) * .7 + bs(P * 1.9) * .3);
              cH = mix(cH, vec3(.62, .60, .54), step(ha(c + 29.), many * .20) * smoothstep(.17, .11, length(at)) * end);
            }
            rH = mix(rH, rT, te);
            float k = smoothstep(.25, .6, green + (g2.g - .5) * .5);
            cM = mix(cM, cH, k);
            rM = mix(rM, rH, k);
          }
          // Edges: gutter full of dust and leaves, sidewalk dirty along the curb and at the foot of walls, chewing gum
          {
            float gr = texture2D(wear, P / .62).g, gm = texture2D(wear, P.yx / 1.9 + .6).g,
                  cr = rt * smoothstep(.985, .84, vA.r) * step(vCr.y, 1.5), pi = vA.g * (1. - rt) * (lay < 4.5 && lay > 3.5 ? 0. : 1.),
                  bt = (1. - rt) * smoothstep(.02, .30, vA.r) * (1. - bor);
            float sa =
                clamp(cr * (.24 + 1.1 * (gm - .35)) + smoothstep(.10, .85, pi) * (.62 + 1.2 * (gm - .45)) + bt * .30 * gm, 0., 1.) * near;
            vec3 te = mix(vec3(.052, .044, .034), vec3(.105, .092, .074), smoothstep(.35, .75, gr));
            te = mix(te, vec3(.050, .060, .024), smoothstep(.52, .74, gm * .6 + g1.g * .4) * .6 * step(.02, pi));
            cM = mix(cM, te, sa * .78);
            rM.z = mix(rM.z, .97, sa);
            rM.xy = mix(rM.xy, vec2(.5), sa * .4);
            if (rt < .5 && bor < .5 && end > .02 && abs(lay - 3.) > .5 && lay < 7.5 && green < .2) {
              vec2 q = P / .46, c = floor(q), o = (vec2(ha(c + 51.), ha(c + 67.)) - .5) * .7, f = fract(q) - .5 - o;
              float ra = .009 + .013 * ha(c + 83.), l = length(f * vec2(1., .8 + .4 * ha(c + 5.)));
              cM *= 1. - .55 * step(.60, ha(c + 91.)) * smoothstep(.012, .0, l - ra) * end * smoothstep(.25, .6, g3.r + .2);
            }
          }
          diffuseColor.rgb = mix(o * .92, cM, near);
          float dure = 1. - green, rig = rt * (1. - smoothstep(.80, 1., vA.r)),
                fl = smoothstep(.43, .60, bs(P * .16) * .6 + bs(P * .53) * .28 + g2.g * .14 + (g1.r - .5) * .06 + rig * .12) * dure *
                     wet,
                hum = wet * dure * mix(.90, 1., fl);
          diffuseColor.rgb *= 1. - .60 * hum;
        `,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        "float roughnessFactor = mix(mix(.95, rM.z, near), mix(.22 + .16 * (rM.z - .8) + .10 * (g2.g - .5), .035, fl), hum);",
      )
      .replace(
        "#include <normal_fragment_maps>",
        `
          vec3 nG = localFrame(nMac, (rM.xy * 2. - 1.) * near * (1. - .97 * fl) * (1. - .45 * hum) +
                                     (fl > .02 && dM < 26. ? discs(P, time) * fl * (1. - smoothstep(12., 26., dM)) : vec2(0.)));
          normal = normalize((viewMatrix * vec4(nG, 0.)).xyz);
        `,
      )
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>`);
  };
  material.userData.key = "ground";
  return applyLighting(material, { fixed: "ground" });
}
