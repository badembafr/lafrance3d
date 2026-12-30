import type { Box } from "../shared/boxes.ts";
import type { V2 } from "../shared/coordinates.ts";
import { clamp } from "../shared/geometry.ts";
import type { Obstacles } from "./obstacles.ts";

/** Something that moves, and gives way to a blow according to its weight. */
export interface Struck {
  /** In kilograms. */
  readonly mass: number;
  /** In m/s. */
  readonly velocity: V2;
  /** A blow received at this point changes its speed by that much, in m/s. */
  shove: (by: V2, at: V2) => void;
}
/** A car that has been hit slides on its tires, brakes on. Speeds in m/s and radians per second. */
export interface Slide {
  vx: number;
  vz: number;
  spin: number;
  /** Seconds since it came to rest. */
  rests: number;
}

/** What tires take from it, along the car and across it, in m/s², and from its rotation, in rad/s². */
const RUBS = { along: 3.4, across: 6, spin: 3.2 };
/** What a wall gives back. */
const BOUNCE = 0.22;
/** Nothing spins faster than this. */
const FASTEST = 3;
const STILL = 0.12;

export const resting = (): Slide => ({ vx: 0, vz: 0, spin: 0, rests: 0 });

/** A blow away from the middle turns the car as much as it pushes it. */
export function shove(slide: Slide, { x, z, half, wide }: Box, [vx, vz]: V2, at: V2) {
  slide.vx += vx;
  slide.vz += vz;
  const round = (half * half + wide * wide) / 3;
  slide.spin = clamp(slide.spin + ((at[0] - x) * vz - (at[1] - z) * vx) / round, -FASTEST, FASTEST);
  slide.rests = 0;
}

const less = (v: number, by: number) => Math.sign(v) * Math.max(0, Math.abs(v) - by);

/** Where the car is `dt` seconds later: it slides, turns, and stops against walls. */
export function slideOn(slide: Slide, box: Box, dt: number, walls: Pick<Obstacles, "pushOut">): Box {
  let heading = box.heading + slide.spin * dt;
  const [c, s] = [Math.cos(heading), Math.sin(heading)];
  const along = less(slide.vx * c + slide.vz * s, RUBS.along * dt);
  const across = less(slide.vz * c - slide.vx * s, RUBS.across * dt);
  [slide.vx, slide.vz] = [along * c - across * s, along * s + across * c];
  slide.spin = less(slide.spin, RUBS.spin * dt);
  let [x, z] = [box.x + slide.vx * dt, box.z + slide.vz * dt];
  const reach = box.half - box.wide;
  for (const k of [-reach, 0, reach]) {
    const at = { x: x + c * k, z: z + s * k };
    const out = walls.pushOut(at, box.wide, true);
    const d = Math.hypot(out.x, out.z);
    if (!out.hit || d < 1e-4) continue;
    [x, z] = [x + out.x, z + out.z];
    const [nx, nz] = [out.x / d, out.z / d];
    const into = -(slide.vx * nx + slide.vz * nz);
    if (into > 0) shove(slide, { ...box, x, z }, [nx * into * (1 + BOUNCE), nz * into * (1 + BOUNCE)], [at.x, at.z]);
    heading += clamp((k * (c * out.z - s * out.x)) / (box.half * box.half), -0.05, 0.05);
  }
  slide.rests = Math.hypot(slide.vx, slide.vz) < STILL && Math.abs(slide.spin) < STILL ? slide.rests + dt : 0;
  return { ...box, x, z, heading };
}
