/** Branches of a tree from points of its canopy. Shared by the build tools (LiDAR points) and the page (trees without points). Tree frame: x, height, z, in meters. */
export const NT = 7;
/** Horizontal center of gravity of the foliage. */
export const center = (q: ArrayLike<number>): [number, number] => {
  let x = 0;
  let z = 0;
  for (let k = 0; k < q.length; k += 3) {
    x += q[k];
    z += q[k + 2];
  }
  const n = Math.max(1, q.length / 3);
  return [x / n, z / n];
};
/** Trunk nodes, from the ground to two thirds of the canopy, slightly pulled toward the center of gravity (cx, cz) of the foliage. */
export function trunk(h: number, base: number, cx: number, cz: number, g: number): number[][] {
  const b = Math.max(0.35, base);
  const H = h - b;
  const y = [0, Math.min(0.35, b * 0.3), b * 0.55, b, b + H * 0.2, b + H * 0.42, b + H * 0.66];
  return y.map((v, k) => {
    const t = Math.min(1, v / (b + H * 0.66)) ** 1.4;
    const o = k > 1 && k < 6 ? 0.02 * h * 0.35 : 0;
    return [cx * 0.75 * t + Math.sin(g * 37 + k * 2.1) * o, v, cz * 0.75 * t + Math.cos(g * 53 + k * 1.7) * o];
  });
}
/** Connects each point to the branches by the cheapest path: added branch length, plus a share of the sap path from the ground. Parents: indices in [trunk, points]. */
export function connect(T: number[][], q: ArrayLike<number>): Uint16Array {
  const n = q.length / 3;
  const by = new Uint16Array(n);
  const cost = new Float32Array(n).fill(Infinity);
  const long = new Float32Array(NT + n);
  const done = new Uint8Array(n);
  const F = 0.32;
  for (let k = 1; k < NT; k++) long[k] = long[k - 1] + Math.hypot(T[k][0] - T[k - 1][0], T[k][1] - T[k - 1][1], T[k][2] - T[k - 1][2]);
  const tryout = (i: number, x: number, y: number, z: number, p: number) => {
    const dx = q[i * 3] - x;
    const dy = q[i * 3 + 1] - y;
    const dz = q[i * 3 + 2] - z;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    const c = d + F * long[p] + (dy < 0 ? -dy * 0.7 : 0);
    if (c < cost[i]) {
      cost[i] = c;
      by[i] = p;
    }
  };
  for (let k = 3; k < NT; k++) for (let i = 0; i < n; i++) tryout(i, T[k][0], T[k][1], T[k][2], k);
  for (let t = 0; t < n; t++) {
    let m = -1;
    let c = Infinity;
    for (let i = 0; i < n; i++)
      if (!done[i] && cost[i] < c) {
        c = cost[i];
        m = i;
      }
    if (m < 0) break;
    done[m] = 1;
    const p = by[m];
    const X = q[m * 3];
    const Y = q[m * 3 + 1];
    const Z = q[m * 3 + 2];
    const P = p < NT ? T[p] : [q[(p - NT) * 3], q[(p - NT) * 3 + 1], q[(p - NT) * 3 + 2]];
    long[NT + m] = long[p] + Math.hypot(X - P[0], Y - P[1], Z - P[2]);
    for (let i = 0; i < n; i++) if (!done[i]) tryout(i, X, Y, Z, NT + m);
  }
  return by;
}
/** Radius of each node: child branches share the section of their parent, scaled to the trunk expected for the size of the tree. */
export function rays(by: ArrayLike<number>, h: number, r: number): Float32Array {
  const n = by.length;
  const N = NT + n;
  const s = new Float32Array(N);
  const e = 2.25;
  const f0 = 0.008;
  const deg = new Uint16Array(N);
  const pa = (k: number) => (k < NT ? k - 1 : by[k - NT]);
  for (let k = 1; k < N; k++) deg[pa(k)]++;
  const pier: number[] = [];
  for (let k = 0; k < N; k++)
    if (!deg[k]) {
      s[k] = f0 ** e;
      pier.push(k);
    }
  while (pier.length) {
    const k = pier.pop()!;
    const p = pa(k);
    if (p < 0) continue;
    s[p] += s[k];
    if (--deg[p] === 0) pier.push(p);
  }
  const R0 = Math.min(0.42, 0.013 * h + 0.016 * r);
  const q = Math.log(R0 / f0) / Math.max(0.1, Math.log(s[0] ** (1 / e) / f0));
  return s.map((v) => f0 * (v ** (1 / e) / f0) ** q);
}
/** Assumed canopy, where the LiDAR has no points: a bumpy ellipsoid, denser at its surface. */
export function assumed(h: number, base: number, r: number, n: number, al: () => number): Float32Array {
  const q = new Float32Array(n * 3);
  const H = h - base;
  const bo = Array.from({ length: 7 }, () => {
    const a = al() * 6.283;
    const y = al() * 1.5 - 0.6;
    const c = Math.sqrt(Math.max(0, 1 - y * y));
    return [Math.cos(a) * c, y, Math.sin(a) * c, 0.1 + 0.22 * al()];
  });
  for (let i = 0; i < n; i++) {
    const y = 1 - (1.94 * (i + 0.5)) / n;
    const a = i * 2.39996 + al() * 0.5;
    const c = Math.sqrt(Math.max(0, 1 - y * y));
    const d = [Math.cos(a) * c, y, Math.sin(a) * c];
    let k = 0.86;
    for (const b of bo) k += b[3] * Math.max(0, d[0] * b[0] + d[1] * b[1] + d[2] * b[2]) ** 4;
    k *= (0.42 + 0.58 * al() ** 0.45) * 0.92;
    q[i * 3] = d[0] * r * k;
    q[i * 3 + 1] = base + H * (0.47 + 0.53 * d[1] * k);
    q[i * 3 + 2] = d[2] * r * k;
  }
  return q;
}
