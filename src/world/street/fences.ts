import * as THREE from "three";
import { applyLighting } from "../../rendering/atmosphere.ts";
import type { V2 } from "../../shared/coordinates.ts";
import { d2 } from "../../shared/geometry.ts";
import { Heap } from "../buildings/buildings.ts";
import { grilleMaterial } from "../buildings/walls.ts";
import { cylinder, type Pose, parts, repeat } from "../helpers3d.ts";
import { GIVES_WAY } from "./breakables.ts";

type Height = (x: number, z: number) => number;
/** Low fence surveyed on a photo: green wire between thin posts, or split chestnut pales held by wires. */
export interface FenceSurvey {
  pts: V2[];
  h: number;
  type: "wire" | "pales";
}
/** Stretch between two posts: it holds a walker and a slow car, and a fast one flattens it. */
export interface Panel {
  a: V2;
  b: V2;
  top: number;
  /** Speed at which it gives way, in m/s. */
  holds: number;
}
export interface Fences {
  group: THREE.Group;
  panels: Panel[];
}

/** For each kind: distance between two posts, in meters, pattern of the ironwork shader, colors of the panel and of the post. */
const KINDS = {
  wire: { stride: 2.5, pattern: 4, tint: 0x4f7a63, post: 0x3f6b55, radius: 0.022 },
  pales: { stride: 2, pattern: 5, tint: 0xb4935e, post: 0x8a6c45, radius: 0.035 },
};

/** Fences as separate panels, one graphics call per kind, so that each one can fall by itself. Never invented: only where a photo shows one. */
export function buildFences(surveys: FenceSurvey[], ground: Height): Fences {
  const group = new THREE.Group();
  group.name = "fences";
  const panels: Panel[] = [];
  // One drawing per kind and per height: a tall enclosure must not raise the low fence next to it.
  const kinds = new Map(surveys.map(({ type, h }) => [`${type} ${h}`, { type, tall: h }]));
  for (const { type, tall } of kinds.values()) {
    const kind = KINDS[type];
    const poses: Pose[] = [];
    const posts: Pose[] = [];
    for (const { pts } of surveys.filter((s) => s.type === type && s.h === tall))
      for (let i = 1; i < pts.length; i++) {
        const [from, to] = [pts[i - 1], pts[i]];
        const n = Math.max(1, Math.round(d2(from, to) / kind.stride));
        const at = (k: number): V2 => [from[0] + ((to[0] - from[0]) * k) / n, from[1] + ((to[1] - from[1]) * k) / n];
        const heading = Math.atan2(to[1] - from[1], to[0] - from[0]);
        for (let k = 0; k < n; k++) {
          const [a, b] = [at(k), at(k + 1)];
          const [x, z] = at(k + 0.5);
          poses.push({ x, y: ground(x, z), z, heading, w: d2(a, b) / kind.stride });
          panels.push({ a, b, top: tall, holds: GIVES_WAY.fence });
        }
        for (let k = i > 1 ? 1 : 0; k <= n; k++) {
          const [x, z] = at(k);
          posts.push({ x, y: ground(x, z), z });
        }
      }
    if (!poses.length) continue;
    const { stride, pattern, tint } = kind;
    const heap = new Heap(4, 4);
    const rgb = [(tint >> 16) & 255, (tint >> 8) & 255, tint & 255, pattern * 25];
    const [l, r] = [-stride / 2, stride / 2];
    heap.quad(
      [
        [l, 0, 0],
        [r, 0, 0],
        [r, tall, 0],
        [l, tall, 0],
      ],
      [0, 0, 1],
      [
        [0, 0, stride, tall],
        [stride, 0, stride, tall],
        [stride, tall, stride, tall],
        [0, tall, stride, tall],
      ],
      rgb,
    );
    const steel = applyLighting(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: type === "wire" ? 0.4 : 0 }));
    group.add(
      // The holes of the ironwork are drawn, not cut: its shadow would be the one of a solid wall. Only the posts cast one.
      repeat(heap.geo([["what", 4]], [["tint", 4]]), grilleMaterial(), poses, false),
      repeat(parts([[cylinder(kind.radius, kind.radius, tall + 0.05, 0, 0, 0, 6), kind.post]]), steel, posts),
    );
  }
  return { group, panels };
}
