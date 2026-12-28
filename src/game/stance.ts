/** Where the wheels are, from the middle of the car, in meters. */
export interface Axles {
  front: number;
  rear: number;
  /** Half the distance between the left and right wheels. */
  track: number;
}
/** The plane a car rests on: height under its middle, slope toward the front, tilt to the left; radians. */
export interface Plane {
  y: number;
  slope: number;
  camber: number;
}
/** Wheels in the order used everywhere: front left, front right, rear left, rear right. */
const corners = ({ front, rear, track }: Axles) => [
  [front, -track],
  [front, track],
  [rear, -track],
  [rear, track],
];

/** Height of the ground under each wheel. */
export function underWheels(ground: (x: number, z: number) => number, p: { x: number; z: number; heading: number }, axles: Axles) {
  const [c, s] = [Math.cos(p.heading), Math.sin(p.heading)];
  return corners(axles).map(([along, side]) => ground(p.x + c * along - s * side, p.z + s * along + c * side));
}

/** The plane that suits the four wheels best. */
export function planeOf([a, b, c, d]: number[], { front, rear, track }: Axles): Plane {
  const slope = Math.atan2((a + b - c - d) / 2, front - rear);
  return { y: (a + b + c + d) / 4 - (Math.tan(slope) * (front + rear)) / 2, slope, camber: Math.atan2((a + c - b - d) / 2, track * 2) };
}

/** How far a spring lets a wheel go up or down, in meters. */
const TRAVEL = { up: 0.17, down: -0.14 };
/** Moves each wheel to its own ground: up at once, so that it never sinks into a curb, and back down on its spring. */
export function settle(travel: number[], under: number[], { y, slope, camber }: Plane, axles: Axles, dt: number) {
  corners(axles).forEach(([along, side], i) => {
    const wanted = Math.max(TRAVEL.down, Math.min(TRAVEL.up, under[i] - y - Math.tan(slope) * along + Math.tan(camber) * side));
    travel[i] = wanted > travel[i] ? wanted : travel[i] + (wanted - travel[i]) * Math.min(1, dt * 14);
  });
}
