import * as THREE from "three";
import type { Zone } from "../../data/zone.ts";
import { applyLighting } from "../../rendering/atmosphere.ts";
import type { V2 } from "../../shared/coordinates.ts";
import { inRing } from "../../shared/geometry.ts";
import { box, cylinder, drawing, type Pose, parts, repeat, text } from "../helpers3d.ts";
import { planMaterial } from "./furniture.ts";
import type { Line } from "./network.ts";
import { clearGlass, poster, type Shelter } from "./shelter.ts";

/** Top of a platform above the ground in its middle, in meters. */
const PLATFORM = 0.29;
/** Half length of a shelter, and room behind it, in meters. */
const HALF = 2.3;
const BACK = 0.75;

/** Tram platforms of the map, with the height of their top. */
export const platforms = (zone: Zone, ground: (x: number, z: number) => number) =>
  zone.osm
    .filter((o) => o.tags.railway === "platform" && o.pts.length > 3)
    .map(({ pts }) => {
      const center: V2 = [0, 1].map((k) => pts.reduce((sum, p) => sum + p[k] / pts.length, 0)) as V2;
      return { pts, center, top: ground(...center) + PLATFORM };
    });

/** The same ground with the platforms on it: whoever drives or walks there climbs onto them. */
export function withPlatforms(slabs: { pts: V2[]; top: number }[], ground: (x: number, z: number) => number) {
  if (!slabs.length) return ground;
  const boxes = slabs.map(({ pts, top }) => {
    const [xs, zs] = [pts.map((p) => p[0]), pts.map((p) => p[1])];
    return { pts, top, x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
  });
  return (x: number, z: number) => {
    const y = ground(x, z);
    for (const b of boxes) if (x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1 && b.top > y && b.top - y < 1 && inRing([x, z], b.pts)) return b.top;
    return y;
  };
}

/** A tram shelter surveyed from the sky: its middle, and whether it is one of the long ones, with plans and a ticket machine. */
export interface ShelterSurvey {
  name: string;
  at: V2;
  long?: boolean;
}
/** Where the shelters of a tram stop go: where a survey saw them, or on the mapped platforms, their back to the street and open to the tracks. */
export function tramShelters(
  zone: Zone,
  trams: Line[],
  ground: (x: number, z: number) => number,
  surveys: ShelterSurvey[] = [],
): { p: V2; y: number; heading: number; long?: boolean }[] {
  return platforms(zone, ground).flatMap(({ pts, center, top: y }) => {
    const line = trams.slice().sort((a, b) => a.chainage(center).d - b.chainage(center).d)[0];
    if (!line) return [];
    const { s, d } = line.chainage(center);
    const q = line.en(s);
    const side = -Math.sin(q.heading) * (center[0] - q.x) + Math.cos(q.heading) * (center[1] - q.z) > 0 ? 1 : -1;
    /** Point of the platform `along` meters after its middle, `aside` meters from the track. */
    const at = (along: number, aside: number): V2 => {
      const a = line.en(s + along);
      return [a.x - Math.sin(a.heading) * aside * side, a.z + Math.cos(a.heading) * aside * side];
    };
    const seen = surveys.filter(
      ({ at: p }) =>
        Math.hypot(p[0] - center[0], p[1] - center[1]) < 40 &&
        Math.abs(-Math.sin(q.heading) * (p[0] - center[0]) + Math.cos(q.heading) * (p[1] - center[1])) < 3,
    );
    if (seen.length) return seen.map(({ at: p, long }) => ({ p, y, long, heading: line.en(line.chainage(p).s).heading - (Math.PI / 2) * side }));
    // As far from the track as the platform allows, over the whole length of the shelter.
    const holds = (along: number, aside: number) => [-HALF, 0, HALF].every((k) => inRing(at(along + k, aside), pts));
    const spots = [-11, 11, 0].flatMap((along) => {
      let aside = 0;
      for (let e = d - 2; e < d + 4; e += 0.1) if (holds(along, e)) aside = e;
      return aside > 2.4 ? [{ along, aside: aside - BACK }] : [];
    });
    // Two shelters on a long platform, one in the middle of a short one.
    const kept = spots.filter((o) => o.along !== 0).length ? spots.filter((o) => o.along !== 0) : spots;
    return kept.map(({ along, aside }) => ({ p: at(along, aside), y, heading: line.en(s + along).heading - (Math.PI / 2) * side }));
  });
}

/** Number and color of the line, from the tracks: "Tram T8" gives T8. */
function lineOf(zone: Zone) {
  const tags = zone.osm.find((o) => o.tags.railway === "tram" && /\bT\s?\d+/.test(o.tags.name ?? ""))?.tags;
  return {
    number: tags?.name.match(/\bT\s?\d+\w?/)?.[0].replace(" ", "") ?? "T",
    color: /^#[0-9a-f]{6}$/i.test(tags?.colour ?? "") ? tags!.colour : "#2f6f8f",
  };
}

type Piece = [THREE.BufferGeometry, number];
const STEEL = 0x8d9294;
const PALE = 0xb4b9bb;
const DARK = 0x3b4044;
const WOOD = 0x9c5a3c;

/** Tube between two points. */
function tube(a: [number, number, number], b: [number, number, number], r: number, n = 10) {
  const [from, to] = [new THREE.Vector3(...a), new THREE.Vector3(...b)];
  const way = to.clone().sub(from);
  return new THREE.CylinderGeometry(r, r, way.length(), n)
    .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), way.normalize()))
    .translate(...(from.add(to).multiplyScalar(0.5).toArray() as [number, number, number]));
}
/** Thin metal wing over the platform: low at the back, it curls up toward the tracks. */
function wing(long: number): Piece[] {
  const profile: V2[] = [
    [-1.0, 2.5],
    [-0.2, 2.56],
    [0.6, 2.66],
    [1.15, 2.8],
    [1.4, 2.94],
  ];
  const pieces: Piece[] = [];
  for (let k = 1; k < profile.length; k++) {
    const [[x0, y0], [x1, y1]] = [profile[k - 1], profile[k]];
    const [wide, tilt] = [Math.hypot(x1 - x0, y1 - y0) + 0.02, Math.atan2(y1 - y0, x1 - x0)];
    const deck = (y: number, thick: number) =>
      box(wide, thick, long)
        .rotateZ(tilt)
        .translate((x0 + x1) / 2, (y0 + y1) / 2 + y, 0);
    pieces.push([deck(0.09, 0.07), STEEL], [deck(0.045, 0.012), 0xd3d7d8]);
  }
  pieces.push([box(0.05, 0.15, long + 0.02, 1.41, 3.0, 0), PALE]);
  return pieces;
}
/** Round post that opens like a Y to hold the two beams of the roof. */
const post = (z: number): Piece[] => [
  [cylinder(0.1, 0.1, 0.95, -0.42, 0, z, 14), DARK],
  [cylinder(0.092, 0.092, 1.1, -0.42, 0.95, z, 14), STEEL],
  [tube([-0.42, 2.0, z], [-0.86, 2.5, z], 0.062), STEEL],
  [tube([-0.42, 2.0, z], [0.62, 2.62, z], 0.062), STEEL],
];
/** Bench of reddish wood, without a back. */
const bench = (x: number, z: number, long: number): Piece[] => [
  [box(0.44, 0.055, long / 2 - 0.02, x, 0.462, z - long / 4), WOOD],
  [box(0.44, 0.055, long / 2 - 0.02, x, 0.462, z + long / 4), WOOD],
  ...[-0.36, 0.36].flatMap((k): Piece[] => [
    [cylinder(0.05, 0.05, 0.4, x, 0, z + k * long, 10), PALE],
    [box(0.34, 0.035, 0.09, x, 0.42, z + k * long), PALE],
  ]),
];
/** Where things stand under a long shelter, along the platform. */
const PLANS = [-3.75, -2.5];
const MACHINE = 1.6;

/** Steel and wood of a shelter. A short one has a bench; a long one also has two plans and a ticket machine. */
function frame(long: boolean) {
  const half = long ? 5 : 2.6;
  const posts = long ? [-4.55, 0, 4.55] : [-2.15, 2.15];
  const pieces: Piece[] = [...wing(half * 2), ...posts.flatMap(post)];
  for (const [x, y] of [
    [-0.86, 2.5],
    [0.62, 2.62],
  ]) {
    pieces.push([tube([x, y, -half + 0.12], [x, y, half - 0.12], 0.065), STEEL]);
    for (const end of [-1, 1])
      pieces.push([new THREE.CylinderGeometry(0.1, 0.1, 0.09, 14).rotateX(Math.PI / 2).translate(x, y, end * (half - 0.12)), PALE]);
  }
  // Foot of the glass wall, a sloping sill on the side of the street, and its two rails.
  pieces.push([box(0.16, 0.2, half * 2 - 0.5, -0.66, 0.1, 0), PALE], [box(0.04, 0.05, half * 2 - 0.5, -0.6, 2.2, 0), STEEL]);
  for (let z = -half + 0.25; z <= half; z += (half * 2 - 0.5) / (long ? 6 : 3)) pieces.push([box(0.035, 2.0, 0.04, -0.6, 1.2, z), STEEL]);
  pieces.push(...bench(-0.24, long ? 3.2 : 0.55, 2.3));
  if (long) {
    for (const z of PLANS)
      pieces.push(
        [box(0.3, 0.86, 1.18, -0.36, 0.43, z), DARK],
        [box(0.2, 1.3, 1.18, -0.4, 1.51, z), 0x6d7376],
        [box(0.24, 0.2, 1.2, -0.38, 2.06, z), DARK],
      );
    pieces.push(
      [box(0.62, 0.86, 0.96, -0.24, 0.43, MACHINE), DARK],
      [box(0.58, 1.1, 0.94, -0.26, 1.41, MACHINE), 0xe4e6e5],
      [box(0.03, 1.02, 0.34, 0.035, 1.42, MACHINE - 0.27), 0x2f6fae],
      [box(0.03, 0.34, 0.42, 0.04, 1.42, MACHINE + 0.16), 0x0d1518],
      [box(0.03, 0.14, 0.42, 0.04, 1.06, MACHINE + 0.16), 0x9aa0a2],
      [box(0.03, 0.12, 0.3, 0.075, 0.72, MACHINE + 0.16), 0x23282b],
      [box(0.62, 0.2, 0.96, -0.24, 2.06, MACHINE), DARK],
    );
  }
  return parts(pieces);
}
/** Panes of the back wall; small white dots at two heights keep people from walking into them. */
function panes(long: boolean) {
  const half = long ? 4.75 : 2.35;
  const glass: Piece[] = [[new THREE.PlaneGeometry(half * 2, 1.98).rotateY(Math.PI / 2).translate(-0.6, 1.2, 0), 0xffffff]];
  for (const end of long ? [-1, 1] : [-1]) glass.push([new THREE.PlaneGeometry(0.9, 1.98).translate(-0.16, 1.2, end * half), 0xffffff]);
  const dots: Piece[] = [];
  for (const y of [1.02, 1.52])
    for (let z = -half + 0.1; z < half; z += 0.11)
      dots.push([new THREE.PlaneGeometry(0.05, 0.05).rotateY(Math.PI / 2).translate(-0.585, y, z), 0xe8ecea]);
  return [parts(glass), parts(dots)];
}

/**
 * Tram stop as they are around Paris since 2010: round posts that open like a Y, a thin metal wing, glass walls, benches of reddish wood,
 * plans, a ticket machine, and a tall pillar that tells the line. No operator, no advertising.
 */
export function drawTramShelters(l: Shelter[], zone: Zone) {
  const group = new THREE.Group();
  if (!l.length) return { group, night: (_: number) => {} };
  const steel = applyLighting(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.35 }));
  const white = applyLighting(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide }));
  const glass = clearGlass(0x9fbdb2, 0.16);
  const lit: THREE.MeshStandardMaterial[] = [];
  const sign = (wide: number, high: number, px: number, draw: (context: CanvasRenderingContext2D, L: number, H: number) => void) => {
    const map = drawing(wide, high, px, draw);
    const material = applyLighting(
      new THREE.MeshStandardMaterial({ map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.12, roughness: 0.35 }),
    );
    lit.push(material);
    return material;
  };
  const { number, color } = lineOf(zone);
  const chip = (context: CanvasRenderingContext2D, x: number, y: number, side: number) => {
    context.fillStyle = color;
    context.fillRect(x, y, side, side);
    context.fillStyle = "#fff";
    text(context, number, x + side / 2, y + side * 0.54, side * 0.62, side * 0.84);
  };
  const facing = (w: number, h: number, x: number, y: number, z: number, back = false) =>
    new THREE.PlaneGeometry(w, h).rotateY(back ? -Math.PI / 2 : Math.PI / 2).translate(x, y, z);

  for (const long of [true, false]) {
    const poses = l.filter((s) => (s.long ?? false) === long);
    if (!poses.length) continue;
    group.add(repeat(frame(long), steel, poses));
    const [wall, dots] = panes(long);
    const instances = repeat(wall, glass, poses, false);
    instances.renderOrder = 3;
    group.add(instances, repeat(dots, white, poses, false));
    if (long) for (const z of PLANS) group.add(repeat(facing(1.02, 1.12, -0.295, 1.5, z), planMaterial(zone), poses, false));
    const lamp = applyLighting(new THREE.MeshStandardMaterial({ color: 0xf2f2ea, emissive: 0xf4f8ff, emissiveIntensity: 0.05, roughness: 0.4 }));
    lit.push(lamp);
    group.add(repeat(box(0.09, 0.02, long ? 8.6 : 3.8, 0.1, 2.56, 0).rotateZ(0.1), lamp, poses, false));
  }
  for (const name of new Set(l.map((a) => a.name))) {
    const poses: Pose[] = l.filter((a) => a.name === name);
    // Name of the stop, on the glass toward the platform and toward the street.
    const board = sign(1.6, 0.26, 260, (context, L, H) => {
      context.fillStyle = "#1b2a6b";
      context.fillRect(0, 0, L, H);
      context.fillStyle = "#fff";
      text(context, name, L * 0.43, H * 0.54, H * 0.6, L * 0.76);
      chip(context, L * 0.86, H * 0.14, H * 0.72);
    });
    group.add(
      repeat(facing(1.6, 0.26, -0.57, 1.98, 0.9), board, poses, false),
      repeat(facing(1.6, 0.26, -0.63, 1.98, 0.9, true), board, poses, false),
    );
    const heads = l.filter((a) => a.name === name && a.long);
    if (heads.length) {
      const title = (words: string) =>
        sign(1.1, 0.17, 260, (context, L, H) => {
          context.fillStyle = "#23282b";
          context.fillRect(0, 0, L, H);
          context.fillStyle = "#fff";
          text(context, words, L / 2, H * 0.54, H * 0.6, L * 0.92);
        });
      group.add(
        repeat(facing(1.1, 0.17, -0.255, 2.06, PLANS[0]), title(name), heads, false),
        repeat(facing(1.1, 0.17, -0.255, 2.06, PLANS[1]), title("Plan du quartier"), heads, false),
        repeat(facing(0.9, 0.17, 0.075, 2.06, MACHINE), title("Tickets"), heads, false),
      );
    }
  }
  // Pillar of the line, and a case for posters, on the platform between two shelters.
  const pillars = l.filter((s) => s.long);
  if (pillars.length) {
    const beside = (s: Shelter, z: number): Pose => ({ ...s, x: s.x - Math.sin(s.heading ?? 0) * z, z: s.z + Math.cos(s.heading ?? 0) * z });
    const [tall, low] = [pillars.map((s) => beside(s, -12)), pillars.map((s) => beside(s, -9.8))];
    group.add(
      repeat(
        parts([
          [box(0.32, 3.5, 0.92, -0.45, 1.75, 0), 0x474d52],
          [box(0.36, 0.1, 0.96, -0.45, 0.05, 0), DARK],
        ]),
        steel,
        tall,
      ),
      repeat(
        parts([
          [box(0.26, 2.75, 1.36, -0.5, 1.375, 0), 0x474d52],
          [box(0.3, 0.1, 1.4, -0.5, 0.05, 0), DARK],
        ]),
        steel,
        low,
      ),
      repeat(
        parts([...bench(-0.35, 0, 2.3)]),
        steel,
        pillars.map((s) => beside(s, -7.1)),
      ),
    );
    const mark = sign(0.7, 2.5, 160, (context, L, H) => {
      context.fillStyle = "#0d8f72";
      context.fillRect(0, 0, L, H);
      context.fillStyle = "#fff";
      text(context, "TRAM", L / 2, H * 0.12, L * 0.34, L * 0.86);
      chip(context, L * 0.22, H * 0.2, L * 0.56);
      context.save();
      context.translate(L * 0.52, H * 0.68);
      context.rotate(-Math.PI / 2);
      context.fillStyle = "#fff";
      text(context, pillars[0].name, 0, 0, L * 0.34, H * 0.52);
      context.restore();
    });
    group.add(repeat(facing(0.7, 2.5, -0.285, 2.02, 0), mark, tall, false), repeat(facing(0.7, 2.5, -0.615, 2.02, 0, true), mark, tall, false));
    pillars.forEach((_, i) => {
      const show = poster(i);
      group.add(
        repeat(facing(1.14, 1.68, -0.365, 1.55, 0), show, [low[i]], false),
        repeat(facing(1.14, 1.68, -0.635, 1.55, 0, true), show, [low[i]], false),
      );
    });
  }
  return {
    group,
    night: (n: number) => {
      for (const material of lit) material.emissiveIntensity = 0.12 + n * (material.map ? 0.7 : 2.6);
    },
  };
}
