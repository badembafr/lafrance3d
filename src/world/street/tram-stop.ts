import * as THREE from "three";
import type { Zone } from "../../data/zone.ts";
import { applyLighting } from "../../rendering/atmosphere.ts";
import type { V2 } from "../../shared/coordinates.ts";
import { inRing } from "../../shared/geometry.ts";
import { box, drawing, type Pose, parts, repeat, text } from "../helpers3d.ts";
import type { Line } from "./network.ts";
import type { Shelter } from "./shelter.ts";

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

/** Where the shelters of a tram stop go: on the mapped platforms, their back to the street and open to the tracks. */
export function tramShelters(zone: Zone, trams: Line[], ground: (x: number, z: number) => number): { p: V2; y: number; heading: number }[] {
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

/** Tram shelters: pale steel, a long thin roof, a ticket machine and the name of the stop with its line. No advertising. */
export function drawTramShelters(l: Shelter[], zone: Zone) {
  const group = new THREE.Group();
  if (!l.length) return { group, night: (_: number) => {} };
  const STEEL = 0xaeb4b6;
  const DARK = 0x4a5256;
  const wood = 0x9a7046;
  const frame: [THREE.BufferGeometry, number][] = [
    [box(1.9, 0.07, 5, 0.18, 2.72, 0), STEEL],
    [box(1.86, 0.015, 4.96, 0.18, 2.678, 0), 0xe7e9e8],
    [box(0.05, 0.06, 4.3, -0.52, 2.2, 0), STEEL],
    [box(0.05, 0.06, 4.3, -0.52, 0.2, 0), STEEL],
  ];
  for (const z of [-2.1, 0, 2.1]) frame.push([box(0.1, 2.7, 0.1, -0.52, 1.35, z), STEEL], [box(1.3, 0.09, 0.07, 0.1, 2.63, z), STEEL]);
  for (let k = 0; k < 4; k++) frame.push([box(0.09, 0.03, 2.3, -0.38 + k * 0.1, 0.475, 0.55), wood]);
  for (const z of [-0.4, 0.55, 1.5]) frame.push([box(0.4, 0.45, 0.05, -0.24, 0.23, z), DARK]);
  // Ticket machine, its screen toward the platform.
  frame.push(
    [box(0.5, 1.72, 0.72, -0.22, 0.86, -1.55), 0x2f6f63],
    [box(0.02, 0.34, 0.42, 0.035, 1.28, -1.55), 0x0d1518],
    [box(0.02, 0.12, 0.3, 0.035, 0.92, -1.55), 0xd8dbda],
  );
  const steel = applyLighting(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.35 }));
  group.add(repeat(parts(frame), steel, l));
  const glass = applyLighting(
    new THREE.MeshStandardMaterial({ color: 0xb8ccc8, roughness: 0.05, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide }),
  );
  const pane = [-1.05, 1.05].map((z): [THREE.BufferGeometry, number] => [box(0.012, 1.94, 1.96, -0.52, 1.2, z), 0xffffff]);
  group.add(repeat(parts(pane), glass, l, false));

  const { number, color } = lineOf(zone);
  const signs = [...new Set(l.map((a) => a.name))].map((name) => {
    const map = drawing(2.6, 0.36, 200, (context, L, H) => {
      context.fillStyle = "#12304f";
      context.fillRect(0, 0, L, H);
      context.fillStyle = "#fff";
      text(context, name, L * 0.44, H * 0.54, H * 0.54, L * 0.72);
      context.fillStyle = color;
      context.fillRect(L * 0.86, H * 0.14, H * 0.72, H * 0.72);
      context.fillStyle = "#fff";
      text(context, number, L * 0.86 + H * 0.36, H * 0.53, H * 0.46, H * 0.64);
    });
    const material = applyLighting(
      new THREE.MeshStandardMaterial({ map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.2, roughness: 0.5 }),
    );
    const poses: Pose[] = l.filter((a) => a.name === name);
    const face = new THREE.PlaneGeometry(2.6, 0.36).rotateY(Math.PI / 2);
    group.add(
      repeat(face.clone().translate(1.14, 2.94, 0), material, poses, false),
      repeat(face.rotateY(Math.PI).translate(1.12, 2.94, 0), material, poses, false),
    );
    return material;
  });
  return {
    group,
    night: (n: number) => {
      for (const material of signs) material.emissiveIntensity = 0.2 + n * 0.6;
    },
  };
}
