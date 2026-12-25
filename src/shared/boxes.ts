/** Footprint of something on the ground: center, direction, half length and half width, in meters. */
export interface Box {
  x: number;
  z: number;
  heading: number;
  half: number;
  wide: number;
}

/** Whether two footprints touch, with `margin` meters kept between them. */
export function touch(a: Box, b: Box, margin = 0) {
  const [dx, dz] = [b.x - a.x, b.z - a.z];
  const reach = a.half + a.wide + b.half + b.wide + margin;
  if (dx * dx + dz * dz > reach * reach) return false;
  const [ca, sa, cb, sb] = [Math.cos(a.heading), Math.sin(a.heading), Math.cos(b.heading), Math.sin(b.heading)];
  const along = Math.abs(ca * cb + sa * sb);
  const across = Math.abs(ca * sb - sa * cb);
  return (
    Math.abs(dx * ca + dz * sa) < a.half + b.half * along + b.wide * across + margin &&
    Math.abs(dz * ca - dx * sa) < a.wide + b.half * across + b.wide * along + margin &&
    Math.abs(dx * cb + dz * sb) < b.half + a.half * along + a.wide * across + margin &&
    Math.abs(dz * cb - dx * sb) < b.wide + a.half * across + a.wide * along + margin
  );
}
