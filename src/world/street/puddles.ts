/** The same noise as the ground shader (`ha` and `bs` in material-maps.ts and ground.ts): puddles are felt where they are seen. */
const fract = (v: number) => v - Math.floor(v);
function hash(x: number, y: number) {
  let [a, b, c] = [fract(x * 0.1031), fract(y * 0.1031), fract(x * 0.1031)];
  const d = a * (b + 33.33) + b * (c + 33.33) + c * (a + 33.33);
  [a, b, c] = [a + d, b + d, c + d];
  return fract((a + b) * c);
}
function noise(x: number, y: number) {
  const [i, j] = [Math.floor(x), Math.floor(y)];
  const ease = (f: number) => f * f * (3 - 2 * f);
  const [u, v] = [ease(x - i), ease(y - j)];
  const mix = (a: number, b: number, t: number) => a + (b - a) * t;
  return mix(mix(hash(i, j), hash(i + 1, j), u), mix(hash(i, j + 1), hash(i + 1, j + 1), u), v);
}

/** Depth of the puddle at this point when it rains, from 0, only wet, to 1. */
export function puddleAt(x: number, z: number) {
  const t = noise(x * 0.16, -z * 0.16) * 0.6 + noise(x * 0.53, -z * 0.53) * 0.28 + 0.07;
  const k = Math.max(0, Math.min(1, (t - 0.43) / 0.17));
  return k * k * (3 - 2 * k);
}
