import * as THREE from "three";
import { applyLighting } from "../../rendering/lighting.ts";
import type { V2 } from "../../shared/coordinates.ts";
import { GLSL_MATERIAL, materialMaps, WALL } from "../material-maps.ts";

/**
 * Facade straightened from a street photo: from `a` to `b`, left to right seen from the street, foot at altitude `y`.
 * recesses: [u0, v0, u1, v1, depth, pane] in meters from the left foot; negative depth for a projection.
 */
export interface PhotoFacade {
  a: V2;
  b: V2;
  y: number;
  h: number;
  f: string;
  hollow?: number[][];
}

/** Relief laid on a grid: each cell takes the depth of the last rectangle covering it, with the photo projected on top. */
function relief(F: PhotoFacade) {
  const L = Math.hypot(F.b[0] - F.a[0], F.b[1] - F.a[1]);
  const d = [(F.b[0] - F.a[0]) / L, (F.b[1] - F.a[1]) / L];
  const n = [-d[1], d[0]];
  const C = F.hollow ?? [];
  const tight = (l: number[], max: number) => [...new Set(l.map((x) => +Math.max(0, Math.min(max, x)).toFixed(3)))].sort((a, b) => a - b);
  const U = tight([0, L, ...C.flatMap((c) => [c[0], c[2]])], L);
  const V = tight([0, F.h, ...C.flatMap((c) => [c[1], c[3]])], F.h);
  const cas = (i: number, j: number) => {
    if (i < 0 || j < 0 || i >= U.length - 1 || j >= V.length - 1) return null;
    const u = (U[i] + U[i + 1]) / 2;
    const v = (V[j] + V[j + 1]) / 2;
    let r = [0, 0];
    for (const c of C) if (u > c[0] && u < c[2] && v > c[1] && v < c[3]) r = [c[4], c[5] ?? 0];
    return r;
  };
  const batches = [0, 1].map(() => ({ p: [] as number[], n: [] as number[], uv: [] as number[], i: [] as number[] }));
  const face = (k: number, P: [number, number, number][], N: number[], T: [number, number][]) => {
    const o = batches[k];
    const b = o.p.length / 3;
    for (let q = 0; q < 4; q++) {
      const [u, v, e] = P[q];
      o.p.push(F.a[0] + d[0] * u - n[0] * e, F.y + v, F.a[1] + d[1] * u - n[1] * e);
      o.n.push(...N);
      o.uv.push(T[q][0] / L, T[q][1] / F.h);
    }
    o.i.push(b, b + 1, b + 2, b, b + 2, b + 3);
  };
  const front = [n[0], 0, n[1]];
  const e = 0.001;
  for (let j = 0; j < V.length - 1; j++)
    for (let i = 0; i < U.length - 1; i++) {
      const c = cas(i, j)!;
      const [u0, u1, v0, v1] = [U[i] - e, U[i + 1] + e, V[j] - (j ? e : 0.6), V[j + 1] + e];
      face(
        c[1] ? 1 : 0,
        [
          [u0, v0, c[0]],
          [u1, v0, c[0]],
          [u1, v1, c[0]],
          [u0, v1, c[0]],
        ],
        front,
        [
          [u0, Math.max(0, v0)],
          [u1, Math.max(0, v0)],
          [u1, v1],
          [u0, v1],
        ],
      );
    }
  // Reveals and soffits: the tint comes from the edge of the most projecting part.
  for (let j = 0; j < V.length - 1; j++)
    for (let i = 0; i <= U.length - 1; i++) {
      const A = cas(i - 1, j)?.[0] ?? 0.32;
      const B = cas(i, j)?.[0] ?? 0.32;
      if (Math.abs(A - B) < 0.004) continue;
      const u = U[i];
      const g = A < B;
      const t = u + (g ? -0.1 : 0.1);
      const v0 = V[j] - e;
      const v1 = V[j + 1] + e;
      const [p, q] = g ? [A, B] : [B, A];
      const [x0, x1] = g ? [p, q] : [q, p];
      const T: [number, number][] = [
        [t, v0],
        [t, v0],
        [t, v1],
        [t, v1],
      ];
      face(
        0,
        [
          [u, v0, x0],
          [u, v0, x1],
          [u, v1, x1],
          [u, v1, x0],
        ],
        g ? [d[0], 0, d[1]] : [-d[0], 0, -d[1]],
        T,
      );
    }
  for (let i = 0; i < U.length - 1; i++)
    for (let j = 0; j <= V.length - 1; j++) {
      const A = cas(i, j - 1)?.[0] ?? (j ? 0 : 9);
      const B = cas(i, j)?.[0] ?? 0.32;
      if (A > 8 || Math.abs(A - B) < 0.004) continue;
      const v = V[j];
      const top = A < B;
      const t = v + (top ? -0.03 : 0.03);
      const u0 = U[i] - e;
      const u1 = U[i + 1] + e;
      const [p, q] = top ? [A, B] : [B, A];
      face(
        0,
        top
          ? [
              [u0, v, p],
              [u1, v, p],
              [u1, v, q],
              [u0, v, q],
            ]
          : [
              [u0, v, q],
              [u1, v, q],
              [u1, v, p],
              [u0, v, p],
            ],
        [0, top ? 1 : -1, 0],
        [
          [u0, t],
          [u1, t],
          [u1, t],
          [u0, t],
        ],
      );
    }
  return batches.map((o) => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(o.p, 3));
    geometry.setAttribute("normal", new THREE.Float32BufferAttribute(o.n, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(o.uv, 2));
    geometry.setIndex(o.i);
    return geometry;
  });
}

/** Up close, the photo lacks detail: the grain and relief of painted brick take over, without changing its overall tints. */
function refine(material: THREE.MeshStandardMaterial, L: number, H: number, k: number) {
  material.onBeforeCompile = (s) => {
    s.uniforms.planC = materialMaps.wallsC;
    s.uniforms.planR = materialMaps.wallsR;
    s.uniforms.wear = materialMaps.wear;
    s.uniforms.scl = materialMaps.wallScale;
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>\n${GLSL_MATERIAL}`)
      .replace(
        "#include <map_fragment>",
        `
          #include <map_fragment>
          vec2 uF = vMapUv * vec2(${L.toFixed(2)}, ${H.toFixed(2)});
          vec3 cF, rF, cE, rE;
          materialMap(uF, ${WALL.brick}., 0., 0., cF, rF);
          materialMap(uF * 1.3 + 3., ${WALL.roughcast}., 0., 0., cE, rE);
          float dF = length(vViewPosition), prF = ${k.toFixed(2)} * (1. - smoothstep(5., 22., dF)),
                etF = smoothstep(3.72, 3.98, uF.y) + .35 * (1. - smoothstep(.55, 1.05, uF.y)),
                /* exposed brick upstairs and at the base; smooth panels in between */ lF = dot(cF, vec3(.3, .6, .1)),
                g1F = texture2D(wear, uF / 2.7).g;
          diffuseColor.rgb *= mix(1., clamp(.62 + 1.55 * lF, .6, 1.25), prF * .55 * etF) *
                              mix(1., .80 + .8 * dot(cE, vec3(.3, .6, .1)), prF * .8) * mix(1., .90 + .2 * g1F, prF);
        `,
      )
      .replace(
        "#include <normal_fragment_maps>",
        `
          #include <normal_fragment_maps>
          vec2 nF2 = ((rF.xy * 2. - 1.) * .55 * etF + (rE.xy * 2. - 1.) * .5) * prF;
          normal = normalize(normal + tbn[0] * nF2.x + tbn[1] * nF2.y);
        `,
      );
  };
  material.userData.key = `facadephoto${L.toFixed(1)}${k}`;
  material.userData.grain = 0;
  return material;
}

export function buildPhotoFacades(list: PhotoFacade[], base: string) {
  const group = new THREE.Group();
  group.name = "facades-photo";
  const read = new THREE.TextureLoader();
  for (const F of list) {
    const texture = read.load(`${base}${F.f}.webp`);
    const texture2 = read.load(`${base}${F.f}-relief.webp`);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = texture2.anisotropy = 8;
    const [wall, pane] = relief(F);
    [wall, pane].forEach((geometry, k) => {
      if (!geometry.index!.count) return;
      const mesh = new THREE.Mesh(
        geometry,
        applyLighting(
          ((material: THREE.MeshStandardMaterial) => (k ? material : refine(material, Math.hypot(F.b[0] - F.a[0], F.b[1] - F.a[1]), F.h, 1)))(
            new THREE.MeshStandardMaterial({
              map: texture,
              normalMap: texture2,
              normalScale: new THREE.Vector2(k ? 0.2 : 0.5, k ? 0.2 : 0.5),
              roughness: k ? 0.12 : 0.9,
              metalness: 0,
              shadowSide: THREE.DoubleSide,
            }),
          ),
        ),
      );
      mesh.castShadow = mesh.receiveShadow = true;
      group.add(mesh);
    });
  }
  return group;
}
