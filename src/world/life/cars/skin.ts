import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

export type Points = [number, number][];
/** A cross-section of the car at `x`: right half, as [width, height], from the bottom to the middle of the top. */
export type Section = (x: number) => Points;

/** Smooth curve through all the given points, sorted by increasing x. */
export function curve(p: Points) {
  const slope = p.map((_, i) => {
    const [a, b] = [p[Math.max(0, i - 1)], p[Math.min(p.length - 1, i + 1)]];
    return (b[1] - a[1]) / (b[0] - a[0]);
  });
  return (x: number) => {
    let i = 0;
    while (i < p.length - 2 && x > p[i + 1][0]) i++;
    const [[xa, ya], [xb, yb]] = [p[i], p[i + 1]];
    const l = xb - xa;
    const t = Math.max(0, Math.min(1, (x - xa) / l));
    const u = 1 - t;
    return u * u * (1 + 2 * t) * ya + t * t * (3 - 2 * t) * yb + (u * u * t * slope[i] - t * t * u * slope[i + 1]) * l;
  };
}

/** Smooths a section: four more points between two vertices. */
export function smoothed(p: Points, n = 5): Points {
  const r: Points = [];
  for (let i = 0; i < p.length - 1; i++) {
    const [a, b, c, d] = [p[Math.max(0, i - 1)], p[i], p[i + 1], p[Math.min(p.length - 1, i + 2)]];
    for (let k = 0; k < n; k++) {
      const t = k / n;
      const w = [-0.5 * t + t * t - 0.5 * t ** 3, 1 - 2.5 * t * t + 1.5 * t ** 3, 0.5 * t + 2 * t * t - 1.5 * t ** 3, -0.5 * t * t + 0.5 * t ** 3];
      r.push([0, 1].map((j) => a[j] * w[0] + b[j] * w[1] + c[j] * w[2] + d[j] * w[3]) as [number, number]);
    }
  }
  return [...r, p[p.length - 1]];
}

/** Skin stretched over `n` slices, symmetrical, closed at both ends; `fine`: points between two vertices of a section. The texture coordinate u goes from 0 (bottom) to 1 (middle of the top). */
export function skin(section: Section, [x0, x1]: [number, number], n: number, fine = 5) {
  const pos: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  let m = 0;
  for (let i = 0; i <= n; i++) {
    const x = (x0 + x1) / 2 - (Math.cos((Math.PI * i) / n) * (x1 - x0)) / 2; // tighter at the ends, where the shape turns
    const right = smoothed(section(x), fine);
    const der = right.length - 1;
    m = der * 2 + 1;
    for (let k = 0; k < m; k++) {
      const j = k <= der ? k : 2 * der - k;
      const [z, y] = right[j];
      pos.push(x, y, k <= der ? z : -z);
      uv.push(j / der, 0);
    }
  }
  for (let i = 0; i < n; i++)
    for (let k = 0; k < m - 1; k++) {
      const [a, b, c, d] = [i * m + k, i * m + k + 1, (i + 1) * m + k, (i + 1) * m + k + 1];
      index.push(a, c, b, b, c, d);
    }
  const shape = new THREE.BufferGeometry();
  shape.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  shape.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  shape.setIndex(index);
  shape.computeVertexNormals();
  const end = (i: number, direction: number) => {
    const p: number[] = [];
    const t: number[] = [];
    for (let k = 1; k < m - 1; k++)
      for (const j of direction > 0 ? [0, k + 1, k] : [0, k, k + 1]) {
        const q = i * m + j;
        p.push(pos[q * 3], pos[q * 3 + 1], pos[q * 3 + 2]);
        t.push(uv[q * 2], 0);
      }
    const f = new THREE.BufferGeometry();
    f.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
    f.setAttribute("uv", new THREE.Float32BufferAttribute(t, 2));
    f.setAttribute("normal", new THREE.Float32BufferAttribute(Array.from({ length: p.length / 3 }, () => [direction, 0, 0]).flat(), 3));
    return f;
  };
  return mergeGeometries([shape.toNonIndexed(), end(0, -1), end(n, 1)])!;
}

/** Half-width of a section at height `y`, on its side: used to lay the wheel arch lips. */
export function edgeAt(section: Section, x: number, y: number) {
  const s = smoothed(section(x));
  let z = 0;
  for (let i = 1; i < s.length; i++) {
    const [a, b] = [s[i - 1], s[i]];
    if ((a[1] - y) * (b[1] - y) <= 0 && a[1] !== b[1]) z = Math.max(z, a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]));
  }
  return z || Math.max(...s.map(([l]) => l));
}
