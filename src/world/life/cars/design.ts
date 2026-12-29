import type * as THREE from "three";
import type { Section } from "./skin.ts";

/** Dimensions of a car, in meters; the front is toward positive x, the right toward positive z, the ground at 0. */
export interface Dimensions {
  length: number;
  height: number;
  /** Front and rear axles. */
  front: number;
  rear: number;
  /** Radius of a wheel, and of the arch cut out around it. */
  radius: number;
  arch: number;
  /** From the middle of the car to the center of a wheel. */
  track: number;
}

/** What can be guessed through the windows. */
export interface Interior {
  /** Rear wall, dashboard, half width, roof height. */
  room: [number, number, number, number];
  /** Driver's seat: position, height of the cushion, distance from the middle, bottom of the windows. */
  seat: [number, number, number, number];
  leather: number;
  /** Share of the light let through by the windows, from 0 to 1. */
  glass: number;
}

/**
 * A car, described by curves and drawings: `assembly.ts` turns it into a mesh, for the player as well as for the traffic.
 * All of them are made up: no brand, no logo, no copy of a real model (see docs/licenses.md).
 */
export interface CarDesign {
  id: string;
  dimensions: Dimensions;
  color: number;
  caliper: number;
  rim: number;
  /** Lower body, then cabin above it: cross-sections and both ends. */
  body: Section;
  bodyEnds: [number, number];
  cabin: Section;
  cabinEnds: [number, number];
  /**
   * GLSL drawings, from the position `q` on the car and `az`, its distance from the middle; `s` goes from the bottom of a part (0) to the middle of its top (1).
   * `dark` fills `black` (plastic) and `seam` (gaps between panels); `windows` fills `pane` and `black`; `lights` fills `white` and `red`.
   */
  dark: string;
  /** Second color of the paint: a linear GLSL color, then where `second` is 1 on the body and on the cabin. */
  livery?: { color: string; body: string; cabin: string };
  windows: string;
  lights: string;
  interior: Interior;
  /** Rows of seats, poles and passengers, from one end to the other, in meters. */
  passengers?: [number, number];
  /** Front and rear edges of the driver's door, ahead of the middle, and its bottom; none when nobody gets in there. */
  door?: [number, number, number];
  /** Added parts, each with its color: mirrors, blades, exhausts. */
  parts: () => [THREE.BufferGeometry, number][];
  /** Number plates: position and height, at the back then at the front. */
  plates: [number, number][];
  /** Where the glints of the headlights and tail lights start from: [x, y, distance from the middle]. */
  lamps: { front: [number, number, number]; rear: [number, number, number] };
}
