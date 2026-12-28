import * as THREE from "three";
import { readOptionalJSON } from "../data/reading.ts";
import { shared } from "../rendering/lighting.ts";
import type { TimeOfDay } from "../rendering/times-of-day.ts";
import { type Frame, inFrame, type V2 } from "../shared/coordinates.ts";
import { rand } from "../shared/random.ts";
import { GROUND, materialMaps, WALL } from "./material-maps.ts";
import { waterMaterial } from "./nature/water.ts";

/** Written by tools/surroundings/build.py. Volumes: [group, bottom, slope x, slope z, top, x0, z0, min, max, color, ...outlines], decimeters and deltas. */
interface SurroundingsFile {
  /** The player may drive there: decided in zones/<id>/surroundings.json once it is beautiful enough from the street. */
  open?: boolean;
  x0: number;
  z0: number;
  side: number;
  stride: number;
  terrain: number[];
  volumes: (number | number[])[][];
  bridges: [number[], number[][]][];
  water: [number, number[][]][];
  trees: number[][] /** Parked cars seen by the laser: x, ground, z, heading, length, height. */;
  cars?: number[][] /** Walls read from photos: point inside the building, color, 1 if the facade is blind. */;
  facades?: number[][];
}
type Rect = [number, number, number, number];
/** Seen from the district, a street that leaves it: sidewalks, then the carriageway, each with its width beyond that of the map, in meters. */
const STREET = [
  [8, "#8d8a86"],
  [3, "#6f6f73"],
] as const;

export interface Surroundings {
  /** Draws streets on the ground. */
  pave: (streets: { pts: V2[]; width: number }[]) => void;
  group: THREE.Group;
  open: boolean;
  /** Everything the player bumps into: facades and banks, then trunks and parked cars. */
  walls: [V2, V2][];
  discs: [number, number, number][];
  /** Seen from above, for the maps. */
  footprints: V2[][];
  water: V2[][];
  /** Bridges: outline and altitude of the deck. */
  decks: { outline: V2[]; height: (x: number, z: number) => number }[];
  bounds: Rect /** Trees next to the zone, planted with the others: x, ground, z, height, radius, base. */;
  trees: number[][];
  ground: (x: number, z: number) => number;
  sky: (m: TimeOfDay) => void;
  /** Only one kilometer is lit at a time: this one. */
  show: () => void;
}
/** At most this many districts are cut out of the surroundings. */
const HOLES = 6;
/** The simple ground slides this far under a detailed one, in meters. */
const UNDER = 0.5;
/** Cuts open districts out of the surroundings: they bring their own ground and their own buildings. */
export function cutOut(districts: Frame[]) {
  far.holes.value.forEach((hole, i) => {
    const c = districts[i];
    if (c) hole.set(c.x0 + UNDER, c.z0 + UNDER, c.x1 - UNDER, c.z1 - UNDER);
    else hole.set(0, 0, 0, 0);
  });
}

/** Up close, the materials of the detailed district show their grain; from afar, the survey alone is enough. */
const CLOSE = { from: 70, to: 22 };
const far = {
  farT: { value: null as THREE.Texture | null },
  farC: { value: new THREE.Vector4(0, 0, 1, 1) },
  farM: { value: new THREE.Vector3(1, 0, 0) },
  holes: { value: Array.from({ length: HOLES }, () => new THREE.Vector4()) },
};
/** `at`: position in the scene. */
const holesAt = (at: string) => `
  for (int i = 0; i < ${HOLES}; i++) {
    vec4 hole = holes[i];
    if (${at}.x > hole.x && ${at}.x < hole.z && ${at}.z > hole.y && ${at}.z < hole.w) discard;
  }
`;
/** Light of the surroundings: a single map (left: afternoon, golden hour and sky; right: morning) gives, for each time of day, the altitude below which a point is in the shade, and the share of sky seen from the ground. */
function lightDistant<T extends THREE.MeshStandardMaterial>(
  m: T,
  key: string,
  sky: string,
  before: (s: THREE.WebGLProgramParametersWithUniforms) => void,
): T {
  m.onBeforeCompile = (s) => {
    before(s);
    Object.assign(s.uniforms, far);
    for (const k of ["night", "volP", "skyE", "sunE", "beamP", "beamD", "beamF"] as const) s.uniforms[k] = shared[k];
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vML;")
      .replace(
        "#include <project_vertex>",
        "#include <project_vertex>\n vec4 pML = vec4(transformed, 1.);\n#ifdef USE_INSTANCING\n pML = instanceMatrix * pML;\n#endif\n vML = (modelMatrix * pML).xyz;",
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        "#include <common>",
        `
          #include <common>
          varying vec3 vML;
          uniform sampler2D farT;
          uniform vec4 farC, volP;
          uniform vec3 farM;
          uniform vec4 holes[${HOLES}];
          uniform vec3 skyE, sunE, beamP, beamD;
          uniform float beamF;
          uniform float night;
          float h1(vec2 p) {
            vec3 q = fract(vec3(p.xyx) * .1031);
            q += dot(q, q.yzx + 33.33);
            return fract((q.x + q.y) * q.z);
          }
        `,
      )
      .replace("#include <clipping_planes_fragment>", `#include <clipping_planes_fragment>\n${holesAt("vML")}`)
      .replace(
        "#include <lights_fragment_maps>",
        `
          vec3 nM = transformNormalByInverseViewMatrix(geometryNormal, viewMatrix);
          vec2 uL = clamp((vML.xz + nM.xz * 1.6 - farC.xy) / farC.zw, .001, .999) * vec2(.5, 1.);
          vec3 lo = texture2D(farT, uL).rgb;
          if (farM.z > .5) lo.r = texture2D(farT, uL + vec2(.5, 0.)).r;
          float caL = ${sky}, bright = farM.x + farM.y + farM.z, liL = bright * smoothstep(-.9, .5, vML.y - 23. - 54. * dot(lo.rgr, farM));
          vec3 cO = mix(skyE / max(dot(skyE, vec3(.3, .6, .1)), .001), vec3(1.), .78) * (volP.w > 0. ? volP.w : .3),
               eI = PI * caL * (cO * (1. + night) * (1. + .68 * nM.y) + sunE * dot(farM, vec3(.020, .010, .012)) * (1. - .24 * nM.y));
          eI *= 1. - .35 * night;
          if (beamF > 0.) {
            // Headlights of the player.
            vec3 dP = beamP - vML;
            float d2 = dot(dP, dP), dN = sqrt(d2), co = smoothstep(.86, .985, -dot(dP, beamD) / dN);
            eI += vec3(1., .93, .80) * beamF * co * co * (1. - smoothstep(20., 42., dN)) / (d2 + 1.) * max(dot(nM, dP / dN), .06) * .9;
          }
          gS = caL;
          gHor = clamp((1. - caL) * .62 - .04, -.05, .6);
          gB0 = eI * .14;
          gB1 = vec3(0.);
          #include <lights_fragment_maps>
          irradiance = eI;
        `,
      )
      .replace(
        "#include <lights_fragment_end>",
        "#include <lights_fragment_end>\n reflectedLight.directDiffuse *= liL; reflectedLight.directSpecular *= liL;",
      );
  };
  m.customProgramCacheKey = () => `far-${key}`;
  return m;
}

/** Distant facades and roofs: surveyed volumes and roof colors, assumed windows and wall tints. */
const volumeMaterial = () =>
  lightDistant(
    new THREE.MeshStandardMaterial({ roughness: 0.9, vertexColors: true }),
    "volumes",
    "vQ.y < .5 ? .94 : mix(lo.b, 1., clamp(vUvL.y / 15., 0., 1.))",
    (s) => {
      s.uniforms.planC = materialMaps.wallsC;
      s.vertexShader = s.vertexShader
        .replace("#include <common>", "#include <common>\nattribute vec2 uvL; attribute vec4 q4; varying vec2 vUvL; varying vec4 vQ;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\n vUvL = uvL; vQ = q4;");
      s.fragmentShader = s.fragmentShader
        .replace(
          "#include <common>",
          "#include <common>\nprecision highp sampler2DArray;\nuniform sampler2DArray planC;\nvarying vec2 vUvL; varying vec4 vQ; float ruL = .9; vec3 emL = vec3(0.);\nfloat fb(float d, float l, float w){ return clamp((l - abs(d)) / w + .5, 0., 1.); }",
        )
        .replace(
          "#include <color_fragment>",
          `
            #include <color_fragment>
            {
              vec2 u = vUvL, w = max(fwidth(u), vec2(.004));
              float g = vQ.z, noise = h1(floor(u * vec2(1.7, 2.3)) + g * 91.);
              if (vQ.y < .5) {
                diffuseColor.rgb = max(mix(vec3(dot(diffuseColor.rgb, vec3(.3, .6, .1))), diffuseColor.rgb, 1.5), vec3(.01)) * .56;
                diffuseColor.rgb *=
                    .90 + .16 * h1(floor(u * 1.4)) * (1. - smoothstep(.2, .9, w.x)) + .06 * sin(u.x * 1.7 + 3. * sin(u.y * .31));
              } else {
                float t = vQ.x, et = 2.75 + .35 * fract(g * 7.3), tr = 2.35 + 1.5 * fract(g * 13.7), re = 3.1 + .7 * fract(g * 5.1);
                vec3 wall = g < .30   ? vec3(.60, .55, .47)
                           : g < .52 ? vec3(.70, .67, .61)
                           : g < .68 ? vec3(.50, .46, .41)
                           : g < .80 ? vec3(.44, .24, .17)
                           : g < .92 ? vec3(.56, .55, .53)
                                     : vec3(.62, .50, .36);
                if (vQ.w > .5) {
                  wall = diffuseColor.rgb * 1.3;
                  if (vQ.y > 1.5) wall *= .90 + .10 * step(.5, fract(u.x / .33));
                }
                wall *= .92 + .10 * noise * (1. - smoothstep(.3, 1.2, w.x));
                wall *= mix(.72, 1., smoothstep(0., 1.1, u.y)) * mix(.80, 1., smoothstep(.0, .5, t - u.y));
                wall *= .80;
                float near = smoothstep(${CLOSE.from.toFixed(1)}, ${CLOSE.to.toFixed(1)}, length(vViewPosition));
                if (near > 0.) {
                  // Brick walls get their courses, the others a plaster or a stone.
                  float layer = g > .68 && g < .80 ? ${WALL.brick}. : g < .30 ? ${WALL.stone}. : ${WALL.roughcast}.;
                  float grain = dot(texture(planC, vec3(u / 1.6, layer)).rgb, vec3(.3, .6, .1));
                  wall *= mix(1., .55 + grain * 1.15, near * .8);
                }
                wall *= 1. - .12 * fb(mod(u.y - re + .12, et) - .12, .09, w.y) * step(re - .3, u.y);
                diffuseColor.rgb = wall;
                if (vQ.y < 1.5) {
                  float y = u.y - re, n = floor(y / et), c = floor(u.x / tr), fx = (fract(u.x / tr) - .5) * tr, fy = y - n * et - 1.55,
                        ok = step(0., y) * step((n + 1.) * et + re, t + .35), l = .46 + .30 * fract(g * 3.7),
                        hv = .74 + .24 * step(.45, fract(g * 17.3));
                  float s1 = h1(vec2(c, n) + g * 57.), v = fb(fx, l, w.x) * fb(fy, hv, w.y) * ok,
                        ca = fb(fx, l + .10, w.x) * fb(fy, hv + .12, w.y) * ok,
                        pe = fb(abs(fx) - l - .25, .21, w.x) * fb(fy, hv, w.y) * ok * step(.60, fract(g * 19.1)), vo = step(.72, s1),
                        bq = step(.30, fract(g * 9.1)) * step(u.y, re - .55) * step(.3, u.y);
                  diffuseColor.rgb = mix(diffuseColor.rgb, wall * 1.16, ca * .8);
                  diffuseColor.rgb = mix(diffuseColor.rgb,
                                         fract(g * 23.7) < .4   ? vec3(.36, .36, .34)
                                         : fract(g * 23.7) < .7 ? vec3(.10, .15, .11)
                                                                : vec3(.20, .12, .08),
                                         pe * .9);
                  vec3 vi = mix(vec3(.035, .042, .048), vec3(.42, .40, .36), vo * .8 * step(fract(s1 * 7.) * 1.5 - .75, fy));
                  diffuseColor.rgb = mix(diffuseColor.rgb, vi, v);
                  ruL = mix(.9, .16, v * (1. - vo * .8));
                  float al = step(.60, h1(vec2(c, n) * 1.7 + g * 23.));
                  emL = v * al * (vo > .5 ? .25 : 1.) * mix(vec3(1., .62, .30), vec3(.75, .85, 1.), step(.9, fract(s1 * 13.))) *
                        (.5 + .9 * fract(s1 * 5.)) * night * .34;
                  float cb = floor(u.x / (tr * 1.6)), fb2 = abs(fract(u.x / (tr * 1.6)) - .5) * tr * 1.6,
                        b2 = clamp((tr * .66 - fb2) / w.x + .5, 0., 1.) * bq * step(re, t);
                  diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(.05), vec3(.30, .28, .26), h1(vec2(cb, 5.) + g * 31.)), b2 * .85);
                  emL += b2 * step(.8, h1(vec2(cb, 9.) + g * 11.)) * vec3(1., .7, .4) * night * .25;
                }
              }
            }
          `,
        )
        .replace("#include <roughnessmap_fragment>", "float roughnessFactor = ruL;")
        .replace("#include <emissivemap_fragment>", "totalEmissiveRadiance += emL;");
    },
  );

/** Surroundings of the zone, up to the edge of the LiDAR HD tile: relief, canal, bridges, simplified buildings and trees. `alt`: altitude of the sidewalk inside the zone. */
export async function loadSurroundings(
  base: string,
  z: Rect,
  alt: (x: number, z: number) => number,
  leaves: Promise<THREE.Texture>,
  lite: boolean,
  neighbors: Frame[] = [],
): Promise<Surroundings | null> {
  const f = await readOptionalJSON<SurroundingsFile>(`${base}surroundings.json`);
  if (!f) return null;
  const image = async (n: string, hue: boolean) => {
    const texture = await new THREE.TextureLoader().loadAsync(`${base}${n}.webp`);
    texture.flipY = false;
    texture.colorSpace = hue ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    texture.anisotropy = lite ? 2 : 8;
    return texture;
  };
  const [map, lightmap, blade] = await Promise.all([image("surroundings-ground", true), image("surroundings-lighting", false), leaves]);
  const { x0: X0, z0: Z0, side: L, stride } = f;
  const n = L / stride + 1;
  const H = new Float32Array(n * n);
  {
    let v = 0;
    for (let k = 0; k < H.length; k++) {
      v += f.terrain[k];
      H[k] = v / 20;
    }
  }
  const show = () => {
    far.farT.value = lightmap;
    far.farC.value.set(X0, Z0, L, L);
  };
  show();
  lightmap.generateMipmaps = false;
  lightmap.minFilter = THREE.LinearFilter;
  const ground = (x: number, zz: number) => {
    const a = Math.max(0, Math.min(n - 1.001, (x - X0) / stride));
    const b = Math.max(0, Math.min(n - 1.001, (zz - Z0) / stride));
    const i = Math.floor(a);
    const j = Math.floor(b);
    const u = a - i;
    const v = b - j;
    const k = j * n + i;
    return (H[k] * (1 - u) + H[k + 1] * u) * (1 - v) + (H[k + n] * (1 - u) + H[k + n + 1] * u) * v;
  };
  const walls: [V2, V2][] = [];
  const footprints: V2[][] = [];
  const decks: Surroundings["decks"] = [];
  const group = new THREE.Group();
  const pose = (geometry: THREE.BufferGeometry, material: THREE.Material, name: string) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
    return mesh;
  };

  // Ground: the grid runs exactly along the edges of the zone, and slides slightly under it
  {
    const axis = (o: number, a: number, b: number) =>
      [...new Set([...Array.from({ length: n }, (_, i) => o + i * stride), a, b])].sort((p, q) => p - q);
    const xs = axis(X0, z[0], z[2]);
    const zs = axis(Z0, z[1], z[3]);
    const p: number[] = [];
    const uv: number[] = [];
    const id: number[] = [];
    const w = xs.length;
    for (const b of zs)
      for (const a of xs) {
        const bx = a === z[0] || a === z[2];
        const bz = b === z[1] || b === z[3];
        const au = (bx && b >= z[1] && b <= z[3]) || (bz && a >= z[0] && a <= z[2]);
        const x = au && bx ? a + (a === z[0] ? 0.5 : -0.5) : a;
        const y = au && bz ? b + (b === z[1] ? 0.5 : -0.5) : b;
        p.push(x, au ? alt(x, y) - 0.05 : ground(a, b), y);
        uv.push((x - X0) / L, (y - Z0) / L);
      }
    for (let j = 0; j + 1 < zs.length; j++)
      for (let i = 0; i + 1 < w; i++) {
        const cx = (xs[i] + xs[i + 1]) / 2;
        const cz = (zs[j] + zs[j + 1]) / 2;
        if (cx > z[0] && cx < z[2] && cz > z[1] && cz < z[3]) continue;
        const k = j * w + i;
        id.push(k, k + w, k + 1, k + 1, k + w, k + w + 1);
      }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(id);
    geometry.computeVertexNormals();
    pose(
      geometry,
      lightDistant(new THREE.MeshStandardMaterial({ map: map, alphaTest: 0.5, roughness: 0.94 }), "ground", "lo.b", (s) => {
        s.uniforms.planC = materialMaps.groundsC;
        s.fragmentShader = s.fragmentShader
          .replace("#include <common>", "#include <common>\nprecision highp sampler2DArray;\nuniform sampler2DArray planC;")
          .replace(
            "#include <map_fragment>",
            `
              #include <map_fragment>
              {
                float l = dot(diffuseColor.rgb, vec3(.3, .6, .1));
                float lawn = smoothstep(.12, .17, (diffuseColor.g - .5 * (diffuseColor.r + diffuseColor.b)) / max(l, .02));
                diffuseColor.rgb = max(mix(vec3(l), diffuseColor.rgb, 1.3), vec3(.01)) * .52 * mix(1., 1.12, smoothstep(.1, .5, l));
                float near = smoothstep(${CLOSE.from.toFixed(1)}, ${CLOSE.to.toFixed(1)}, length(vViewPosition));
                if (near > 0.) {
                  vec2 p = vML.xz;
                  vec3 road = mix(texture(planC, vec3(p / 1.7, ${GROUND.tarmac}.)).rgb, texture(planC, vec3(p / 1.2, ${GROUND.asphalt}.)).rgb, smoothstep(.26, .34, l)),
                       blades = texture(planC, vec3(p / 1.9, ${GROUND.grass}.)).rgb;
                  float mottle = h1(floor(p / 9.)) * .1 + .95;
                  diffuseColor.rgb = mix(diffuseColor.rgb, mix(road * mottle * mix(.8, 1.25, smoothstep(.12, .42, l)), blades, lawn), near * .9);
                }
              }
            `,
          )
          .replace(
            "#include <emissivemap_fragment>",
            `
              {
                vec2 c = vML.xz / 27., i = floor(c), e = (fract(c) - .3 - .4 * vec2(h1(i), h1(i + 9.))) * 27.;
                totalEmissiveRadiance += diffuseColor.rgb * vec3(1., .64, .32) * night * (.05 + .50 * exp(-dot(e, e) / 42.)) *
                                         smoothstep(.98, .80, texture2D(farT, (vML.xz - farC.xy) / farC.zw * vec2(.5, 1.)).b);
              }
            `,
          );
      }),
      "surroundings-ground",
    );
  }

  // Buildings and bridges, in 250 m tiles
  {
    const batches = new Map<number, { p: number[]; no: number[]; uv: number[]; q: number[]; c: number[]; i: number[] }>();
    const V = new THREE.Vector2();
    const batch = (x: number, zz: number) => {
      const k = Math.floor((x - X0) / 250) * 8 + Math.floor((zz - Z0) / 250);
      return batches.get(k) ?? batches.set(k, { p: [], no: [], uv: [], q: [], c: [], i: [] }).get(k)!;
    };
    const volume = (
      ann: number[][][],
      top: (x: number, zz: number) => number,
      bottom: number,
      normals: number[],
      seed: number,
      hue: number[],
      blind: boolean,
      wall?: number[],
    ) => {
      const l = batch(ann[0][0][0], ann[0][0][1]);
      const pt = (x: number, y: number, zz: number, no: number[], u: number, v: number, t: number, k: number) => {
        l.p.push(x, y, zz);
        l.no.push(no[0] * 127, no[1] * 127, no[2] * 127, 0);
        l.uv.push(u, v);
        const f = wall && k ? wall : hue;
        l.q.push(t, k, seed, f === wall ? 1 : 0);
        l.c.push(f[0], f[1], f[2]);
      };
      for (const r of ann) {
        let u = 0;
        r.forEach(([x, zz, e], i) => {
          const [a, b] = r[(i + 1) % r.length];
          const d = Math.hypot(a - x, b - zz) || 1;
          if (e) {
            const o = l.p.length / 3;
            const no = [(b - zz) / d, 0, -(a - x) / d];
            const h1 = top(x, zz);
            const h2 = top(a, b);
            const s = bottom + 0.4;
            const k = blind ? 2 : e;
            pt(x, bottom, zz, no, u, -0.4, h1 - s, k);
            pt(a, bottom, b, no, u + d, -0.4, h2 - s, k);
            pt(a, h2, b, no, u + d, h2 - s, h2 - s, k);
            pt(x, h1, zz, no, u, h1 - s, h1 - s, k);
            l.i.push(o, o + 2, o + 1, o, o + 3, o + 2);
          }
          u += d;
        });
      }
      const vs = ann.map((r) => r.map(([x, zz]) => V.clone().set(x, zz)));
      const all = vs.flat();
      const o = l.p.length / 3;
      for (const r of ann) for (const [x, zz] of r) pt(x, top(x, zz), zz, normals, x, zz, 0, 0);
      for (const t of THREE.ShapeUtils.triangulateShape(vs[0], vs.slice(1))) {
        const [a, b, c] = t.map((k) => all[k]);
        const dir = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
        l.i.push(o + t[0], o + t[dir > 0 ? 2 : 1], o + t[dir > 0 ? 1 : 2]);
      }
    };
    const outlines = (v: (number | number[])[]) => {
      let x = 0;
      let zz = 0;
      return (v.slice(10) as number[][]).map((r) => {
        const l: number[][] = [];
        for (let k = 0; k < r.length; k += 3) {
          x += r[k];
          zz += r[k + 1];
          l.push([x / 10, zz / 10, r[k + 2]]);
        }
        return l;
      });
    };
    const within = (r: number[][], x: number, zz: number) => {
      let d = false;
      for (let i = 0, j = r.length - 1; i < r.length; j = i++)
        if (r[i][1] > zz !== r[j][1] > zz && x < ((r[j][0] - r[i][0]) * (zz - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) d = !d;
      return d;
    };
    const loaded = new Map<number, [number[], boolean]>();
    for (const [x, zz, c, bare] of f.facades ?? []) {
      const v = f.volumes.find((v) => within(outlines(v)[0], x, zz));
      const color = new THREE.Color(c);
      if (v) loaded.set(v[0] as number, [[color.r, color.g, color.b], bare === 1]);
    }
    for (const v of f.volumes) {
      const [g, bottom, a, b, h, x0, z0, mi, ma, c] = v as number[];
      const readOut = loaded.get(g);
      const ann = outlines(v);
      footprints.push(ann[0].map(([px, pz]): V2 => [px, pz]));
      // An arch or a canopy high above the ground stops nobody.
      if (bottom / 10 < ground(ann[0][0][0], ann[0][0][1]) + 1.6)
        for (const r of ann)
          r.forEach(([px, pz, facade], i) => {
            const [nx, nz] = r[(i + 1) % r.length];
            if (facade)
              walls.push([
                [px, pz],
                [nx, nz],
              ]);
          });
      const q = Math.hypot(a / 1000, b / 1000, 1);
      const color = new THREE.Color(c);
      volume(
        ann,
        (px, pz) => Math.max(mi / 10, Math.min(ma / 10, h / 10 + (a / 1000) * (px - x0 / 10) + (b / 1000) * (pz - z0 / 10))),
        bottom / 10,
        [-a / 1000 / q, 1 / q, -b / 1000 / q],
        Math.abs(Math.sin(g * 12.9898) * 43758.5453) % 1,
        [color.r, color.g, color.b],
        readOut?.[1] ?? false,
        readOut?.[0],
      );
    }
    for (const [p, c] of f.bridges) {
      const h = (x: number, zz: number) => p[2] + p[0] * (x - p[3]) + p[1] * (zz - p[4]);
      const s = c.reduce((t, q, i) => t + q[0] * c[(i + 1) % c.length][1] - c[(i + 1) % c.length][0] * q[1], 0);
      const r = (s > 0 ? c : [...c].reverse()).map(([x, zz]) => [x, zz, 2]);
      decks.push({ outline: c.map(([x, zz]): V2 => [x, zz]), height: h });
      volume([r], h, Math.min(...r.map(([x, zz]) => h(x, zz))) - 1.3, [0, 1, 0], 0.6, [0.17, 0.17, 0.17], true);
    }
    const material = volumeMaterial();
    for (const l of batches.values()) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.Float32BufferAttribute(l.p, 3));
      geometry.setAttribute("normal", new THREE.BufferAttribute(Int8Array.from(l.no), 4, true));
      geometry.setAttribute("uvL", new THREE.Float32BufferAttribute(l.uv, 2));
      geometry.setAttribute("q4", new THREE.Float32BufferAttribute(l.q, 4));
      geometry.setAttribute("color", new THREE.Float32BufferAttribute(l.c, 3));
      geometry.setIndex(l.i);
      pose(geometry, material, "surroundings-volumes");
    }
  }

  // Canal: water surface at the level surveyed in the zone, and its quay walls
  {
    const beside = (u: number, w: number) => u > z[0] - 3 && u < z[2] + 3 && w > z[1] - 3 && w < z[3] + 3;
    const p: number[] = [];
    const id: number[] = [];
    const pm: number[] = [];
    const nm: number[] = [];
    const im: number[] = [];
    for (const [y, c] of f.water) {
      const o = p.length / 3;
      const v = c.map(([x, zz]) => new THREE.Vector2(x, zz));
      for (const [x, zz] of c) p.push(x, y, zz);
      for (const t of THREE.ShapeUtils.triangulateShape(v, [])) {
        const [a, b, d] = t.map((k) => v[k]);
        const s = (b.x - a.x) * (d.y - a.y) - (b.y - a.y) * (d.x - a.x);
        id.push(o + t[0], o + t[s > 0 ? 2 : 1], o + t[s > 0 ? 1 : 2]);
      }
      const area = c.reduce((t, q, i) => t + q[0] * c[(i + 1) % c.length][1] - c[(i + 1) % c.length][0] * q[1], 0);
      const r = area > 0 ? c : [...c].reverse();
      r.forEach(([x, zz], i) => {
        const [a, b] = r[(i + 1) % r.length];
        // Where the canal enters the detailed district, there is no quay across it.
        if (beside(x, zz) && beside(a, b)) return;
        const d = Math.hypot(a - x, b - zz) || 1;
        const nx = -(b - zz) / d;
        const nz = (a - x) / d;
        const k = pm.length / 3;
        const h = (u: number, w: number) => Math.max(y + 0.3, ground(u - nx * 2.5, w - nz * 2.5) + 0.03);
        pm.push(x, y - 1, zz, a, y - 1, b, a, h(a, b), b, x, h(x, zz), zz);
        for (let e = 0; e < 4; e++) nm.push(nx, 0, nz);
        im.push(k, k + 1, k + 2, k, k + 2, k + 3);
      });
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
    geometry.setIndex(id);
    geometry.computeVertexNormals();
    const water = waterMaterial();
    const lit = water.onBeforeCompile;
    const key = water.customProgramCacheKey();
    water.onBeforeCompile = (s, renderer) => {
      lit.call(water, s, renderer);
      s.uniforms.holes = far.holes;
      s.fragmentShader = s.fragmentShader
        .replace("#include <common>", `#include <common>\nuniform vec4 holes[${HOLES}];`)
        .replace("#include <clipping_planes_fragment>", `#include <clipping_planes_fragment>\n${holesAt("vML")}`);
    };
    water.customProgramCacheKey = () => `${key}holes`;
    pose(geometry, water, "water");
    const geometry2 = new THREE.BufferGeometry();
    geometry2.setAttribute("position", new THREE.Float32BufferAttribute(pm, 3));
    geometry2.setAttribute("normal", new THREE.Float32BufferAttribute(nm, 3));
    geometry2.setIndex(im);
    pose(
      geometry2,
      lightDistant(new THREE.MeshStandardMaterial({ color: 0x8a8376, roughness: 0.95, side: THREE.DoubleSide }), "quay", ".7", () => {}),
      "surroundings-quays",
    );
  }

  // Trees: next to the zone, the real models; farther away, one canopy of twigs per measured tree
  const gap = (t: number[]) => Math.max(z[0] - t[0], t[0] - z[2], z[1] - t[2], t[2] - z[3]);
  // Those of a neighbor stay simple: it brings its own.
  const close = (t: number[]) => gap(t) < (lite ? 14 : 55) && !neighbors.some((frame) => inFrame([t[0], t[2]], frame));
  const nearby = f.trees.filter(close).map(([x, s, zz, h, r]) => [x, s, zz, h, r, h > 6 ? Math.min(2.9, h * 0.34) : h * 0.24]);
  const others = f.trees.filter((t, i) => !close(t) && (!lite || i % 2 === 0));
  {
    const random = rand(77);
    const pos: number[] = [];
    const normals: number[] = [];
    const uv: number[] = [];
    const ind: number[] = [];
    const D = new THREE.Vector3();
    const O = new THREE.Vector3();
    const Z = new THREE.Vector3(0, 0, 1);
    const rotation = new THREE.Quaternion();
    const nq = lite ? 34 : 62;
    for (let i = 0; i < nq; i++) {
      const y = 1 - (2 * (i + random())) / nq;
      const a = i * 2.39996 + random();
      D.set(Math.cos(a) * Math.sqrt(1 - y * y), y, Math.sin(a) * Math.sqrt(1 - y * y));
      O.copy(D).multiplyScalar(0.44 + 0.44 * Math.sqrt(random()));
      rotation.setFromUnitVectors(
        Z,
        D.clone()
          .add(new THREE.Vector3(random() - 0.5, random() * 0.8, random() - 0.5).multiplyScalar(1.5))
          .normalize(),
      );
      const t = 0.3 + 0.16 * random();
      const b = pos.length / 3;
      const tw = random() * 6.283;
      for (const [e, g] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ]) {
        const p = new THREE.Vector3((e * Math.cos(tw) - g * Math.sin(tw)) * t, (e * Math.sin(tw) + g * Math.cos(tw)) * t, 0)
          .applyQuaternion(rotation)
          .add(O);
        pos.push(p.x, p.y, p.z);
        normals.push(D.x, D.y, D.z);
        uv.push((e + 1) / 2, (g + 1) / 2);
      }
      ind.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(ind);
    const geometry2 = new THREE.CylinderGeometry(0.55, 1, 1, 5, 1, true).translate(0, 0.5, 0);
    const material = lightDistant(
      new THREE.MeshStandardMaterial({ map: blade, alphaTest: 0.36, side: THREE.DoubleSide, roughness: 0.75 }),
      "leaves",
      ".80",
      (s) => {
        s.vertexShader = s.vertexShader
          .replace("#include <common>", "#include <common>\nvarying vec3 vCr; varying float vGr;")
          .replace(
            "#include <begin_vertex>",
            "#include <begin_vertex>\n vCr = position; vGr = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453);",
          )
          .replace("#include <uv_vertex>", "#include <uv_vertex>\n vMapUv = vec2((clamp(uv.x, .004, .996) + floor(vGr0() * 2.99)) / 4., uv.y);")
          .replace(
            "void main() {",
            "float vGr0(){ return fract(sin(dot(instanceMatrix[3].xz, vec2(39.3468, 11.135))) * 24634.6345); }\nvoid main() {",
          );
        s.fragmentShader = s.fragmentShader
          .replace("#include <common>", "#include <common>\nvarying vec3 vCr; varying float vGr;")
          .replace(
            "#include <map_fragment>",
            `
              #include <map_fragment>
              {
                vec2 dT = vMapUv * vec2(2048., 512.), dx = dFdx(dT), dy = dFdy(dT);
                diffuseColor.a = clamp(diffuseColor.a * (1. + max(0., .5 * log2(max(dot(dx, dx), dot(dy, dy)))) * .34), 0., 1.);
              }
              diffuseColor.rgb *= mix(vec3(.86, .98, .80), vec3(1.22, 1.08, .70), vGr) * mix(.36, 1., smoothstep(.2, 1., length(vCr))) *
                                  mix(.62, 1.06, smoothstep(-1., .7, vCr.y));
            `,
          )
          .replace(
            "#include <normal_fragment_maps>",
            "normal = normalize((viewMatrix * vec4(normalize(vCr * vec3(1., .8, 1.) + vec3(0., .25, 0.)), 0.)).xyz);",
          );
      },
    );
    const material2 = lightDistant(new THREE.MeshStandardMaterial({ color: 0x5b4c3d, roughness: 1 }), "troncs", ".6", () => {});
    const batches = new Map<string, number[][]>();
    const matrix = new THREE.Matrix4();
    const Y = new THREE.Vector3(0, 1, 0);
    for (const t of others) {
      const k = `${Math.floor(t[0] / 180)},${Math.floor(t[2] / 180)}`;
      (batches.get(k) ?? batches.set(k, []).get(k)!).push(t);
    }
    for (const l of batches.values()) {
      const instances = new THREE.InstancedMesh(geometry, material, l.length);
      const instances2 = new THREE.InstancedMesh(geometry2, material2, l.length);
      l.forEach(([x, s, zz, h, ra], i) => {
        const c = h > 6 ? Math.min(3.2, h * 0.34) : h * 0.22;
        rotation.setFromAxisAngle(Y, random() * 6.283);
        instances.setMatrixAt(i, matrix.compose(O.set(x, s + (h + c) / 2, zz), rotation, D.set(ra * 1.06, ((h - c) / 2) * 1.08, ra * 1.06)));
        instances2.setMatrixAt(i, matrix.compose(O.set(x, s - 0.1, zz), rotation, D.set(0.1 + h * 0.014, c + (h - c) * 0.4, 0.1 + h * 0.014)));
      });
      for (const instances3 of [instances, instances2]) {
        instances3.name = "surroundings-trees";
        instances3.computeBoundingSphere();
        group.add(instances3);
      }
    }
  }
  // Parked cars: simple silhouettes, at the measured place and size; assumed tints
  if (f.cars?.length) {
    const pos: number[] = [];
    const normals: number[] = [];
    const col: number[] = [];
    const P = (a: number[][], c: number) => {
      const u = new THREE.Vector3().fromArray(a[1]).sub(new THREE.Vector3().fromArray(a[0]));
      const v = new THREE.Vector3().fromArray(a[2]).sub(new THREE.Vector3().fromArray(a[0]));
      const n = u.cross(v).normalize();
      for (const k of [0, 1, 2, 0, 2, 3]) {
        pos.push(...a[k]);
        normals.push(n.x, n.y, n.z);
        col.push(c, c, c);
      }
    };
    const trunk = (y0: number, y1: number, a0: number, b0: number, a1: number, b1: number, w0: number, w1: number, c: number, top: number) => {
      const A = [
        [a0, y0, w0],
        [b0, y0, w0],
        [b0, y0, -w0],
        [a0, y0, -w0],
      ];
      const B = [
        [a1, y1, w1],
        [b1, y1, w1],
        [b1, y1, -w1],
        [a1, y1, -w1],
      ];
      for (let k = 0; k < 4; k++) P([A[k], A[(k + 1) % 4], B[(k + 1) % 4], B[k]], c);
      P([B[0], B[1], B[2], B[3]], top);
    };
    trunk(0.08, 0.24, -0.47, 0.47, -0.49, 0.49, 0.44, 0.48, 0.06, 0.06);
    trunk(0.24, 0.42, -0.49, 0.49, -0.5, 0.5, 0.48, 0.5, 1, 1);
    trunk(0.42, 0.62, -0.5, 0.5, -0.47, 0.46, 0.5, 0.47, 1, 1);
    trunk(0.62, 0.97, -0.42, 0.24, -0.33, 0.08, 0.45, 0.37, 0.07, 1);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    const material = lightDistant(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.34 }), "cars", ".7", () => {});
    const random = rand(5);
    const matrix = new THREE.Matrix4();
    const rotation = new THREE.Quaternion();
    const Y = new THREE.Vector3(0, 1, 0);
    const T = [0xd9dadb, 0xb9bcbf, 0x8d9296, 0x55595e, 0x1d1f22, 0x1d1f22, 0x2b3f5c, 0x7c1d1a, 0x6a6259, 0xe6e6e2];
    const batches = new Map<string, number[][]>();
    for (const v of f.cars) {
      const k = `${Math.floor(v[0] / 250)},${Math.floor(v[2] / 250)}`;
      (batches.get(k) ?? batches.set(k, []).get(k)!).push(v);
    }
    for (const l of batches.values()) {
      const instances = new THREE.InstancedMesh(geometry, material, l.length);
      l.forEach(([x, s, zz, heading, lo, h], i) => {
        instances.setMatrixAt(
          i,
          matrix.compose(
            new THREE.Vector3(x, s, zz),
            rotation.setFromAxisAngle(Y, -heading + (random() < 0.5 ? Math.PI : 0)),
            new THREE.Vector3(lo, Math.max(1.38, h), h > 1.9 ? 2 : 1.78),
          ),
        );
        instances.setColorAt(i, new THREE.Color(h > 1.9 ? 0xdcdcd8 : T[Math.floor(random() * T.length)]));
      });
      instances.name = "surroundings-cars";
      instances.computeBoundingSphere();
      group.add(instances);
    }
  }
  const banks = f.water.map(([, c]) => c.map(([x, zz]): V2 => [x, zz]));
  for (const c of banks) walls.push(...c.map((p, i): [V2, V2] => [p, c[(i + 1) % c.length]]));
  /** On the aerial photo, crowns hide the streets and make lawns of them: those that leave the district are drawn again. */
  const pave = (streets: { pts: V2[]; width: number }[]) => {
    const canvas = document.createElement("canvas");
    const photo = map.image as HTMLImageElement;
    [canvas.width, canvas.height] = [photo.width, photo.height];
    const context = canvas.getContext("2d");
    if (!context) return;
    context.drawImage(photo, 0, 0);
    const scale = photo.width / L;
    [context.lineCap, context.lineJoin] = ["round", "round"];
    context.globalCompositeOperation = "source-atop";
    context.setTransform(scale, 0, 0, scale, -X0 * scale, -Z0 * scale);
    for (const [more, color] of STREET)
      for (const { pts, width } of streets) {
        context.beginPath();
        for (const p of pts) context.lineTo(...p);
        [context.lineWidth, context.strokeStyle] = [width + more, color];
        context.stroke();
      }
    (map as THREE.Texture).image = canvas;
    map.needsUpdate = true;
  };

  return {
    group,
    show,
    pave,
    open: f.open ?? false,
    walls,
    footprints,
    water: banks,
    decks,
    discs: [
      ...f.trees.map(([x, , zz, h]): [number, number, number] => [x, zz, 0.12 + h * 0.012]),
      ...(f.cars ?? []).flatMap(([x, , zz, heading, long]) =>
        [-0.3, 0, 0.3].map((k): [number, number, number] => [x + Math.cos(heading) * long * k, zz + Math.sin(heading) * long * k, 0.95]),
      ),
    ],
    bounds: [X0, Z0, X0 + L, Z0 + L],
    trees: nearby,
    ground,
    sky: (m) => {
      far.farM.value.set(m === "day" ? 1 : 0, m === "golden" ? 1 : 0, m === "morning" ? 1 : 0);
    },
  };
}
