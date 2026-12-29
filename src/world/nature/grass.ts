import * as THREE from "three";
import { applyLighting, shared } from "../../rendering/lighting.ts";

const hatched = (a: number, b: number, c: number) => {
  let h = Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(c | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
/** A tuft: curved blades, uv.y = height along the blade. Far away, fewer and wider blades, a single triangle each. */
function tuft(blades: number, radius: number, far: boolean) {
  const p: number[] = [];
  const n: number[] = [];
  const uv: number[] = [];
  const id: number[] = [];
  for (let i = 0; i < blades; i++) {
    const a = i * 2.39996 + hatched(i, 1, 5);
    const r = radius * Math.sqrt((i + 0.5) / blades);
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    const o = hatched(i, 2, 7) * 6.283;
    const h = 0.5 + 0.5 * hatched(i, 3, 11);
    const w = (0.0034 + 0.0028 * hatched(i, 4, 13)) * (far ? 2.5 : 1);
    const c = 0.25 + 0.65 * hatched(i, 5, 17);
    const dx = Math.cos(o);
    const dz = Math.sin(o);
    const b = p.length / 3;
    for (const [t, l] of far
      ? [
          [0, 1],
          [1, 0],
        ]
      : [
          [0, 1],
          [0.55, 0.75],
          [1, 0],
        ]) {
      const e = c * t * t * 0.09;
      for (const s of l ? [-1, 1] : [0]) {
        p.push(x + dx * e - dz * w * l * s, h * t, z + dz * e + dx * w * l * s);
        n.push(dx * 0.5, 0.85, dz * 0.5);
        uv.push(hatched(i, 6, 19), t);
      }
    }
    if (far) id.push(b, b + 1, b + 2);
    else id.push(b, b + 1, b + 3, b, b + 3, b + 2, b + 2, b + 3, b + 4);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(n, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(id);
  return geometry;
}
/** Fallen leaf, slightly folded. */
function leaf() {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute([0, 0.004, -1, 0.55, 0.16, -0.2, 0.42, 0.1, 0.45, 0, 0, 1, -0.42, 0.12, 0.45, -0.55, 0.2, -0.2], 3),
  );
  geometry.setIndex([0, 5, 3, 5, 4, 3, 0, 3, 1, 1, 3, 2]);
  geometry.computeVertexNormals();
  return geometry;
}

/** Heads of white clover on a lawn: how far from the player, in meters, how far apart at most, and how high. */
const CLOVER = { reach: 8, step: 0.16, high: 0.075, most: 520 };

export interface Carpet {
  group: THREE.Group;
  follow: (x: number, z: number, groundTop: number) => void;
}
/**
 * Volumetric grass, clover and fallen leaves around the player: beyond that, the ground material takes over. The terrain is cut into 4 m tiles, sown once and for all when approached.
 * `wild`: wasteland, taller and yellower than a lawn.
 */
export function buildGrass(
  grass: (x: number, z: number) => number,
  wild: (x: number, z: number) => boolean,
  ground: (x: number, z: number) => number,
  trees: number[][],
  lite: boolean,
  joints: { a: number[]; b: number[]; w: number }[] = [],
): Carpet {
  const R = lite ? 9 : 25;
  const near = lite ? 4 : 8.5;
  const stride = lite ? 0.25 : 0.118;
  const K = 4;
  const group = new THREE.Group();
  group.name = "grass";
  const material = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.62 });
  const matrix = new THREE.Matrix4();
  const rotation = new THREE.Quaternion();
  const Y = new THREE.Vector3(0, 1, 0);
  const P = new THREE.Vector3();
  const S = new THREE.Vector3();
  const center = { value: new THREE.Vector2() };
  material.onBeforeCompile = (s) => {
    s.uniforms.tWind = shared.time;
    s.uniforms.cH = center;
    s.vertexShader = s.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute vec4 a1, a2; uniform float tWind; uniform vec2 cH; varying vec2 vBr; varying vec4 vTe;",
      )
      .replace(
        "#include <beginnormal_vertex>",
        `
          float cB = cos(a1.w), sB = sin(a1.w);
          vec3 objectNormal = vec3(normal.x * cB + normal.z * sB, normal.y, normal.z* cB - normal.x * sB);
        `,
      )
      .replace(
        "#include <begin_vertex>",
        `
          vBr = vec2(uv.x, uv.y);
          vTe = vec4(mix(vec3(.046, .104, .017) + vec3(.046, .070, .014) * a2.z, vec3(.080, .122, .030) + vec3(.080, .060, .018) * a2.z, a2.w), a2.w);
          float dI = distance(a1.xz, cH);
          vec3 transformed = vec3((position.x * cB + position.z * sB) * a2.y, position.y* a2.x * (1. - smoothstep(${(R * 0.7).toFixed(2)}, ${R.toFixed(2)}, dI)),
                                  (position.z * cB - position.x * sB) * a2.y);
          float vi = sin(tWind * 2.1 + a1.x * .9 + a1.z * .7) * .5 + sin(tWind * 4.7 + a1.x * 3.1) * .22;
          transformed.xz += vec2(vi, vi * .6) * .20 * uv.y * uv.y * a2.x;
          transformed += a1.xyz;
        `,
      );
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vBr; varying vec4 vTe;")
      .replace(
        "#include <color_fragment>",
        `
          diffuseColor.rgb = vTe.rgb * mix(.34, 1.28, smoothstep(0., .9, vBr.y)) * (.74 + .50 * vBr.x) *
                             mix(vec3(1.), vec3(1.42, 1.14, .74), step(mix(.95, .84, vTe.a), vBr.x));
        `,
      )
      .replace(
        "#include <normal_fragment_begin>",
        "#include <normal_fragment_begin>\n normal = normalize(mix(normal, (viewMatrix * vec4(0., 1., 0., 0.)).xyz, .62));",
      );
  };
  material.userData.key = `grass${lite}`;
  material.userData.grain = 0;
  applyLighting(material, { height: 4 });
  const shapes = [tuft(lite ? 6 : 8, stride * 0.75, false), tuft(lite ? 4 : 5, stride * 0.9, true)];
  // Grassy joints between curbs and walls: a tuft every 9 cm, one in three missing; stored by tile
  const key = (i: number, j: number) => i * 65536 + j;
  const ends = new Map<number, number[]>();
  joints.forEach((t, k) => {
    const L = Math.hypot(t.b[0] - t.a[0], t.b[1] - t.a[1]) || 1;
    const ux = (t.b[0] - t.a[0]) / L;
    const uz = (t.b[1] - t.a[1]) / L;
    const pj = lite ? 0.16 : 0.09;
    for (let i = 0; i * pj < L; i++) {
      const c = hatched(k, i, 31);
      const d = hatched(k, Math.floor(i / 7), 33);
      if (c < 0.12 + 0.5 * d) continue;
      const o = (hatched(k, i, 34) - 0.5) * t.w * 0.7;
      const px = t.a[0] + ux * i * pj + uz * o;
      const pz = t.a[1] + uz * i * pj - ux * o;
      const h = 0.035 + 0.055 * c * c + (c > 0.97 ? 0.12 : 0);
      const n = key(Math.floor(px / K) + 32768, Math.floor(pz / K) + 32768);
      (ends.get(n) ?? ends.set(n, []).get(n)!).push(px, 0, pz, c * 40, h, 0.45 + 0.35 * c, 0.3 + 0.6 * d, 1);
    }
  });
  interface Tile {
    o: THREE.Mesh;
    g: THREE.InstancedBufferGeometry[];
    n: number;
  }
  const tiles = new Map<number, Tile | null>();
  const shell = new THREE.Group();
  group.add(shell);
  /** Sows a tile; the tufts are shuffled, so that only a share is drawn far away. */
  const sow = (i: number, j: number): Tile | null => {
    const l: number[] = [];
    const N = Math.round(K / stride);
    const i0 = i * N;
    const j0 = j * N;
    const e = K / N;
    for (let b = 0; b < N; b++)
      for (let a = 0; a < N; a++) {
        const u = i0 + a;
        const v = j0 + b;
        const px = (u + hatched(u, v, 1)) * e;
        const pz = (v + hatched(u, v, 2)) * e;
        const w = grass(px, pz);
        if (w < 0.25 + 0.5 * hatched(u, v, 3)) continue;
        const c = hatched(u, v, 4);
        const heap = hatched(Math.floor(px / 1.7), Math.floor(pz / 1.7), 5);
        const rough = wild(px, pz);
        const freewheel = c > (rough ? 0.985 : 0.997);
        l.push(
          px,
          0,
          pz,
          hatched(u, v, 6) * 6.283,
          freewheel ? 0.13 + 0.12 * hatched(u, v, 7) : (0.04 + 0.045 * c + (rough ? 0.05 : 0.02) * heap) * (0.6 + 0.4 * w),
          1,
          heap * 0.5 + c * 0.5,
          rough ? 1 : 0,
        );
      }
    const jo = ends.get(key(i + 32768, j + 32768));
    if (jo) for (const v of jo) l.push(v);
    const n = l.length / 8;
    if (!n) return null;
    const order = Array.from({ length: n }, (_, k) => k).sort((a, b) => hatched(a, n, 8) - hatched(b, n, 8));
    const d1 = new Float32Array(n * 4);
    const d2 = new Float32Array(n * 4);
    let y0 = 1e9;
    let y1 = -1e9;
    order.forEach((k, r) => {
      const o = k * 8;
      const y = ground(l[o], l[o + 2]) - 0.006;
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
      d1.set([l[o], y, l[o + 2], l[o + 3]], r * 4);
      d2.set([l[o + 4], l[o + 5], l[o + 6], l[o + 7]], r * 4);
    });
    const attr = new THREE.InstancedBufferAttribute(d1, 4);
    const attr2 = new THREE.InstancedBufferAttribute(d2, 4);
    const bs = new THREE.Sphere(new THREE.Vector3((i + 0.5) * K, (y0 + y1) / 2, (j + 0.5) * K), K * 0.75 + (y1 - y0) / 2);
    const g = shapes.map((geometry) => {
      const geometry2 = new THREE.InstancedBufferGeometry();
      for (const k of Object.keys(geometry.attributes)) geometry2.setAttribute(k, geometry.attributes[k]);
      geometry2.setIndex(geometry.index);
      geometry2.setAttribute("a1", attr);
      geometry2.setAttribute("a2", attr2);
      geometry2.boundingSphere = bs;
      return geometry2;
    });
    const mesh = new THREE.Mesh(g[0], material);
    mesh.name = "grass";
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    shell.add(mesh);
    return { o: mesh, g, n };
  };
  const material2 = applyLighting(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.8 }), { height: 4 });
  const instances = new THREE.InstancedMesh(leaf(), material2, lite ? 260 : 900);
  const color = new THREE.Color();
  instances.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  instances.setColorAt(0, color.set(1));
  instances.frustumCulled = false;
  instances.receiveShadow = true;
  instances.count = 0;
  instances.name = "fallen-leaves";
  group.add(instances);
  const clover = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(0.0105, 0).scale(1, 0.8, 1),
    applyLighting(new THREE.MeshStandardMaterial({ color: 0xe9e4d6, roughness: 0.85 }), { height: 4 }),
    lite ? 1 : CLOVER.most,
  );
  clover.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  clover.frustumCulled = false;
  clover.receiveShadow = true;
  clover.count = 0;
  clover.name = "clover";
  group.add(clover);
  /** Grows in patches, always at the same places. */
  const flower = (x: number, z: number) => {
    const { reach, step, high, most } = CLOVER;
    const [i0, j0] = [Math.floor((x - reach) / step), Math.floor((z - reach) / step)];
    const side = Math.ceil((2 * reach) / step);
    let n = 0;
    for (let j = j0; j < j0 + side && n < most; j++)
      for (let i = i0; i < i0 + side && n < most; i++) {
        const patch = hatched(Math.floor(i / 11), Math.floor(j / 11), 41) * 0.6 + hatched(Math.floor(i / 4), Math.floor(j / 4), 42) * 0.4;
        if (hatched(i, j, 43) > (patch - 0.5) * 0.9) continue;
        const [px, pz] = [(i + hatched(i, j, 44)) * step, (j + hatched(i, j, 45)) * step];
        if (Math.hypot(px - x, pz - z) > reach || grass(px, pz) < 0.7 || wild(px, pz)) continue;
        const e = 0.7 + 0.6 * hatched(i, j, 46);
        matrix.makeScale(e, e, e).setPosition(px, ground(px, pz) + high * (0.7 + 0.5 * hatched(i, j, 47)), pz);
        clover.setMatrixAt(n++, matrix);
      }
    clover.count = n;
    clover.instanceMatrix.needsUpdate = true;
  };
  const TINTS = [0x6b4d2a, 0x8a6a34, 0x9c7a3c, 0x5b4426, 0x6f7440, 0x7d5a30].map((c) => new THREE.Color(c));
  let ox = 1e9;
  let oz = 1e9;
  const follow = (x: number, z: number, top: number) => {
    group.visible = top < 14;
    center.value.set(x, z);
    if (!group.visible) return;
    const far = Math.hypot(x - ox, z - oz);
    let rest = far > 12 ? 1e9 : 2;
    const i0 = Math.floor((x - R) / K);
    const i1 = Math.floor((x + R) / K);
    const j0 = Math.floor((z - R) / K);
    const j1 = Math.floor((z + R) / K);
    for (const object of shell.children) object.visible = false;
    const lack: [number, number, number][] = [];
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const d = Math.hypot((i + 0.5) * K - x, (j + 0.5) * K - z);
        if (d > R + K * 0.5) continue;
        const k = key(i + 32768, j + 32768);
        const c = tiles.get(k);
        if (c === undefined) {
          lack.push([d, i, j]);
          continue;
        }
        if (!c) continue;
        const p = d < near + K * 0.6;
        c.o.visible = true;
        c.o.geometry = c.g[p ? 0 : 1];
        c.g[p ? 0 : 1].instanceCount = p ? c.n : Math.ceil(c.n * Math.max(0.28, 1.25 - d / 19));
      }
    if (lack.length) {
      lack.sort((a, b) => a[0] - b[0]);
      for (const [, i, j] of lack) {
        if (rest-- <= 0) break;
        const c = sow(i, j);
        tiles.set(key(i + 32768, j + 32768), c);
        if (c)
          c.g.forEach((geometry) => {
            geometry.instanceCount = c.n;
          });
      }
    }
    if (far < 1.4) return;
    ox = x;
    oz = z;
    if (!lite) flower(x, z);
    let f = 0;
    const mf = instances.instanceMatrix.count;
    for (const [k, t] of trees.entries()) {
      const d = Math.hypot(t[0] - x, t[2] - z);
      if (d > 26 || t[3] < 3.5) continue;
      const nb = lite ? 18 : 60;
      for (let i = 0; i < nb && f < mf; i++) {
        const a = hatched(k, i, 21) * 6.283;
        const r = 0.35 + 1.5 * t[4] * hatched(k, i, 22) ** 0.8;
        const px = t[0] + Math.cos(a) * r;
        const pz = t[2] + Math.sin(a) * r;
        const e = 0.018 + 0.02 * hatched(k, i, 23);
        if (Math.hypot(px - x, pz - z) > 20) continue;
        matrix.compose(
          P.set(px, ground(px, pz) + 0.004, pz),
          rotation.setFromAxisAngle(Y, hatched(k, i, 24) * 6.283),
          S.set(e, e, e * (1.1 + 0.5 * hatched(k, i, 25))),
        );
        instances.setMatrixAt(f, matrix);
        instances.setColorAt(f, TINTS[Math.floor(hatched(k, i, 26) * 6)]);
        f++;
      }
    }
    instances.count = f;
    instances.instanceMatrix.needsUpdate = true;
    instances.instanceColor!.needsUpdate = true;
  };
  return { group, follow };
}
