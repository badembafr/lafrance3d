import * as THREE from "three";
import type { Disc } from "../../game/obstacles.ts";
import { applyLighting } from "../../rendering/lighting.ts";
import type { V2 } from "../../shared/coordinates.ts";
import { box, cylinder, type Pose, parts, repeat } from "../helpers3d.ts";

/** Sports equipment of a yard or of a square: `[x, z, heading]`, the side one plays from is ahead. Their courts are `lines`. */
export interface PlaygroundSurvey {
  name: string;
  hoops?: [number, number, number][];
  goals?: [number, number, number][];
}
const STEEL = 0x3f5f56;
const WHITE = 0xe9e7e0;
const RED = 0xb23a2a;

/** A pole that leans over the court, a board with its square, a ring. */
function hoop() {
  const ring = new THREE.TorusGeometry(0.225, 0.011, 6, 20).rotateX(Math.PI / 2).translate(1.52, 3.05, 0);
  return parts([
    [cylinder(0.07, 0.06, 3.1, 0, 0, 0, 10), STEEL],
    [box(1.2, 0.09, 0.09, 0.6, 3.12, 0), STEEL],
    [box(0.05, 0.7, 0.05, 0.62, 2.8, 0).rotateZ(0), STEEL],
    [box(0.035, 1.05, 1.8, 1.22, 3.42, 0), WHITE],
    [box(0.004, 0.45, 0.045, 1.241, 3.28, -0.28), RED],
    [box(0.004, 0.45, 0.045, 1.241, 3.28, 0.28), RED],
    [box(0.004, 0.045, 0.6, 1.241, 3.5, 0), RED],
    [box(0.004, 0.045, 0.6, 1.241, 3.07, 0), RED],
    [ring, RED],
  ]);
}
/** A handball goal: posts striped in red and white, and the frame that holds the net behind. */
function goal() {
  const [wide, high, deep] = [3, 2, 1];
  const pieces: [THREE.BufferGeometry, number][] = [];
  for (const side of [-1, 1]) {
    for (let k = 0; k < 10; k++) pieces.push([box(0.08, 0.2, 0.08, 0, 0.1 + k * 0.2, (side * wide) / 2), k % 2 ? RED : WHITE]);
    pieces.push(
      [box(deep, 0.03, 0.03, -deep / 2, 0.02, (side * wide) / 2), STEEL],
      [box(0.03, high, 0.03, -deep, high / 2, (side * wide) / 2), STEEL],
    );
    pieces.push([box(deep, 0.03, 0.03, -deep / 2, high, (side * wide) / 2), STEEL]);
  }
  for (let k = 0; k < 15; k++) pieces.push([box(0.08, 0.08, 0.2, 0, high, -wide / 2 + 0.1 + k * 0.2), k % 2 ? RED : WHITE]);
  pieces.push([box(0.03, 0.03, wide, -deep, high, 0), STEEL], [box(0.03, 0.03, wide, -deep, 0.02, 0), STEEL]);
  return parts(pieces);
}

export function buildPlaygrounds(surveys: PlaygroundSurvey[], ground: (x: number, z: number) => number) {
  const group = new THREE.Group();
  group.name = "playgrounds";
  const discs: Disc[] = [];
  const walls: [V2, V2][] = [];
  const pose = ([x, z, heading]: number[]): Pose => ({ x, y: ground(x, z), z, heading });
  const [hoops, goals] = [surveys.flatMap((s) => s.hoops ?? []), surveys.flatMap((s) => s.goals ?? [])];
  const metal = applyLighting(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.15 }));
  if (hoops.length) group.add(repeat(hoop(), metal, hoops.map(pose)));
  if (goals.length) group.add(repeat(goal(), metal, goals.map(pose)));
  for (const [x, z] of hoops) discs.push([x, z, 0.12]);
  for (const [x, z, heading] of goals) {
    const [c, s] = [Math.cos(heading), Math.sin(heading)];
    const at = (u: number, w: number): V2 => [x + c * u - s * w, z + s * u + c * w];
    walls.push([at(-1, -1.5), at(-1, 1.5)], [at(0, -1.5), at(-1, -1.5)], [at(0, 1.5), at(-1, 1.5)]);
  }
  return { group, discs, walls };
}
