export type Mode = "flyover" | "bike" | "car" | "foot" | "tour";

/** Shared conventions: meters, seconds, radians; heading 0 to the east, clockwise seen from above. */
export interface Mobile {
  x: number;
  y: number;
  z: number;
  heading: number;
  /** Speed, in m/s. */
  v: number;
  /** Jump: height above the ground and vertical speed. */
  h: number;
  vh: number;
  /** Climbing over a wall: the way there, how far ahead the wall is and how high, and the share already covered. */
  over?: { from: [number, number]; to: [number, number]; wall: number; top: number; done: number; lasts: number } | null;
}
export interface Cyclist extends Mobile {
  steering: number;
  pitch: number;
  /** Wheelie angle, from 0 to 0.62. */
  wheelie: number;
  /** Guided tour: distance along the circuit and sideways offset to go around an obstacle. */
  chainage: number;
  gap: number;
  side: number;
  /** Until when it goes around, and time spent stopped. */
  detour: number;
  blocked: number;
}

export const newCyclist = (): Cyclist => ({
  x: 0,
  y: 0,
  z: 0,
  heading: 0,
  v: 0,
  h: 0,
  vh: 0,
  steering: 0,
  pitch: 0,
  wheelie: 0,
  chainage: 4,
  gap: 0,
  side: 1,
  detour: 0,
  blocked: 0,
});
export const newWalker = (): Mobile => ({ x: 0, y: 0, z: 0, heading: 0, v: 0, h: 0, vh: 0 });

export const GRAVITY = 9.8;
/** Distance between the two wheels of the bike, in meters. */
export const WHEELBASE = 1.09;
/** Lean of a bike in a bend: it balances the centrifugal force. */
export const lean = (v: number, steering: number) => Math.atan((v * v * Math.tan(steering)) / WHEELBASE / 9.81);

/** Random seeds: fixed, so that the city is the same at each visit. */
export const SEEDS = { tour: 11, cars: 7, cyclists: 211 };
