/** Slims public/models/people.json: main mesh limited to 14,000 triangles, plus a distant version that shares the same vertices. Usage: npx tsx tools/models/light-people.ts public/models/people.json */
import { readFileSync, writeFileSync } from "node:fs";
import { MeshoptSimplifier as S } from "meshoptimizer";

await S.ready;
const f = process.argv[2];
const D = JSON.parse(readFileSync(f, "utf8"));
const oct = (s: string) => {
  const b = Buffer.from(s, "base64");
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
};
const b64 = (a: ArrayBufferView) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString("base64");
for (const [n, g] of Object.entries<any>(D.people)) {
  if (g.i2) continue;
  const p = new Int16Array(oct(g.p));
  const P = Float32Array.from(p, (x) => (x / 32767) * g.e);
  const N = new Int8Array(oct(g.n));
  const U = new Int16Array(oct(g.u));
  const I = Uint32Array.from(new Uint16Array(oct(g.i)));
  const nb = p.length / 3;
  const A = new Float32Array(nb * 5);
  for (let k = 0; k < nb; k++)
    A.set([N[k * 3] / 127, N[k * 3 + 1] / 127, N[k * 3 + 2] / 127, (U[k * 2] / 32767) * 6, (U[k * 2 + 1] / 32767) * 6], k * 5);
  const toward = (n: number, e: number) =>
    I.length / 3 <= n ? I : S.simplifyWithAttributes(I, P, 3, A, 5, [0.25, 0.25, 0.25, 0.6, 0.6], null, n * 3, e, [])[0];
  const i1 = toward(14000, 0.012);
  let i2 = toward(2200, 0.12);
  if (i2.length > 3300 * 3) i2 = S.simplifySloppy(I, P, 3, null, 2400 * 3, 0.1)[0];
  const brandNew = new Int32Array(nb).fill(-1);
  let m = 0;
  for (const i of [...i1, ...i2]) if (brandNew[i] < 0) brandNew[i] = m++;
  const keep = <T extends Int16Array | Int8Array | Uint8Array>(a: T, d: number) => {
    const r = new (a.constructor as any)(m * d) as T;
    for (let k = 0; k < nb; k++) if (brandNew[k] >= 0) for (let q = 0; q < d; q++) r[brandNew[k] * d + q] = a[k * d + q];
    return b64(r);
  };
  Object.assign(g, {
    p: keep(p, 3),
    n: keep(N, 3),
    u: keep(U, 2),
    oi: keep(new Uint8Array(oct(g.oi)), 4),
    ow: keep(new Uint8Array(oct(g.ow)), 4),
    i: b64(Uint16Array.from(i1, (x) => brandNew[x])),
    i2: b64(Uint16Array.from(i2, (x) => brandNew[x])),
  });
  console.log(n, I.length / 3, "→", i1.length / 3, "et", i2.length / 3, "triangles,", m, "vertices");
}
writeFileSync(f, JSON.stringify(D));
console.log((JSON.stringify(D).length / 1e6).toFixed(2), "Mo");
