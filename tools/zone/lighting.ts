import path from "node:path";
import sharp from "sharp";
import { SETTINGS, type TimeOfDay, towardSun, VOLUME } from "../../src/rendering/times-of-day.ts";

/** District as light sees it, in scene coordinates (x east, y altitude, z south), at a 1 m step. */
export interface Scenery {
  X0: number;
  Z0: number;
  l: number;
  h: number;
  ground: Float32Array;
  /** Roofs: triangles [x, y, z]×3, then for each batch its building, its number of triangles, and the altitude where the building starts if one passes under it. */
  roofs: number[];
  colors: ([number, number, number] | null)[];
  batches: { b: number; n: number; foot?: number }[];
  trees: number[][];
  bushes: number[][];
  brightness: (i: number, j: number) => [number, number, number];
  /** What stands around the district and hides the sky at its edges: without it, two districts that touch are lit differently on each side. */
  around?: Around;
}
/** Simple shapes of the surroundings. */
export interface Around {
  volumes: { ring: [number, number][]; top: (x: number, z: number) => number }[];
  /** x, ground, z, height, radius. */
  trees: number[][];
  ground: (x: number, z: number) => number;
}
/** How far around the district one looks for what hides the sky, in meters. */
export const AROUND = 80;
/** Tint of a surface nobody has read, from 0 to 255. */
const UNKNOWN: [number, number, number] = [110, 106, 100];
const N = 256;
const LEAF = 0.27;
const FAR = 170;

/** What covers a front besides its walls, and how much light it sends back. */
const OTHERS = { share: 0.32, gray: 0.17 };
/** Indirect light of the district: sky visible from each cell and sunlight reflected by walls, ground and foliage (two bounce passes). */
export async function lighting(district: Scenery, timesOfDay: TimeOfDay[], materialMaps: string, folder: string, dit: (s: string) => void) {
  const margin = district.around ? AROUND : 0;
  const D = margin ? widened(district, margin) : district;
  const { l, h, ground } = D;
  const n1 = l * h;
  const roof = new Float32Array(n1).fill(-1e9);
  const qui = new Int16Array(n1).fill(-1);
  /** Under this altitude, a passage goes through the building. */
  const under = new Float32Array(n1).fill(-1e9);
  const crown = new Float32Array(n1).fill(-1e9);
  const base = new Float32Array(n1).fill(1e9);
  // Roofs at a 1 m step
  {
    let t = 0;
    for (const { b, n, foot } of D.batches)
      for (let k = 0; k < n; k++, t++) {
        const p = D.roofs.slice(t * 9, t * 9 + 9);
        const ax = p[0] - D.X0;
        const az = p[2] - D.Z0;
        const bx = p[3] - D.X0;
        const bz = p[5] - D.Z0;
        const cx = p[6] - D.X0;
        const cz = p[8] - D.Z0;
        const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
        if (Math.abs(d) < 1e-6) continue;
        for (let j = Math.max(0, Math.floor(Math.min(az, bz, cz))); j <= Math.min(h - 1, Math.ceil(Math.max(az, bz, cz))); j++)
          for (let i = Math.max(0, Math.floor(Math.min(ax, bx, cx))); i <= Math.min(l - 1, Math.ceil(Math.max(ax, bx, cx))); i++)
            for (const [ox, oz] of [
              [0.25, 0.25],
              [0.75, 0.25],
              [0.25, 0.75],
              [0.75, 0.75],
            ]) {
              const x = i + ox;
              const z = j + oz;
              const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d;
              const v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
              if (u < 0 || v < 0 || u + v > 1) continue;
              const y = u * p[1] + v * p[4] + (1 - u - v) * p[7];
              const q = j * l + i;
              if (y > roof[q]) {
                roof[q] = y;
                qui[q] = b;
                under[q] = foot ?? -1e9;
              }
            }
      }
  }
  for (const [x, s, z, ht, r, bs] of D.trees)
    for (let j = Math.floor(z - D.Z0 - r); j <= z - D.Z0 + r; j++)
      for (let i = Math.floor(x - D.X0 - r); i <= x - D.X0 + r; i++) {
        if (i < 0 || j < 0 || i >= l || j >= h) continue;
        const d = Math.hypot(i + 0.5 - x + D.X0, j + 0.5 - z + D.Z0) / r;
        if (d > 1) continue;
        const q = j * l + i;
        const m = s + bs + (ht - bs) * 0.42;
        const k = Math.sqrt(1 - d * d);
        crown[q] = Math.max(crown[q], m + (s + ht - m) * k);
        base[q] = Math.min(base[q], m - (m - s - bs) * k);
      }
  for (const [x, s, z, ht] of D.bushes) {
    const q = Math.floor(z - D.Z0) * l + Math.floor(x - D.X0);
    if (q >= 0 && q < n1 && crown[q] < 0) {
      crown[q] = s + ht;
      base[q] = s;
    }
  }
  /** Highest point of the district itself: the volume goes no higher. */
  let own = 0;
  for (let j = margin; j < h - margin; j++) for (let i = margin; i < l - margin; i++) own = Math.max(own, roof[j * l + i], crown[j * l + i]);
  if (district.around) raise(district.around, D, margin, roof, crown, base);
  // Distance to the first obstacle (chamfer) and wall normals
  const df = new Float32Array(n1).fill(1e4);
  for (let q = 0; q < n1; q++) if (roof[q] > 0 || crown[q] > 0) df[q] = 0;
  const R2 = Math.SQRT2;
  for (let j = 0, q = 0; j < h; j++)
    for (let i = 0; i < l; i++, q++) {
      let d = df[q];
      if (i) d = Math.min(d, df[q - 1] + 1);
      if (j) {
        d = Math.min(d, df[q - l] + 1);
        if (i) d = Math.min(d, df[q - l - 1] + R2);
        if (i < l - 1) d = Math.min(d, df[q - l + 1] + R2);
      }
      df[q] = d;
    }
  for (let j = h - 1, q = n1 - 1; j >= 0; j--)
    for (let i = l - 1; i >= 0; i--, q--) {
      let d = df[q];
      if (i < l - 1) d = Math.min(d, df[q + 1] + 1);
      if (j < h - 1) {
        d = Math.min(d, df[q + l] + 1);
        if (i < l - 1) d = Math.min(d, df[q + l + 1] + R2);
        if (i) d = Math.min(d, df[q + l - 1] + R2);
      }
      df[q] = d;
    }
  const nx = new Float32Array(n1);
  const nz = new Float32Array(n1);
  for (let j = 3; j < h - 3; j++)
    for (let i = 3; i < l - 3; i++) {
      const q = j * l + i;
      if (roof[q] < 0) continue;
      let a = 0;
      let b = 0;
      for (let v = -3; v <= 3; v++)
        for (let u = -3; u <= 3; u++)
          if (roof[q + v * l + u] < roof[q] - 2) {
            const k = 1 / (u * u + v * v || 1);
            a += u * k;
            b += v * k;
          }
      const d = Math.hypot(a, b) || 1;
      nx[q] = a / d;
      nz[q] = b / d;
    }
  const sr = (v: number) => (v / 255) ** 2.2;
  const bright = new Float32Array(n1 * 3);
  for (let j = 0, q = 0; j < h; j++)
    for (let i = 0; i < l; i++, q++) {
      const c = D.brightness(i, j).map(sr);
      const y = 0.3 * c[0] + 0.6 * c[1] + 0.1 * c[2] || 0.1;
      const k = Math.min(1.5, Math.max(0.6, 0.17 / y)) * 0.85;
      for (let a = 0; a < 3; a++) bright[q * 3 + a] = Math.min(0.4, c[a] * k);
    }
  // A front is not made of its walls alone: windows, sills and bands send back a gray light. Without them, a street of red brick bathes in red.
  const walls = D.colors.map((c) => (c ? c.map((v) => sr(v) * 0.8 * (1 - OTHERS.share) + OTHERS.gray * OTHERS.share) : [0.3, 0.27, 0.22]));

  // Times of day: sky averaged by direction, shadows cast by buildings and trees
  const dirs = new Float32Array(N * 3);
  for (let k = 0; k < N; k++) {
    const y = 1 - (2 * k + 1) / N;
    const r = Math.sqrt(1 - y * y);
    const a = k * 2.399963;
    dirs.set([Math.cos(a) * r, y, Math.sin(a) * r], k * 3);
  }
  const M = await Promise.all(
    timesOfDay.map(async (m) => {
      const r = SETTINGS[m];
      const s = towardSun(r);
      const im = await sharp(path.join(materialMaps, `sky-${m}.webp`))
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      const { width: w, height: hh } = im.info;
      const sky = new Float32Array(N * 3);
      const weight = new Float32Array(N);
      for (let y = 2; y < hh; y += 5)
        for (let x = 2; x < w; x += 5) {
          const el = (1 - (y + 0.5) / hh) ** 1.7 * Math.PI * 0.5;
          const t = ((x + 0.5) / w) * 2 * Math.PI;
          const dw = Math.cos(el) * (1 - (y + 0.5) / hh) ** 0.7;
          const d = [Math.cos(el) * Math.sin(t), Math.sin(el), Math.cos(el) * Math.cos(t)];
          let mk = 0;
          let mv = -2;
          for (let k = 0; k < N; k++) {
            const v = d[0] * dirs[k * 3] + d[1] * dirs[k * 3 + 1] + d[2] * dirs[k * 3 + 2];
            if (v > mv) {
              mv = v;
              mk = k;
            }
          }
          weight[mk] += dw;
          for (let a = 0; a < 3; a++) {
            const e = (im.data[(y * w + x) * 3 + a] / 255) ** 2;
            sky[mk * 3 + a] += Math.min(3, (1.2 * e) / Math.max(1 - e, 0.015)) * r.sky * dw;
          }
        }
      for (let k = 0; k < N; k++) for (let a = 0; a < 3; a++) sky[k * 3 + a] = weight[k] ? sky[k * 3 + a] / weight[k] : 0;
      const E = r.sun.map((c) => c * r.force);
      const avg = [0, 1, 2].map((a) => {
        let t = 0;
        for (let k = 0; k < N; k++) t += sky[k * 3 + a];
        return t / N;
      });
      const hs = new Float32Array(n1).fill(-1e9);
      const ha = new Float32Array(n1).fill(-1e9);
      const hb = new Float32Array(n1).fill(1e9);
      const ho = Math.hypot(s[0], s[2]);
      const ux = s[0] / ho;
      const uz = s[2] / ho;
      const tan = s[1] / ho;
      for (let j = 0, q = 0; j < h; j++)
        for (let i = 0; i < l; i++, q++)
          for (let t = 1; t * tan < 62; t += 1) {
            const a = Math.floor(i + 0.5 + ux * t);
            const b = Math.floor(j + 0.5 + uz * t);
            if (a < 0 || b < 0 || a >= l || b >= h) break;
            const p = b * l + a;
            if (roof[p] - t * tan > hs[q]) hs[q] = roof[p] - t * tan;
            if (crown[p] > 0) {
              ha[q] = Math.max(ha[q], crown[p] - t * tan);
              hb[q] = Math.min(hb[q], base[p] - t * tan);
            }
          }
      return { name: m, s, E, sky, avg, hs, ha, hb };
    }),
  );

  // Cells of the volume
  const { stride, storeys: ne } = VOLUME;
  const cx = Math.ceil((l - 2 * margin - 1) / stride);
  const cz = Math.ceil((h - 2 * margin - 1) / stride);
  const nc = cx * cz * ne;
  const dx = (l - 2 * margin - 1) / cx;
  const dz = (h - 2 * margin - 1) / cz;
  const alts = [...district.ground].sort((a, b) => a - b);
  const y0 = Math.round(alts[Math.floor(alts.length * 0.04)] - 1);
  let ymax = 0;
  for (const t of roof) ymax = Math.max(ymax, t);
  for (const t of crown) ymax = Math.max(ymax, t);
  const Hv = Math.ceil(own - y0 + 6);
  const yDe = (k: number) => y0 + Hv * ((k + 0.5) / ne) ** 2;
  const nm = M.length;
  const vol = new Float32Array(nc * nm * 12);
  const valid = new Uint8Array(nc);
  let prec: Float32Array | null = null;
  const cellOf = (x: number, y: number, z: number) => {
    const i = Math.max(0, Math.min(cx - 1, Math.floor((x - margin) / dx)));
    const j = Math.max(0, Math.min(cz - 1, Math.floor((z - margin) / dz)));
    const k = Math.max(0, Math.min(ne - 1, Math.floor(Math.sqrt(Math.max(0, (y - y0) / Hv)) * ne)));
    return (k * cz + j) * cx + i;
  };
  const acc = new Float64Array(nm * 12);
  const leaf = [0.17, 0.25, 0.09];
  const L = [0, 0, 0];
  /** Light sent back to the point (x, y, z) by a surface of tint `al` and normal (a, b, c), for time of day `m`. */
  const bounceBack = (
    m: number,
    x: number,
    y: number,
    z: number,
    a: number,
    b: number,
    c: number,
    al: ArrayLike<number>,
    o: number,
    leaf: boolean,
  ) => {
    const mo = M[m];
    const q = Math.max(0, Math.min(h - 1, z | 0)) * l + Math.max(0, Math.min(l - 1, x | 0));
    let v = y > mo.hs[q] - 0.4 ? 1 : 0;
    if (v && y < mo.ha[q] && y > mo.hb[q]) v = 0.22;
    const nl = leaf ? 0.42 : Math.max(0, a * mo.s[0] + b * mo.s[1] + c * mo.s[2]) * 1;
    const sv = nl * v;
    if (prec) {
      const p = (cellOf(x + a * 1.5, y + b * 0.7, z + c * 1.5) * nm + m) * 12;
      const ls = 1 + 2 * (prec[p + 3] * a + prec[p + 4] * b + prec[p + 5] * c);
      const lb = 1 + 2 * (prec[p + 9] * a + prec[p + 10] * b + prec[p + 11] * c);
      for (let k = 0; k < 3; k++)
        L[k] =
          al[o + k] *
          ((mo.E[k] * sv) / Math.PI + (leaf ? 0.6 : 1) * (prec[p + k] * Math.max(0, leaf ? 1 : ls) + prec[p + 6 + k] * Math.max(0, leaf ? 1 : lb)));
    } else {
      const oc = b > 0.5 ? 1.3 : 0.7;
      for (let k = 0; k < 3; k++) L[k] = al[o + k] * ((mo.E[k] * sv) / Math.PI + mo.avg[k] * oc);
    }
  };
  const pass = (nd: number, leave: Float32Array) => {
    const jump = N / nd;
    for (let k = 0, id = 0; k < ne; k++)
      for (let j = 0; j < cz; j++)
        for (let i = 0; i < cx; i++, id++) {
          const X = margin + (i + 0.5) * dx;
          const Z = margin + (j + 0.5) * dz;
          const Y = yDe(k);
          const q0 = (Z | 0) * l + (X | 0);
          valid[id] = Y > ground[q0] + 0.25 && (Y > roof[q0] + 0.3 || Y < under[q0] - 0.3) ? 1 : 0;
          if (!valid[id]) continue;
          acc.fill(0);
          for (let r = 0; r < N; r += jump) {
            const a = dirs[r * 3];
            const b = dirs[r * 3 + 1];
            const c = dirs[r * 3 + 2];
            const ho = Math.sqrt(a * a + c * c) + 1e-4;
            let x = X;
            let y = Y;
            let z = Z;
            let T = 1;
            let t = 0;
            let end = 0;
            let qa = q0;
            const pose = (m: number, w: number) => {
              const p = m * 12 + 6;
              const lu = (0.3 * L[0] + 0.6 * L[1] + 0.1 * L[2]) * w;
              acc[p] += L[0] * w;
              acc[p + 1] += L[1] * w;
              acc[p + 2] += L[2] * w;
              acc[p + 3] += lu * a;
              acc[p + 4] += lu * b;
              acc[p + 5] += lu * c;
            };
            for (let e = 0; e < 400 && !end; e++) {
              const u = x | 0;
              const v = z | 0;
              if (x < 0 || z < 0 || u >= l || v >= h || t > FAR || y > ymax + 1) break;
              const q = v * l + u;
              if (y < roof[q] && y > under[q]) {
                const to = qa === q || (roof[qa] > 0 && y + 0.6 > roof[q]);
                const ib = qui[q];
                const al = walls[ib] ?? walls[0];
                for (let m = 0; m < nm; m++) {
                  if (to) bounceBack(m, x, y + 0.6, z, 0, 1, 0, bright, q * 3, false);
                  else bounceBack(m, x - a, y, z - c, nx[q], 0, nz[q], al, 0, false);
                  pose(m, T);
                }
                end = 1;
                break;
              }
              if (y <= ground[q] + 0.03) {
                for (let m = 0; m < nm; m++) {
                  bounceBack(m, x, ground[q] + 0.1, z, 0, 1, 0, bright, q * 3, false);
                  pose(m, T);
                }
                end = 1;
                break;
              }
              qa = q;
              let s: number;
              if (df[q] <= 1.5) {
                s = 0.75;
                if (y < crown[q] && y > base[q]) {
                  const f = 1 - Math.exp(-LEAF * s);
                  for (let m = 0; m < nm; m++) {
                    bounceBack(m, x, y, z, 0, 0, 0, leaf, 0, true);
                    pose(m, T * f);
                  }
                  T *= 1 - f;
                  if (T < 0.04) {
                    end = 1;
                    break;
                  }
                }
              } else s = (df[q] - 1.2) / ho;
              if (b < 0) {
                const g = (y - ground[q]) / -b;
                if (g < s) s = Math.max(0.05, g);
              } else s = Math.min(s, 25);
              x += a * s;
              y += b * s;
              z += c * s;
              t += s;
            }
            if (!end)
              for (let m = 0; m < nm; m++) {
                const p = m * 12;
                const mo = M[m];
                if (b > 0) {
                  const f = T * (b < 0.12 ? 0.55 + 3.75 * b : 1);
                  const R0 = mo.sky[r * 3] * f;
                  const R1 = mo.sky[r * 3 + 1] * f;
                  const R3 = mo.sky[r * 3 + 2] * f;
                  const lu = 0.3 * R0 + 0.6 * R1 + 0.1 * R3;
                  acc[p] += R0;
                  acc[p + 1] += R1;
                  acc[p + 2] += R3;
                  acc[p + 3] += lu * a;
                  acc[p + 4] += lu * b;
                  acc[p + 5] += lu * c;
                } else {
                  for (let w = 0; w < 3; w++) L[w] = 0.17 * ((mo.E[w] * mo.s[1] * 0.6) / Math.PI + mo.avg[w] * 1.4);
                  pose(m, T);
                }
              }
          }
          const o = id * nm * 12;
          for (let m = 0; m < nm; m++)
            for (const g of [0, 6]) {
              const p = m * 12 + g;
              const lu = 0.3 * acc[p] + 0.6 * acc[p + 1] + 0.1 * acc[p + 2];
              for (let w = 0; w < 3; w++) {
                leave[o + p + w] = acc[p + w] / nd;
                leave[o + p + 3 + w] = lu > 1e-9 ? acc[p + 3 + w] / lu : 0;
              }
            }
        }
    // Cells inside walls or underground: they take the light of their neighbors, so that nothing leaks through facades.
    const ok = valid.slice();
    for (let j = 0; j < cz; j++)
      for (let i = 0; i < cx; i++)
        for (let k = ne - 2; k >= 0; k--) {
          const id = (k * cz + j) * cx + i;
          const up = id + cz * cx;
          if (!ok[id] && ok[up] && yDe(k) <= ground[((margin + (j + 0.5) * dz) | 0) * l + ((margin + (i + 0.5) * dx) | 0)] + 0.25) {
            leave.copyWithin(id * nm * 12, up * nm * 12, (up + 1) * nm * 12);
            ok[id] = 1;
          }
        }
    for (let it = 0; it < 5; it++) {
      const av = ok.slice();
      for (let k = 0, id = 0; k < ne; k++)
        for (let j = 0; j < cz; j++)
          for (let i = 0; i < cx; i++, id++) {
            if (av[id]) continue;
            let s = 0;
            const som = new Float64Array(nm * 12);
            for (let c = -1; c <= 1; c++)
              for (let b = -1; b <= 1; b++) {
                const jj = j + c;
                const ii = i + b;
                if (jj < 0 || ii < 0 || jj >= cz || ii >= cx) continue;
                const o = (k * cz + jj) * cx + ii;
                if (!av[o]) continue;
                const w = b && c ? 0.6 : 1;
                s += w;
                for (let q = 0; q < nm * 12; q++) som[q] += leave[o * nm * 12 + q] * w;
              }
            if (s) {
              for (let q = 0; q < nm * 12; q++) leave[id * nm * 12 + q] = som[q] / s;
              ok[id] = 1;
            }
          }
    }
  };
  const v1 = new Float32Array(nc * nm * 12);
  pass(128, v1);
  dit(`indirect light: first bounce, ${cx} × ${cz} × ${ne} cells`);
  prec = v1;
  pass(256, vol);

  // Four blocks side by side, one storey per row; square root for the dark tones. Around each, its last cells again: without them, the compression
  // mixes the colors of two blocks, and the sides of a district turn green.
  const infos: Record<string, unknown> = { cx, cz, ne, y0, hv: Hv, sky: {} };
  let bytes = 0;
  for (let m = 0; m < nm; m++) {
    const { gutter } = VOLUME;
    const [wide, deep] = [cx + 2 * gutter, cz + 2 * gutter];
    const W = wide * 4;
    const im = Buffer.alloc(W * deep * ne * 3);
    const within = (v: number, n: number) => Math.min(n - 1, Math.max(0, v - gutter));
    const ma = [VOLUME.maxSky, VOLUME.maxBounce];
    for (let k = 0; k < ne; k++)
      for (let j = 0; j < deep; j++)
        for (let i = 0; i < wide; i++)
          for (let b = 0; b < 4; b++) {
            const id = (k * cz + within(j, cz)) * cx + within(i, cx);
            const o = (id * nm + m) * 12 + b * 3;
            const p = ((k * deep + j) * W + b * wide + i) * 3;
            for (let w = 0; w < 3; w++)
              im[p + w] = Math.round(255 * Math.min(1, Math.max(0, b % 2 ? vol[o + w] * 0.5 + 0.5 : Math.sqrt(vol[o + w] / ma[b >> 1]))));
          }
    const f = await sharp(im, { raw: { width: W, height: deep * ne, channels: 3 } })
      .webp({ quality: 93, smartSubsample: true, effort: 5 })
      .toFile(path.join(folder, `indirect-${M[m].name}.webp`));
    bytes += f.size;
    const mo = M[m];
    (infos.sky as Record<string, number>)[mo.name] = +(0.3 * mo.avg[0] + 0.6 * mo.avg[1] + 0.1 * mo.avg[2]).toFixed(4);
  }
  dit(`indirect light: ${(bytes / 1024).toFixed(0)} KB for ${nm} times of day`);
  return infos;
}

/** The same district on a larger grid: what is known of it stays in the middle. */
function widened(D: Scenery, m: number): Scenery {
  const [l, h] = [D.l + 2 * m, D.h + 2 * m];
  const ground = new Float32Array(l * h);
  const inside = (i: number, j: number) => i >= m && j >= m && i < l - m && j < h - m;
  for (let j = 0; j < h; j++)
    for (let i = 0; i < l; i++) ground[j * l + i] = inside(i, j) ? D.ground[(j - m) * D.l + i - m] : D.around!.ground(D.X0 - m + i, D.Z0 - m + j);
  return { ...D, X0: D.X0 - m, Z0: D.Z0 - m, l, h, ground, brightness: (i, j) => (inside(i, j) ? D.brightness(i - m, j - m) : UNKNOWN) };
}

/** Buildings and trees of the surroundings, at a 1 m step, outside the district only. */
function raise(around: Around, { X0, Z0, l, h, ground }: Scenery, m: number, roof: Float32Array, crown: Float32Array, base: Float32Array) {
  const outside = (i: number, j: number) => i < m || j < m || i >= l - m || j >= h - m;
  for (const { ring, top } of around.volumes) {
    const [xs, zs] = [ring.map((p) => p[0] - X0), ring.map((p) => p[1] - Z0)];
    for (let j = Math.max(0, Math.floor(Math.min(...zs))); j <= Math.min(h - 1, Math.max(...zs)); j++)
      for (let i = Math.max(0, Math.floor(Math.min(...xs))); i <= Math.min(l - 1, Math.max(...xs)); i++) {
        if (!outside(i, j)) continue;
        const [x, z] = [i + 0.5, j + 0.5];
        let within = false;
        for (let a = 0, b = xs.length - 1; a < xs.length; b = a++)
          if (zs[a] > z !== zs[b] > z && x < ((xs[b] - xs[a]) * (z - zs[a])) / (zs[b] - zs[a]) + xs[a]) within = !within;
        const q = j * l + i;
        if (within) roof[q] = Math.max(roof[q], top(x + X0, z + Z0));
      }
  }
  for (const [x, , z, high, r] of around.trees)
    for (let j = Math.floor(z - Z0 - r); j <= z - Z0 + r; j++)
      for (let i = Math.floor(x - X0 - r); i <= x - X0 + r; i++) {
        if (i < 0 || j < 0 || i >= l || j >= h || !outside(i, j)) continue;
        const d = Math.hypot(i + 0.5 - x + X0, j + 0.5 - z + Z0) / r;
        if (d > 1) continue;
        const q = j * l + i;
        const k = Math.sqrt(1 - d * d);
        crown[q] = Math.max(crown[q], ground[q] + high * (0.6 + 0.4 * k));
        base[q] = Math.min(base[q], ground[q] + high * (0.6 - 0.3 * k));
      }
}
