import * as THREE from "three";
import { assumed, center, connect, NT, rays, trunk } from "../../data/branches.ts";
import { bytes } from "../../data/reading.ts";
import { applyLighting, shared } from "../../rendering/lighting.ts";
import { rand } from "../../shared/random.ts";
import { materialMaps } from "../material-maps.ts";
import { CUTOUT, MATF, NORMALEF, sunDir, WIND } from "./foliage.ts";

/** LiDAR foliage points: number and size of the cells per tree, then position on three bytes and parent on two, in base64. */
export interface Canopies {
  n: number[];
  v: number[];
  q: string;
  p: string;
}
type Shader = THREE.WebGLProgramParametersWithUniforms;

/** Each tree is unique: its twigs sit on the vegetation points measured by the LiDAR and are connected by computed branches. The nodes live in a texture; each frame only picks which ones to draw. */
export function plantCanopies(trees: number[][], H: Canopies | undefined, map: THREE.Texture, relief: THREE.Texture | null, lite: boolean) {
  const group = new THREE.Group();
  const fineness: THREE.Object3D[] = [];
  const q8 = H ? bytes(H.q) : null;
  const p8 = H ? bytes(H.p) : null;
  const random = rand(93200);
  // --- Nodes: position and radius of each point, position of its parent
  const stride = [0];
  H?.n.forEach((n, k) => {
    stride[k + 1] = stride[k] + n;
  }); /** Index of the measured canopy, -1 if it is assumed. */
  const crown = trees.map((t) => (H && (t[7] ?? -1) >= 0 ? t[7] : -1));
  const nb = trees.map(
    (t, i) => (crown[i] >= 0 ? H!.n[crown[i]] : 0) || (lite ? 90 : Math.round(Math.min(400, Math.max(90, 70 + t[4] * (t[3] - t[5]) * 14)))),
  );
  const total = nb.reduce((a, n) => a + n + NT, 0);
  const W = 1024;
  const tN = new Float32Array(W * Math.ceil((total * 2) / W) * 4);
  const tA = new Float32Array(W * Math.ceil((trees.length * 3) / W) * 4);
  const bright = new Uint8Array(trees.length);
  const start: number[] = [];
  const leafage = new Float32Array(total);
  const branches = new Float32Array(total);
  const info: { f: number; b: number; thick: number }[] = [];
  let o = 0;
  let nf = 0;
  let tally = 0;
  trees.forEach((t, i) => {
    const [X, ground, Z, h, r] = t;
    const n = nb[i];
    const ci = crown[i];
    const real = ci >= 0;
    const lu = real ? stride[ci] : 0;
    const base = real || (t[6] ?? -1) >= 0 ? t[5] : h > 6 ? Math.max(t[5], Math.min(2.9, h * 0.36)) : t[5];
    let q: Float32Array;
    let by: Uint16Array;
    if (real) {
      const e = 1.6 * Math.max(1, r) + 0.5;
      q = new Float32Array(n * 3);
      by = new Uint16Array(n);
      for (let k = 0; k < n; k++) {
        const c = (lu + k) * 3;
        q[k * 3] = ((q8![c] - 128) / 127) * e;
        q[k * 3 + 1] = (q8![c + 1] / 250) * h;
        q[k * 3 + 2] = ((q8![c + 2] - 128) / 127) * e;
        by[k] = p8![(lu + k) * 2] | (p8![(lu + k) * 2 + 1] << 8);
      }
    } else {
      q = assumed(h, base, r, n, random);
      by = new Uint16Array(0);
    }
    const m = center(q);
    const T = trunk(h, base, m[0], m[1], i * 0.618);
    if (!real) by = connect(T, q);
    const R = rays(by, h, r);
    const P = (k: number) => (k < NT ? T[k] : [q[(k - NT) * 3], q[(k - NT) * 3 + 1], q[(k - NT) * 3 + 2]]);
    const wires = new Float32Array(NT + n);
    const elder = new Int32Array(NT + n).fill(-1);
    for (let k = 0; k < n; k++) {
      const p = by[k];
      if (R[NT + k] > wires[p]) {
        wires[p] = R[NT + k];
        elder[p] = NT + k;
      }
    }
    for (let k = 0; k < NT + n; k++) {
      const a = P(k);
      const p = k < NT ? Math.max(0, k - 1) : by[k - NT];
      const b = P(p);
      const c = (o + k) * 8;
      const r0 = k < NT ? R[p] : elder[p] === k && p >= NT ? R[p] : Math.min(R[p], R[k] * 1.25);
      tN[c] = X + a[0];
      tN[c + 1] = ground + a[1];
      tN[c + 2] = Z + a[2];
      tN[c + 3] = R[k];
      tN[c + 4] = X + b[0];
      tN[c + 5] = ground + b[1];
      tN[c + 6] = Z + b[2];
      tN[c + 7] = i + Math.min(0.95, r0);
    }
    // box of the canopy, without the branches sticking out
    const ys = Array.from({ length: n }, (_, k) => q[k * 3 + 1]).sort((a, b) => a - b);
    const ds = Array.from({ length: n }, (_, k) => Math.hypot(q[k * 3] - m[0], q[k * 3 + 2] - m[1])).sort((a, b) => a - b);
    const y0 = ys[Math.floor(n * 0.04)];
    const y1 = ys[Math.floor(n * 0.96)];
    const ex = Math.max(0.6, ds[Math.floor(n * 0.9)]);
    const ey = Math.max(0.6, (y1 - y0) / 2);
    const v = real ? Math.min(0.72, H!.v[ci]) : Math.min(0.75, Math.max(0.34, 0.6 * Math.sqrt((12.57 * ex * ey) / n)));
    const el = (h - base) / Math.max(1.6, 2 * r);
    const z = Math.floor(X / 45) * 7 + Math.floor(Z / 45) * 13;
    const ess = (t[6] ?? -1) >= 0 ? t[6] : el > 2.1 ? 3 : [1, 0, 2, 0][((((z % 4) + 4) % 4) + (i % 9 === 0 ? 1 : 0)) % 4];
    bright[i] = ess > 4 ? 1 : 0;
    tA.set([X, ground, Z, h, X + m[0], ground + (y0 + y1) / 2, Z + m[1], v, ex, ey, ess > 4 ? 3 : ess, random() * 0.98 + bright[i] * 2], i * 12); // beyond 4: young light foliage, which lets the sky and branches show through
    // draw order: edge twigs first, big branches first; the start of a list is enough far away
    const key = Array.from(
      { length: n },
      (_, k) => random() - 0.5 * Math.min(1.2, Math.hypot((q[k * 3] - m[0]) / ex, (q[k * 3 + 1] - (y0 + y1) / 2) / ey, (q[k * 3 + 2] - m[1]) / ex)),
    );
    const of = Array.from({ length: n }, (_, k) => k).sort((a, b) => key[a] - key[b]);
    const ob = of.slice().sort((a, b) => R[NT + b] - R[NT + a]);
    let thick = 0;
    for (const k of ob) if (R[NT + k] > 0.022) thick++;
    info.push({ f: nf, b: tally, thick });
    for (const k of of) leafage[nf++] = o + NT + k;
    for (const k of ob) branches[tally++] = o + NT + k;
    start.push(o);
    o += NT + n;
  });
  const texture = (d: Float32Array) => {
    const texture = new THREE.DataTexture(d, W, d.length / (W * 4), THREE.RGBAFormat, THREE.FloatType);
    texture.needsUpdate = true;
    return texture;
  };
  const uN = { value: texture(tN) };
  const uA = { value: texture(tA) };
  const eye = { value: new THREE.Vector3() };

  // --- Reading the nodes in the shaders
  const READ = `
    uniform highp sampler2D tN, tA;
    uniform vec3 eye;
    attribute float ix;
    vec4 nA, nB, aA, aB, aC;
    vec3 gP, gN, gC;
    vec4 gT;
    vec2 gU;
    float gF;
    ${WIND}
    float hs(int g) {
      uint h = uint(ix + .5) * 64u + uint(g);
      h ^= h >> 16;
      h *= 0x7feb352du;
      h ^= h >> 15;
      h *= 0x846ca68bu;
      h ^= h >> 16;
      return float(h >> 8) / 16777216.;
    }
    vec4 lis(highp sampler2D t, int k) { return texelFetch(t, ivec2(k & 1023, k >> 10), 0); }
    void lisN() {
      int k = int(ix + .5) * 2;
      nA = lis(tN, k);
      nB = lis(tN, k + 1);
      int a = int(nB.w) * 3;
      aA = lis(tA, a);
      aB = lis(tA, a + 1);
      aC = lis(tA, a + 2);
    }
  `;
  /** Share of the twigs drawn at a given distance; the remaining ones widen accordingly. The same rule serves the list and the shader. */
  const part = (d: number) => Math.min(1, Math.max(lite ? 0.2 : 0.26, (lite ? 1.02 : 1.3) - d / (lite ? 44 : 78)));
  const TWIG = (shadow: boolean) => `
    ${READ}
    attribute float kc;
    void twig() {
      lisN();
      float s = hs(0), s2 = hs(1), s3 = hs(2);
      vec3 ex = vec3(aC.x, aC.y, aC.x), c = (nA.xyz - aB.xyz) / ex, d = nA.xyz - nB.xyz;
      d = dot(d, d) > 4e-4 ? normalize(d) : vec3(0., 1., 0.);
      vec3 Y = normalize(d * .5 + normalize(c + vec3(0., .15, 0.)) * .75 + (vec3(s, s2, s3) - .5) * .9),
           X = normalize(cross(Y, vec3(s2 - .5, .45, s - .5))), Z = cross(X, Y);
      ${shadow ? "float f = .5;" : `float f = clamp(${lite ? "1.02" : "1.3"} - distance(aA.xz, eye.xz) / ${lite ? "44." : "78."}, ${lite ? ".2" : ".26"}, 1.);`} float cla = step(1.5, aC.w), t = aB.w * mix(2.12, 1.50, cla) * pow(f, -.42) * (.74 + .46 * s3);
      vec3 q = vec3(position.x, position.y - .34, position.z) * t;
      gP = nA.xyz + X * q.x + Y * q.y + Z * q.z;
      gN = X * normal.x + Y * normal.y + Z * normal.z;
      gC = c + (gP - nA.xyz) / ex * .5;
      gF = ${shadow ? "1." : "smoothstep(.10, .42, abs(dot(normalize(gN), normalize(cameraPosition - gP))))"};
      gP = wind(gP - aA.xyz, aA.xyz, nA.y - aA.y, 1.) + aA.xyz;
      float u = clamp(uv.x, .004, .996), li = step(.5, hs(3 + int(kc)));
      gT = vec4(X * normal.z - Z * normal.x, 1.);
      if (hs(10 + int(kc)) > .5) {
        u = 1. - u;
        gT.w = -1.;
      }
      gU = vec2((u + aC.z) * .25, (clamp(uv.y, .004, .996) + li) * .5);
    }
  `;
  const pose = (s: Shader, shadow: boolean, var_ = "") => {
    s.uniforms.tN = uN;
    s.uniforms.tA = uA;
    s.uniforms.eye = eye;
    s.uniforms.tWind = shared.time;
    s.vertexShader = s.vertexShader
      .replace("#include <common>", `#include <common>\n${TWIG(shadow)}\n${var_}`)
      .replace("#include <uv_vertex>", "#include <uv_vertex>\n twig(); vMapUv = gU;")
      .replace("#include <beginnormal_vertex>", "vec3 objectNormal = gN;")
      .replace(
        "#include <begin_vertex>",
        `
          vec3 transformed = gP;
          ${/vFa/.test(var_) ? " vFa = gF;" : var_ ? " vCr = gC; vGr = aC.w - step(1.5, aC.w) * 1.2; vRd = hs(20); vTa = gT;" : ""}
        `,
      );
  };
  const material = (front: boolean, shadow: boolean) => {
    const material = new THREE.MeshStandardMaterial({
      map: map,
      alphaTest: front ? 0 : 0.42,
      alphaToCoverage: !front,
      side: THREE.DoubleSide,
      roughness: 0.6,
      depthFunc: front ? THREE.EqualDepth : THREE.LessEqualDepth,
      depthWrite: !front,
    });
    material.onBeforeCompile = (s) => {
      s.uniforms.dirS = sunDir;
      if (relief) s.uniforms.relT = { value: relief };
      pose(s, shadow, "varying vec3 vCr; varying float vGr, vRd; varying vec4 vTa;");
      if (front) s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\ninvariant gl_Position;");
      s.fragmentShader = s.fragmentShader
        .replace(
          "#include <common>",
          "#include <common>\nvarying vec3 vCr; varying float vGr, vRd; varying vec4 vTa; uniform vec3 dirS; uniform sampler2D relT;",
        )
        .replace(
          "#include <map_fragment>",
          `
            diffuseColor *= texture2D(map, vMapUv, skew - .7);
            ${front ? "diffuseColor.a = 1.;" : "if (diffuseColor.a < .4) discard;"}
            float rC = clamp(length(vCr), 0., 1.3), prf = mix(.60, 1., smoothstep(.3, 1.02, rC)) * mix(.82, 1.08, smoothstep(-1., .8, vCr.y));
            diffuseColor.rgb *= (vGr > .99 ? vec3(1.62, 1.50, 1.02) : mix(vec3(.90, 1., .84), vec3(1.16, 1.06, .74), vGr)) *
                                mix(vec3(.86, .90, .88), vec3(1.16, 1.12, .96), vRd) * vec3(.93, 1., .74) * prf * .56;
          `,
        )
        .replace("#include <normal_fragment_maps>", NORMALEF(!!relief))
        .replace("#include <lights_physical_fragment>", MATF);
    };
    material.userData.key = `houppier${front}${shadow}${lite}`;
    return applyLighting(material, { height: 7, foliage: true });
  };
  const pre = (() => {
    const material = new THREE.MeshBasicMaterial({ map: map, side: THREE.DoubleSide, colorWrite: false });
    material.onBeforeCompile = (s) => {
      pose(s, false, "varying float vFa;");
      s.uniforms.noiseT = shared.noiseT;
      s.uniforms.skew = shared.skew;
      s.vertexShader = s.vertexShader
        .replace("#include <common>", "#include <common>\ninvariant gl_Position; varying vec3 vViewPosition;")
        .replace("#include <project_vertex>", "#include <project_vertex>\n vViewPosition = -mvPosition.xyz;");
      s.fragmentShader = s.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vViewPosition; varying float vFa; uniform float noiseT, skew;")
        .replace("#include <map_fragment>", `diffuseColor *= texture2D(map, vMapUv, skew - .7);\n ${CUTOUT(3072, 1536, "vFa")}`);
    };
    material.customProgramCacheKey = () => `prehouppier${lite}`;
    return material;
  })();
  const depth = (() => {
    const material = new THREE.MeshDepthMaterial({ map: map, alphaTest: 0.4, side: THREE.DoubleSide });
    material.onBeforeCompile = (s) => pose(s, true);
    material.customProgramCacheKey = () => "ombrehouppier";
    return material;
  })();
  /** Trunk and branches: prisms stretched between a node and its parent. The rings of the trunk stay horizontal, for joints without gaps. */
  const WOOD = (t: boolean) =>
    `
      ${READ}
      void wood() {
        lisN();
        float r0 = fract(nB.w), r1 = nA.w, t = position.y, r = mix(r0, r1, t);
        vec3 a = nB.xyz, d = nA.xyz - a;
        float L = max(length(d), 1e-3);
        ${
          t
            ? "vec3 X = vec3(1., 0., 0.), Z = vec3(0., 0., 1.); float foot = step(a.y, aA.y + .01);"
            : `
          d /= L;
          vec3 X = normalize(cross(d, abs(d.y) > .9 ? vec3(1., 0., 0.) : vec3(0., 1., 0.))), Z = cross(X, d);
          a -= d * min(r0, .12) * .6;
          d = (nA.xyz + d * r1 * .4) - a;
        `
        } gP = a + d * t;
        ${t ? "" : "gP += (X * (hs(30) - .5) + Z * (hs(31) - .62)) * L * .30 * t * (1. - t) * 4. * .5;"} ${t ? "gP.y -= .34 * foot * (1. - t); float y = max(gP.y - aA.y, 0.); r *= 1. + .75 * exp(-y * 7.) + .12 * exp(-y * 1.6);" : ""} gN = X * position.x + Z * position.z;
        gP += gN * r;
        gU = vec2(uv.x * ${t ? "2." : "1."}, gP.y * 1.05 + ${t ? "0." : "L * t"});
        gC = (gP - aB.xyz) / vec3(aC.x, aC.y, aC.x);
        gP = wind(gP - aA.xyz, aA.xyz, gP.y - aA.y, 0.) + aA.xyz;
      }
    `;
  const poseB = (s: Shader, t: boolean, solid: boolean) => {
    s.uniforms.tN = uN;
    s.uniforms.tA = uA;
    s.uniforms.eye = eye;
    s.uniforms.tWind = shared.time;
    s.vertexShader = s.vertexShader
      .replace("#include <common>", `#include <common>\n${WOOD(t)}\n${solid ? "varying vec2 vU; varying vec3 vNo, vCr; varying float vEc;" : ""}`)
      .replace("#include <uv_vertex>", "#include <uv_vertex>\n wood();")
      .replace("#include <beginnormal_vertex>", "vec3 objectNormal = gN;")
      .replace(
        "#include <begin_vertex>",
        `
          vec3 transformed = gP;
          ${solid ? " vU = gU; vNo = gN; vCr = gC; vEc = aC.z < .5 ? 0. : aC.z < 1.5 ? 2. : aC.z < 2.5 ? 1. : 0.;" : ""}
        `,
      );
  };
  const mB = [true, false].map((t) => {
    const material = new THREE.MeshStandardMaterial({ roughness: 0.95 });
    material.onBeforeCompile = (s) => {
      s.uniforms.ecC = materialMaps.barksC;
      s.uniforms.ecR = materialMaps.barksR;
      poseB(s, t, true);
      s.fragmentShader = s.fragmentShader
        .replace(
          "#include <common>",
          "#include <common>\nprecision highp sampler2DArray; uniform sampler2DArray ecC, ecR; varying vec2 vU; varying vec3 vNo, vCr; varying float vEc;",
        )
        .replace(
          "#include <map_fragment>",
          `
            vec3 uE = vec3(vU, floor(vEc + .5)), eR = texture(ecR, uE).rgb;
            diffuseColor.rgb = texture(ecC, uE).rgb *
                               (vEc < .5    ? vec3(.60, .575, .54)
                                : vEc < 1.5 ? vec3(.72, .70, .66)
                                            : vec3(.90, .89, .84)) *
                               mix(1., .55, smoothstep(-.7, .3, vCr.y));
          `,
        )
        .replace("#include <roughnessmap_fragment>", "float roughnessFactor = clamp(eR.z + .1, .5, 1.);")
        .replace(
          "#include <normal_fragment_maps>",
          `
            vec3 nBo = normalize(vNo), tB = normalize(vec3(nBo.z, 1e-3, -nBo.x));
            normal = normalize((viewMatrix * vec4(nBo + tB * (eR.x * 2. - 1.) + cross(nBo, tB) * (eR.y * 2. - 1.), 0.)).xyz);
          `,
        );
    };
    material.userData.key = `ramure${t}`;
    return applyLighting(material, { height: 5 });
  });
  const oB = [true, false].map((t) => {
    const material = new THREE.MeshDepthMaterial();
    material.onBeforeCompile = (s) => poseB(s, t, false);
    material.customProgramCacheKey = () => `ombreramure${t}`;
    return material;
  });

  // --- Repeated shapes
  /** `n` crossed cards around the shoot, each slightly curved; `e`: card size, `d`: spread around the point. */
  const sheaf = (n: number, m: number, e = 1, d = 0) => {
    const geometry = new THREE.BufferGeometry();
    const p: number[] = [];
    const u: number[] = [];
    const no: number[] = [];
    const kc: number[] = [];
    const ix: number[] = [];
    for (let c = 0; c < n; c++) {
      const a = (c * Math.PI) / n + 0.3;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const pe = n > 1 ? (c % 2 ? 0.34 : -0.3) : 0;
      const b = p.length / 3;
      const w = c * 2.39996 + 0.7;
      const dx = Math.cos(w) * d * (0.55 + 0.45 * (c % 2));
      const dz = Math.sin(w) * d * (0.55 + 0.45 * (c % 2));
      const dy = 0.34 + (n > 1 ? ((c * 0.618) % 1) - 0.5 : 0) * d * 1.3;
      for (let j = 0; j <= m; j++)
        for (const x of [-0.5, 0.5]) {
          const y = j / m;
          const z = pe * (y - 0.34) - 0.22 * (y - 0.3) * (y - 0.3) * (m > 1 ? 1 : 0);
          p.push((x * ca - z * sa) * e + dx, (y - 0.34) * e + dy, (x * sa + z * ca) * e + dz);
          no.push(-sa, 0.15, ca);
          u.push(x + 0.5, y);
          kc.push(c);
        }
      for (let j = 0; j < m; j++) {
        const q = b + j * 2;
        ix.push(q, q + 1, q + 3, q, q + 3, q + 2);
      }
    }
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
    geometry.setAttribute("normal", new THREE.Float32BufferAttribute(no, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(u, 2));
    geometry.setAttribute("kc", new THREE.Float32BufferAttribute(kc, 1));
    geometry.setIndex(ix);
    return geometry;
  };
  const prism = (c: number, m: number) => {
    const geometry = new THREE.BufferGeometry();
    const p: number[] = [];
    const u: number[] = [];
    const ix: number[] = [];
    for (let j = 0; j <= m; j++)
      for (let k = 0; k <= c; k++) {
        const a = (k / c) * Math.PI * 2;
        p.push(Math.cos(a), j / m, Math.sin(a));
        u.push(k / c, j / m);
      }
    for (let j = 0; j < m; j++)
      for (let k = 0; k < c; k++) {
        const q = j * (c + 1) + k;
        ix.push(q, q + c + 1, q + 1, q + 1, q + c + 1, q + c + 2);
      }
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
    geometry.setAttribute("normal", new THREE.Float32BufferAttribute(p, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(u, 2));
    geometry.setIndex(ix);
    return geometry;
  };
  type List = { g: THREE.InstancedBufferGeometry; a: THREE.InstancedBufferAttribute; n: number };
  const list = (geometry: THREE.BufferGeometry, heading: number): List => {
    const geometry2 = new THREE.InstancedBufferGeometry();
    for (const k of Object.keys(geometry.attributes)) geometry2.setAttribute(k, geometry.attributes[k]);
    geometry2.setIndex(geometry.index);
    const attr = new THREE.InstancedBufferAttribute(new Float32Array(heading), 1);
    attr.setUsage(THREE.DynamicDrawUsage);
    geometry2.setAttribute("ix", attr);
    geometry2.instanceCount = 0;
    return { g: geometry2, a: attr, n: 0 };
  };
  const meshData = (l: List, material: THREE.Material, order = 0) => {
    const mesh = new THREE.Mesh(l.g, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    mesh.name = "trees";
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };
  const material2 = material(true, false);
  const material3 = material(false, true);
  const F = (lite ? [sheaf(3, 1), sheaf(2, 1), sheaf(1, 1)] : [sheaf(6, 2, 0.7, 0.3), sheaf(4, 1, 0.74, 0.26), sheaf(2, 1, 0.9, 0.14)]).map(
    (geometry) => {
      const l = list(geometry, total);
      fineness.push(meshData(l, pre, -3), meshData(l, material2, -2));
      return l;
    },
  );
  const Fo = list(sheaf(2, 1), total);
  const mesh2 = meshData(Fo, material3);
  mesh2.layers.set(1);
  mesh2.castShadow = true;
  mesh2.customDepthMaterial = depth;
  const B = [prism(lite ? 4 : 5, lite ? 1 : 3), prism(3, 1)].map((geometry) => {
    const l = list(geometry, total);
    fineness.push(meshData(l, mB[1]));
    return l;
  });
  const Bo = list(prism(3, 1), total);
  const oBo = meshData(Bo, mB[1]);
  oBo.layers.set(1);
  oBo.castShadow = true;
  oBo.customDepthMaterial = oB[1];
  const T = [prism(lite ? 8 : 12, 3), prism(6, 1)].map((geometry) => {
    const l = list(geometry, trees.length * NT);
    fineness.push(meshData(l, mB[0]));
    return l;
  });
  const To = list(prism(6, 1), trees.length * NT);
  const oTo = meshData(To, mB[0]);
  oTo.layers.set(1);
  oTo.castShadow = true;
  oTo.customDepthMaterial = oB[0];
  const all = [...F, Fo, ...B, Bo, ...T, To];
  const Fr = new THREE.Frustum();
  const matrix = new THREE.Matrix4();
  const S = new THREE.Sphere();
  const met = (l: List, src: Float32Array, a: number, n: number) => {
    (l.a.array as Float32Array).set(src.subarray(a, a + n), l.n);
    l.n += n;
  };
  const metT = (l: List, i: number) => {
    const a = l.a.array as Float32Array;
    for (let k = 1; k < NT; k++) a[l.n++] = start[i] + k;
  };
  const near = lite ? 14 : 30;
  const mi = lite ? 34 : 74;
  /** Rebuilds the lists for this frame. `range`: distance of the sharp shadows. */
  const watch = (cam: THREE.PerspectiveCamera, here: THREE.Vector3, range: number) => {
    cam.updateMatrixWorld();
    Fr.setFromProjectionMatrix(matrix.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    eye.value.copy(here);
    for (const l of all) l.n = 0;
    for (let i = 0; i < trees.length; i++) {
      const [x, ground, z, h, r] = trees[i];
      const d = Math.hypot(x - here.x, z - here.z);
      const q = info[i];
      S.center.set(x, ground + h / 2, z);
      S.radius = h * 0.6 + r * 1.3;
      if (Fr.intersectsSphere(S)) {
        met(F[d < near ? 0 : d < mi ? 1 : 2], leafage, q.f, Math.ceil(nb[i] * part(d) * (bright[i] ? 0.72 : 1)));
        if (d < mi) met(B[d < near ? 0 : 1], branches, q.b, d < near ? nb[i] : q.thick);
        if (d < 190) metT(T[d < near ? 0 : 1], i);
      }
      if (d < range + 14) {
        met(Fo, leafage, q.f, Math.ceil(nb[i] * (bright[i] ? 0.34 : 0.5)));
        met(Bo, branches, q.b, Math.min(q.thick, 60));
        metT(To, i);
      }
    }
    for (const l of all) {
      l.g.instanceCount = l.n;
      if (l.n) {
        l.a.clearUpdateRanges();
        l.a.addUpdateRange(0, l.n);
        l.a.needsUpdate = true;
      }
    }
  };
  return { group, fineness, watch };
}
