/** Something to walk around: [x, z, radius]. */
export type Body = readonly [x: number, z: number, radius: number, ...rest: unknown[]];

/** Half the width of someone who walks, with a little room, then when they turn their shoulders to pass. */
const SELF = 0.36;
export const SQUEEZED = 0.24;
/** People see what is in their way from this far, in meters. */
export const LOOK = 3.6;
/** Nobody goes farther than this from their path. */
const WIDEST = 3;

export interface Step {
  /** Point of the path, and its heading. */
  x: number;
  z: number;
  heading: number;
  /** 1 along the path, -1 the other way. */
  way: 1 | -1;
  /** Sideways position, positive to the right of the path: the present one, and the one without anybody around. */
  now: number;
  wish: number;
}

/**
 * Sideways position that passes beside everything in the way, or null if nothing does.
 * People choose the smallest detour, and keep to their right when both sides are as good: two of them never dodge the same way.
 */
export function sidestep(m: Step, bodies: Iterable<Body>, free: (side: number) => boolean, self = SELF): number | null {
  const [c, s] = [Math.cos(m.heading), Math.sin(m.heading)];
  const taken: [number, number][] = [];
  for (const [x, z, r] of bodies) {
    const [dx, dz] = [x - m.x, z - m.z];
    const ahead = (dx * c + dz * s) * m.way;
    if (ahead < -r - 0.2 || ahead > LOOK + r) continue;
    const side = dz * c - dx * s;
    if (Math.abs(side) < WIDEST + r + self) taken.push([side - r - self, side + r + self]);
  }
  if (!taken.length) return m.wish;
  const clear = (p: number) => taken.every(([a, b]) => p <= a || p >= b);
  const cost = (p: number) => Math.abs(p - m.wish) + 0.6 * Math.abs(p - m.now) + ((p - m.now) * m.way < -0.05 ? 0.3 : 0);
  return (
    [m.wish, m.now, ...taken.flat()]
      .filter((p) => Math.abs(p - m.wish) <= WIDEST && clear(p))
      .sort((a, b) => cost(a) - cost(b))
      .find(free) ?? null
  );
}
