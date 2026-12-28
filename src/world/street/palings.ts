import * as THREE from "three";
import type { Zone } from "../../data/zone.ts";
import { applyLighting } from "../../rendering/atmosphere.ts";
import type { V2 } from "../../shared/coordinates.ts";
import { d2, inRing } from "../../shared/geometry.ts";
import { rand } from "../../shared/random.ts";
import { type Pose, repeat } from "../helpers3d.ts";
import { Line } from "./network.ts";

type Height = (x: number, z: number) => number;
/** From the axis of the track to the fence, and what must be a sidewalk behind it. */
const EDGE = 2.6;
const BEHIND = 4.4;
/** Between two pales, in meters, and their height. */
const PALE = 0.085;
const HEIGHT = 0.62;
/** A tuft of tall grass every so many meters. */
const TUFT = 0.8;
/** Kept open around a pedestrian crossing or a stop. */
const OPENING = 4;

/** Side of the tracks where the fence was seen, whatever lies behind it. */
export type Side = "north" | "south" | "east" | "west";
const TOWARD: Record<Side, V2> = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] };

export interface Palings {
  group: THREE.Group;
  walls: [V2, V2][];
  /** Of the tallest pales, in meters. */
  height: number;
}

/** Low chestnut fences and tall grass between a planted tram track and the sidewalk, as cities usually finish them; never along the carriageway. */
export function buildPalings(zone: Pick<Zone, "osm">, lawns: V2[][], ground: Height, road: Height, surveyed?: Side): Palings {
  const group = new THREE.Group();
  const walls: [V2, V2][] = [];
  if (!lawns.length) return { group, walls, height: 1.25 * HEIGHT };
  const random = rand(913);
  const open = zone.osm
    .filter((o) => o.pts.length === 1 && (/crossing/.test(o.tags.highway ?? o.tags.railway ?? "") || o.tags.railway === "tram_stop"))
    .map((o) => o.pts[0]);
  const platforms = zone.osm
    .filter((o) => (o.tags.railway === "platform" || o.tags.public_transport === "platform") && o.pts.length > 3)
    .map((o) => o.pts);
  const tracks = lawns.map((l) => new Line(l));
  const pales: Pose[] = [];
  const tufts: Pose[] = [];
  const beside = (t: Line, s: number, w: number): V2 => {
    const q = t.en(Math.min(s, t.L - 0.001));
    return [q.x - Math.sin(q.heading) * w, q.z + Math.cos(q.heading) * w];
  };
  const faces = (t: Line, s: number, side: number, [x, z]: V2) => {
    const { heading } = t.en(Math.min(s, t.L - 0.001));
    return (-Math.sin(heading) * x + Math.cos(heading) * z) * side > 0.4;
  };
  for (const track of tracks)
    for (const side of [-1, 1]) {
      const fits = (s: number) => {
        const p = beside(track, s, EDGE * side);
        return (
          road(...p) < 0.1 &&
          (surveyed ? faces(track, s, side, TOWARD[surveyed]) : road(...beside(track, s, BEHIND * side)) < 0.1) &&
          !platforms.some((o) => inRing(p, o) || inRing(beside(track, s, BEHIND * side), o)) &&
          !open.some((o) => d2(o, p) < OPENING) &&
          !tracks.some((o) => o !== track && o.chainage(p).d < EDGE - 0.4)
        );
      };
      let start: V2 | null = null;
      for (let s = 0; s <= track.L; s++) {
        const yes = s < track.L && fits(s);
        const p = beside(track, s, EDGE * side);
        if (yes && !start) start = p;
        if (!yes && start) {
          if (d2(start, p) > 2) walls.push([start, p]);
          start = null;
        }
        if (!yes) continue;
        const heading = track.en(Math.min(s, track.L - 0.001)).heading;
        for (let k = 0; k < 1; k += PALE) {
          const [x, z] = beside(track, s + k, EDGE * side);
          const post = random() < 0.05;
          pales.push({
            x,
            y: ground(x, z) - 0.05,
            z,
            heading: heading + (random() - 0.5) * 0.3,
            h: (post ? 1.25 : 0.86 + 0.26 * random()) * HEIGHT,
            w: post ? 1.9 : 0.8 + 0.5 * random(),
          });
        }
        for (let k = random() * TUFT; k < 1; k += TUFT) {
          const [x, z] = beside(track, s + k, (EDGE - 0.35 - 0.5 * random()) * side);
          const size = 0.45 + 0.6 * random();
          tufts.push({ x, y: ground(x, z), z, heading: random() * 6.3, h: size, w: size });
        }
      }
    }
  if (!pales.length) return { group, walls, height: 1.25 * HEIGHT };
  const wood = applyLighting(new THREE.MeshStandardMaterial({ color: 0x8d7a62, roughness: 0.95 }));
  group.add(repeat(new THREE.CylinderGeometry(0.012, 0.022, 1, 5).translate(0, 0.5, 0), wood, pales));
  const grass = applyLighting(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide }));
  group.add(repeat(tuft(random), grass, tufts, false));
  return { group, walls, height: 1.25 * HEIGHT };
}

/** Bent blades of tall grass, green at the foot and straw-colored at the tip. */
function tuft(random: () => number) {
  const pos: number[] = [];
  const color: number[] = [];
  for (let k = 0; k < 26; k++) {
    const a = random() * Math.PI * 2;
    const lean = 0.12 + 0.42 * random();
    const h = 0.55 + 0.45 * random();
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const at = (t: number, w: number) => [c * lean * t * t - s * w, h * t * (1 - 0.25 * t * lean), s * lean * t * t + c * w];
    const [p, q, r, u, v] = [at(0, -0.012), at(0, 0.012), at(0.55, -0.01), at(0.55, 0.01), at(1, 0)];
    pos.push(...p, ...q, ...u, ...p, ...u, ...r, ...r, ...u, ...v);
    const [low, mid, tip] = [[0.07, 0.12, 0.03], [0.17, 0.22, 0.07], [0.42, 0.36, 0.17]]; // biome-ignore format: three colors
    color.push(...low, ...low, ...mid, ...low, ...mid, ...mid, ...mid, ...mid, ...tip);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(color, 3));
  g.computeVertexNormals();
  return g;
}
