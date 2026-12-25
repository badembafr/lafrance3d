import * as THREE from "three";
import { mergeGeometries, toCreasedNormals } from "three/addons/utils/BufferGeometryUtils.js";
import { applyLighting, shared } from "../../rendering/atmosphere.ts";
import { GLSL_VOLUMES } from "../buildings/interior.ts";
import { box, cylinder, drawing, parts, text } from "../helpers3d.ts";

/** Modern low-floor tram, 32 m in five sections, simplified livery without a brand. Body profile: half-width by height. */
const PROFILE: [number, number][] = [
  [0.24, 1.08],
  [0.36, 1.17],
  [0.5, 1.2],
  [0.8, 1.2],
  [1.2, 1.2],
  [1.7, 1.2],
  [2.2, 1.2],
  [2.5, 1.2],
  [2.72, 1.185],
  [2.92, 1.145],
  [3.08, 1.07],
  [3.2, 0.96],
  [3.29, 0.8],
  [3.33, 0.62],
];
const TOP = 3.34;
const half = (y: number) => {
  if (y <= PROFILE[0][0]) return PROFILE[0][1];
  for (let i = 1; i < PROFILE.length; i++)
    if (y <= PROFILE[i][0]) {
      const [a, b] = [PROFILE[i - 1], PROFILE[i]];
      const t = (y - a[0]) / (b[0] - a[0]);
      return a[1] + (b[1] - a[1]) * t;
    }
  return PROFILE[PROFILE.length - 1][1];
};
/** Point of the nose: angle from the axis (-1 to 1), height, protrusion. The windshield leans, the bottom tucks under the apron. */
const NOSE = 1.95;
const nosePoint = (t: number, y: number, e = 0): [number, number, number] => {
  const a = (t * Math.PI) / 2;
  const w = half(y) + e;
  const r = y < 0.95 ? 0.16 * ((0.95 - y) / 0.7) ** 2 : 0.98 * ((y - 0.95) / 2.4) ** 1.55;
  const l = NOSE - r + e;
  const n = 2 / 2.55;
  return [l * Math.max(0, Math.cos(a)) ** n, y, w * Math.sign(Math.sin(a)) * Math.abs(Math.sin(a)) ** n];
};
/** Piece of the nose surface between two angles and two heights (functions of the angle). */
function skin(t0: number, t1: number, bottom: (t: number) => number, top: (t: number) => number, nt: number, ny: number, e: number) {
  const p: number[] = [];
  const uv: number[] = [];
  const id: number[] = [];
  for (let j = 0; j <= ny; j++)
    for (let i = 0; i <= nt; i++) {
      const t = t0 + ((t1 - t0) * i) / nt;
      const y = bottom(t) + ((top(t) - bottom(t)) * j) / ny;
      p.push(...nosePoint(t, y, e));
      uv.push(i / nt, j / ny);
    }
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nt; i++) {
      const a = j * (nt + 1) + i;
      id.push(a, a + nt + 1, a + 1, a + 1, a + nt + 1, a + nt + 2);
    }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(id);
  geometry.computeVertexNormals();
  return geometry;
}
/** Straight body: profile extended along the length, closed by the roof. */
function shell(L: number) {
  const s: [number, number][] = [
    ...PROFILE.map(([y, w]): [number, number] => [w, y]),
    [0, TOP + 0.02],
    ...[...PROFILE].reverse().map(([y, w]): [number, number] => [-w, y]),
  ];
  const p: number[] = [];
  const uv: number[] = [];
  const id: number[] = [];
  for (const [k, x] of [-L / 2, L / 2].entries())
    for (const [z, y] of s) {
      p.push(x, y, z);
      uv.push(k, y);
    }
  const n = s.length;
  for (let i = 0; i < n - 1; i++) id.push(i, i + n, i + 1, i + 1, i + n, i + n + 1);
  for (const [k, d] of [
    [0, 1],
    [n, -1],
  ] as const)
    for (let i = 1; i < n - 1; i++) id.push(k, d > 0 ? k + i : k + i + 1, d > 0 ? k + i + 1 : k + i);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(id);
  return toCreasedNormals(geometry, 0.6);
}
const local = (s: THREE.WebGLProgramParametersWithUniforms) => {
  s.vertexShader = s.vertexShader
    .replace("#include <common>", "#include <common>\nvarying vec3 vPo, vOe; varying vec2 vQ;")
    .replace(
      "#include <begin_vertex>",
      "#include <begin_vertex>\n vPo = position; vQ = uv; vOe = (inverse(modelMatrix) * vec4(cameraPosition, 1.)).xyz;",
    );
};
/** Lacquered sheet metal: off-white, anthracite skirt, blue line, joints, brake dust. */
function shellMaterial() {
  const material = new THREE.MeshPhysicalMaterial({ roughness: 0.34, metalness: 0, clearcoat: 0.65, clearcoatRoughness: 0.12 });
  material.onBeforeCompile = (s) => {
    local(s);
    s.fragmentShader = s.fragmentShader
      .replace(
        "#include <common>",
        `
          #include <common>
          varying vec3 vPo, vOe;
          varying vec2 vQ;
          float hs(vec2 p) {
            vec3 q = fract(vec3(p.xyx) * .1031);
            q += dot(q, q.yzx + 33.33);
            return fract((q.x + q.y) * q.z);
          }
          float bs(vec2 p) {
            vec2 i = floor(p), f = fract(p);
            f = f * f * (3. - 2. * f);
            return mix(mix(hs(i), hs(i + vec2(1, 0)), f.x), mix(hs(i + vec2(0, 1)), hs(i + vec2(1, 1)), f.x), f.y);
          }
        `,
      )
      .replace(
        "#include <color_fragment>",
        `
          float y = vPo.y, w = fwidth(y) + .002, wx = fwidth(vPo.x) + .002;
          vec3 bl = vec3(.72, .73, .71), an = vec3(.045, .05, .055), b1 = vec3(.035, .17, .34), b2 = vec3(.12, .42, .58);
          vec3 c = mix(an, bl, smoothstep(.62 - w, .62 + w, y));
          c = mix(c, b1, smoothstep(.70 - w, .70 + w, y) * smoothstep(.80 + w, .80 - w, y));
          c = mix(c, b2, smoothstep(.83 - w, .83 + w, y) * smoothstep(.862 + w, .862 - w, y));
          c = mix(c, vec3(.42, .43, .43), smoothstep(3.02, 3.06, y));
          float j = min(abs(y - .62), abs(y - 3.0));
          c *= mix(.45, 1., smoothstep(.004, .008 + w, j));
          if (y < .62) {
            float k = abs(fract(vPo.x / 1.28) - .5) * 1.28;
            c *= mix(.4, 1., smoothstep(.004, .008 + wx, k));
          }
          float po = bs(vPo.xy * vec2(1.3, 3.1)) * .6 + bs(vPo.xy * vec2(7., 2.)) * .4;
          c = mix(c, vec3(.14, .12, .10), .30 * smoothstep(1.15, .3, y) * po + .05 * po);
          diffuseColor.rgb = c;
        `,
      )
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = mix(.34, .7, smoothstep(1., .3, y) * .7);");
  };
  material.userData.key = "shell";
  return applyLighting(material, { mobile: true });
}
/** Glazing of the tram. what: 0 window, 1 door, 2 windshield, 3 black band. The interior is traced behind the pane: seats, bars, ceiling lights, opposite windows. */
function paneMaterial() {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.05, metalness: 0 });
  material.onBeforeCompile = (s) => {
    local(s);
    s.uniforms.skyV = shared.skyE;
    s.uniforms.groundV = shared.sunE;
    s.vertexShader = s.vertexShader
      .replace("varying vec2 vQ;", "varying vec2 vQ; attribute vec3 what; varying vec3 vK;")
      .replace(" vPo = position;", " vPo = position; vK = what;");
    s.fragmentShader = s.fragmentShader
      .replace(
        "#include <common>",
        `
          #include <common>
          varying vec3 vPo, vOe;
          varying vec2 vQ;
          varying vec3 vK;
          uniform vec3 skyV, groundV;
          float ar(vec2 p, vec2 b, float r) {
            vec2 q = abs(p) - b + r;
            return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r;
          }
          vec4 seat(vec2 p) {
            float x = (fract(p.x / .86) - .5) * .86, direction = mod(floor(p.x / .86), 2.) * 2. - 1.;
            x *= direction;
            float in0 = x + .19 + (p.y - .9) * .16, d = ar(vec2(in0, p.y - 1.19), vec2(.055, .40), .05),
                  a = ar(vec2(x - .01, p.y - .83), vec2(.22, .065), .05), c0 = ar(vec2(x + .02, p.y - .62), vec2(.05, .20), .02);
            float e = min(min(d, a), c0), t = ar(vec2(in0 + .05, p.y - 1.55), vec2(.035, .028), .02);
            vec3 c = e == c0 ? vec3(.10)
                             : mix(vec3(.022, .045, .10), vec3(.05, .09, .16), step(.5, fract(p.y * 9. + x * 6.))) *
                                   (.75 + .5 * smoothstep(.8, 1.6, p.y));
            c = t < e ? vec3(.26, .24, .08) : c;
            return vec4(c, min(e, t));
          }
          ${GLSL_VOLUMES}
          float hg(vec2 p) {
            vec3 q = fract(vec3(p.xyx) * .1031);
            q += dot(q, q.yzx + 33.33);
            return fract((q.x + q.y) * q.z);
          }
          /** Passengers sitting (two rows) and standing in the aisle: volumetric silhouettes, drawn at random for each seat. */
          void voyageurs(vec3 ro, vec3 rd, float mo, inout float t, inout vec3 c, inout vec3 n, inout bool yes) {
            float iz = 1. / (abs(rd.z) < 1e-3 ? 1e-3 : rd.z), t1;
            for (int i = 0; i < 2; i++) {
              float z = i == 0 ? .64 : -.62, tt = (z - ro.z) * iz;
              if (tt < 0.) continue;
              float x = ro.x + rd.x * tt, k = floor(x / .86), g = hg(vec2(k + mo * 17., float(i) * 5. + 2.));
              if (g < .46) continue;
              float s = mod(k, 2.) * 2. - 1.;
              vec3 b = vec3((k + .5) * .86 - s * .02, .88, z);
              float g2 = fract(g * 13.7), g3 = fract(g * 41.3);
              t1 = eli(ro, rd, b + vec3(-s * .02, .33, 0.), vec3(.135, .31, .20), n, t);
              if (t1 < t) {
                t = t1;
                c = garment(g2);
                yes = true;
              }
              t1 = eli(ro, rd, b + vec3(s * .20, .06, 0.), vec3(.24, .085, .15), n, t);
              if (t1 < t) {
                t = t1;
                c = vec3(.030, .036, .055);
                yes = true;
              }
              t1 = eli(ro, rd, b + vec3(s * .035, .73, 0.), vec3(.092, .122, .076), n, t);
              if (t1 < t) {
                t = t1;
                c = skinG(g3);
                yes = true;
              }
              t1 = eli(ro, rd, b + vec3(s * .002, .755, 0.), vec3(.097, .114, .086), n, t);
              if (t1 < t) {
                t = t1;
                c = vec3(.020, .015, .012);
                yes = true;
              }
            }
            {
              float tt = -ro.z * iz;
              if (tt > 0.) {
                float x = ro.x + rd.x * tt, k = floor(x / .78), g = hg(vec2(k + mo * 23., 9.));
                if (g > .62) {
                  float g2 = fract(g * 13.7), g3 = fract(g * 41.3), s = g2 > .5 ? 1. : -1.;
                  vec3 b = vec3((k + .5) * .78, .38, (g3 - .5) * .24);
                  t1 = eli(ro, rd, b + vec3(0., 1.17, 0.), vec3(.14, .34, .21), n, t);
                  if (t1 < t) {
                    t = t1;
                    c = garment(g2);
                    yes = true;
                  }
                  t1 = eli(ro, rd, b + vec3(0., .45, 0.), vec3(.13, .47, .17), n, t);
                  if (t1 < t) {
                    t = t1;
                    c = vec3(.028, .032, .046);
                    yes = true;
                  }
                  t1 = eli(ro, rd, b + vec3(s * .03, 1.61, 0.), vec3(.092, .122, .076), n, t);
                  if (t1 < t) {
                    t = t1;
                    c = skinG(g3);
                    yes = true;
                  }
                  t1 = eli(ro, rd, b + vec3(0., 1.635, 0.), vec3(.097, .114, .086), n, t);
                  if (t1 < t) {
                    t = t1;
                    c = vec3(.022, .017, .013);
                    yes = true;
                  }
                }
              }
            }
          }
          vec3 within(vec3 ro, vec3 rd, float day, float door, float mo, out vec3 lightmap) {
            float side = rd.z > 0. ? 1. : -1., tz = (side * 1.12 - ro.z) / (abs(rd.z) < 1e-3 ? 1e-3 * side : rd.z),
                  ty = rd.y > 0. ? (2.42 - ro.y) / max(rd.y, 1e-3) : (.38 - ro.y) / min(rd.y, -1e-3), t = min(tz, ty);
            vec3 p = ro + rd * t, c, outside = skyV * .34 + groundV * .035;
            lightmap = vec3(0.);
            float bright = 1.;
            if (ty < tz) {
              if (rd.y > 0.) {
                c = vec3(.66);
                float r = smoothstep(.10, .07, abs(abs(p.z) - .55));
                lightmap = vec3(2.4, 2.3, 2.1) * r;
              } else
                c = vec3(.13, .13, .14);
            } else {
              c = vec3(.50, .51, .50);
              float k = abs(fract(p.x / 1.5) - .5) * 1.5, v = max(k - .66, abs(p.y - 1.78) - .62);
              if (v < 0.) {
                vec3 r2 = normalize(rd + vec3(0., (p.y - 1.5) * .10, 0.));
                float h = smoothstep(-.06, .10, r2.y + .05 * sin(p.x * 2.1 + vPo.x * .3) * sin(p.x * .7));
                c = mix(vec3(.16, .15, .11), mix(vec3(.10, .13, .06), vec3(.42, .38, .32), step(.1, sin(p.x * .9 + 1.))),
                        smoothstep(-.10, -.03, r2.y));
                c = mix(c * (skyV * .32 + groundV * .05), skyV * .42, h) * day;
                bright = 0.;
              }
            }
            for (int i = 0; i < 2; i++) {
              float z = side * (i == 0 ? .82 : -.78), tt = (z - ro.z) / (abs(rd.z) < 1e-3 ? 1e-3 * side : rd.z);
              if (tt > 0. && tt < t && (i > 0 || door < .5)) {
                vec3 q = ro + rd * tt;
                vec4 si = seat(q.xy);
                if (si.w < 0.) {
                  c = si.rgb;
                  bright = 1.;
                  lightmap = vec3(0.);
                  p = q;
                }
              }
              if (i == 0) {
                float tb = (0. - ro.z) / (abs(rd.z) < 1e-3 ? 1e-3 * side : rd.z);
                if (tb > 0. && tb < t) {
                  vec3 q = ro + rd * tb;
                  float b = min(abs(fract(q.x / 1.72 + .3) - .5) * 1.72 - .017, q.y > 1.9 ? abs(q.y - 2.02) - .015 : 9.);
                  if (b < 0.) {
                    c = vec3(.62, .60, .55);
                    bright = 1.;
                    lightmap = vec3(0.);
                    p = q;
                  }
                }
              }
            }
            {
              bool yes = false;
              vec3 n = vec3(0., 1., 0.), cp = c;
              voyageurs(ro, rd, mo, t, cp, n, yes);
              if (yes) {
                c = cp * (.45 + .55 * abs(n.z) + .35 * max(n.y, 0.)) * 1.25;
                bright = 1.;
                lightmap = vec3(0.);
                p = ro + rd * t;
              }
            }
            return bright > .5 ? c * (outside * .46 * day * (1. - .35 * smoothstep(1.9, .4, p.y)) +
                                     vec3(1., .93, .82) * night * .30 * (.55 + .45 * smoothstep(.4, 2.2, p.y)))
                              : c;
          }
        `,
      )
      .replace(
        "#include <color_fragment>",
        `
          vec2 q = vQ * vK.yz;
          vec3 rd = normalize(vPo - vOe), em = vec3(0.), lightmap;
          float k = floor(vK.x + .5), mo = floor((vK.x - k) * 20. + .5), glass = 1., ru = .05, day = 1. - night;
          vec3 al = vec3(.008);
          float w = fwidth(q.x) + fwidth(q.y);
          if (k < .5) {
            float d = ar(q - vK.yz * .5, vK.yz * .5 - .05, .11);
            float in0 = smoothstep(w, -w, d);
            vec3 i = within(vPo, rd, day, 0., mo, lightmap);
            em = (i * .72 + lightmap * (night * .5 + .05)) * in0;
            float ba = smoothstep(w, -w, abs(q.y - vK.z + .36) - .006) * in0;
            em *= 1. - .8 * ba;
          } else if (k < 1.5) {
            float x = abs(q.x - vK.y * .5), W = vK.y * .5;
            float d = ar(vec2(x - W * .5, q.y - vK.z * .5), vec2(W * .5 - .075, vK.z * .5 - .09), .07), in0 = smoothstep(w, -w, d);
            vec3 i = within(vPo, rd, day, 1., mo, lightmap);
            em = (i * .7 + lightmap * (night * .5 + .05)) * in0;
            al = mix(vec3(.50, .52, .53), al, in0);
            glass = in0;
            ru = mix(.4, .05, in0);
            float jo = smoothstep(w, -w, x - .012) + smoothstep(w, -w, abs(x - W + .012) - .01);
            al *= 1. - .92 * clamp(jo, 0., 1.);
            float bt = length(vec2(x - .13, q.y - .82));
            if (bt < .045) {
              al = vec3(.02);
              em = vec3(.05, .9, .25) * smoothstep(.034, .028, bt) * smoothstep(.016, .022, bt);
            }
            al =
                mix(al, vec3(.72, .60, .08), smoothstep(w, -w, abs(q.y - .14) - .02) * smoothstep(w, -w, .035 - x) * step(x, W - .05) * .8);
          } else if (k < 2.5) {
            float b = min(min(vQ.x, 1. - vQ.x) * 4.2, min(vQ.y, 1. - vQ.y) * 1.7), in0 = smoothstep(.07, .15, b);
            vec3 ca = vec3(.10, .105, .11) * smoothstep(1.35, 1.2, vPo.y) + vec3(.028);
            {
              float av = sign(vPo.x), t = 9.;
              vec3 n = vec3(0., 1., 0.), cc = vec3(0.), ro = vPo * vec3(av, 1., 1.), d2 = rd * vec3(av, 1., 1.), b = vec3(1.72, 1.02, -.05);
              bool yes = false;
              float t1 = eli(ro, d2, b + vec3(0., .34, 0.), vec3(.14, .32, .22), n, t);
              if (t1 < t) {
                t = t1;
                cc = vec3(.030, .045, .085);
                yes = true;
              }
              t1 = eli(ro, d2, b + vec3(.02, .76, 0.), vec3(.092, .122, .078), n, t);
              if (t1 < t) {
                t = t1;
                cc = skinG(.5);
                yes = true;
              }
              t1 = eli(ro, d2, b + vec3(-.012, .787, 0.), vec3(.097, .112, .087), n, t);
              if (t1 < t) {
                t = t1;
                cc = vec3(.02, .015, .012);
                yes = true;
              }
              if (yes) ca = cc * (.6 + .6 * max(n.x, 0.) + .3 * max(n.y, 0.)) * 2.6;
            }
            em = ca * (skyV * .10 * day + .02 * night) * in0;
          }
          diffuseColor.rgb = al;
        `,
      )
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = ru;")
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n totalEmissiveRadiance = em;")
      .replace(
        "#include <lights_physical_fragment>",
        "#include <lights_physical_fragment>\n if (glass > .5) { material.specularColor = vec3(.085); material.specularColorBlended = vec3(.085); }",
      );
  };
  material.userData.key = "panesTram";
  return applyLighting(material, { mobile: true });
}
const pose3 = (geometry: THREE.BufferGeometry, q: [number, number, number]) => {
  const n = geometry.attributes.position.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set(q, i * 3);
  geometry.setAttribute("what", new THREE.BufferAttribute(a, 3));
  return geometry.index ? geometry.toNonIndexed() : geometry;
};
/** Vertical plate on the side, facing outwards; u coordinates from the front left seen from outside. */
const plate = (x0: number, x1: number, y0: number, y1: number, side: number, e: number) => {
  const geometry = new THREE.PlaneGeometry(x1 - x0, y1 - y0).translate(0, (y0 + y1) / 2, 1.2 + e);
  if (side < 0) geometry.rotateY(Math.PI);
  return geometry.translate((x0 + x1) / 2, 0, 0);
};

export const MODULES = [6.6, 6.2, 6.4, 6.2, 6.6];
export interface MaterialMaps {
  shell: THREE.Material;
  panes: THREE.Material;
  dark: THREE.MeshStandardMaterial;
  white: THREE.MeshStandardMaterial;
  headlight: THREE.MeshStandardMaterial;
  light: THREE.MeshStandardMaterial;
  black: THREE.MeshStandardMaterial;
}
export const tramsetMaterials = (): MaterialMaps => ({
  shell: shellMaterial(),
  panes: paneMaterial(),
  dark: applyLighting(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.25 }), { mobile: true }),
  black: applyLighting(new THREE.MeshStandardMaterial({ color: 0x0b0c0d, roughness: 0.15 }), { mobile: true }),
  white: applyLighting(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }), { mobile: true }),
  headlight: applyLighting(new THREE.MeshStandardMaterial({ color: 0xf4f6f8, emissive: 0xfff6e6, emissiveIntensity: 3, roughness: 0.2 }), {
    mobile: true,
  }),
  light: applyLighting(new THREE.MeshStandardMaterial({ color: 0x3a0606, emissive: 0xff160c, emissiveIntensity: 1.6, roughness: 0.25 }), {
    mobile: true,
  }),
});

/** A tram section. `end`: 1 front cab, -1 rear cab, 0 middle. The front of the tram faces +x. */
export function module(i: number, M: MaterialMaps, destSign: string): THREE.Group {
  const L = MODULES[i];
  const end = i === 0 ? 1 : i === MODULES.length - 1 ? -1 : 0;
  const group = new THREE.Group();
  const long = end ? L - NOSE - 0.28 : L - 0.56;
  const cx = end ? end * (-(NOSE - 0.28) / 2 - 0.28 + 0.28) : 0;
  const x0 = cx - long / 2;
  const x1 = cx + long / 2;
  const ret = (geometry: THREE.BufferGeometry) => (end < 0 ? geometry.rotateY(Math.PI) : geometry);
  const av = end > 0 ? x1 : x0;
  const pose = (geometry: THREE.BufferGeometry, material: THREE.Material, shadow = true) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };
  const nose = (geometry: THREE.BufferGeometry) => ret(geometry).translate(av, 0, 0);
  const hulls = [shell(long).translate(cx, 0, 0)];
  if (end) {
    hulls.push(
      nose(
        skin(
          -1,
          1,
          () => PROFILE[0][0],
          () => 3.33,
          56,
          44,
          0,
        ),
      ).toNonIndexed(),
    );
    const s = new THREE.Shape();
    for (let k = 0; k <= 40; k++) {
      const [x, , z] = nosePoint(-1 + k / 20, 3.33);
      k ? s.lineTo(x, -z) : s.moveTo(x, -z);
    }
    hulls.push(nose(new THREE.ShapeGeometry(s).rotateX(-Math.PI / 2).translate(0, 3.335, 0)).toNonIndexed());
  }
  pose(mergeGeometries(hulls)!, M.shell);
  // Glazing: continuous black band, windows and double doors, windshield visor
  const mo3 = (geometry: THREE.BufferGeometry, q: [number, number, number]) => pose3(geometry, [q[0] + i * 0.05, q[1], q[2]]);
  const v: THREE.BufferGeometry[] = [];
  const doors = i % 2 ? [-1.55, 1.55] : end ? [cx - end * 0.75] : [0];
  const P = 0.72;
  for (const c of [-1, 1]) {
    v.push(mo3(plate(x0 + (end < 0 ? -0.004 : 0.02), x1 + (end > 0 ? 0.004 : -0.02), 1.08, 2.62, c, 0.0072), [3, x1 - x0, 1.54]));
    for (const p of doors) v.push(mo3(plate(p - P, p + P, 0.34, 2.6, c, 0.017), [1, 2 * P, 2.26]));
    const edges = [x0 + 0.1, ...doors.flatMap((p) => [p - P - 0.03, p + P + 0.03]), x1 - 0.1];
    for (let k = 0; k < edges.length; k += 2) {
      const a = edges[k];
      const b = edges[k + 1];
      const n = Math.round((b - a) / 1.45);
      if (b - a < 0.5) continue;
      for (let q = 0; q < Math.max(1, n); q++) {
        const w = (b - a) / Math.max(1, n);
        v.push(mo3(plate(a + q * w + 0.03, a + (q + 1) * w - 0.03, 1.13, 2.55, c, 0.012), [0, w - 0.06, 1.42]));
      }
    }
  }
  if (end)
    v.push(
      pose3(
        nose(
          skin(
            -1,
            1,
            (t) => 1.08 + 0.1 * (1 - t * t) ** 2,
            (t) => 2.62 + 0.44 * (1 - Math.abs(t) ** 3),
            48,
            18,
            0.007,
          ),
        ),
        [2, 1, 1],
      ),
    );
  pose(mergeGeometries(v)!, M.panes, false);
  // Underside, wheels, roof boxes, bellows
  const bottom: [THREE.BufferGeometry, number][] = [[box(long * 0.96, 0.2, 1.9, cx, 0.24, 0), 0x17191a]];
  const roof: [THREE.BufferGeometry, number][] = [
    [box(long * 0.86, 0.3, 1.5, cx, 3.46, 0), 0x9da1a2],
    [box(long * 0.8, 0.05, 1.36, cx, 3.63, 0), 0xb4b7b7],
    ...Array.from({ length: Math.floor(long / 1.1) }, (_, k): [THREE.BufferGeometry, number] => [
      box(0.03, 0.31, 1.52, cx - long * 0.4 + k * 1.1, 3.465, 0),
      0x6d7172,
    ]),
  ];
  if (i % 2 === 0)
    for (const x of [-0.85, 0.85])
      for (const z of [-0.78, 0.78])
        bottom.push(
          [new THREE.CylinderGeometry(0.3, 0.3, 0.12, 24).rotateX(Math.PI / 2).translate(cx + x, 0.3, z), 0x2e2b28],
          [new THREE.CylinderGeometry(0.13, 0.13, 0.16, 16).rotateX(Math.PI / 2).translate(cx + x, 0.3, z), 0x514b44],
        );
  if (i < MODULES.length - 1)
    for (let k = 0; k < 9; k++) {
      const r = k % 2 ? 1 : 0.955;
      bottom.push([box(0.066, 2.72 * r, 2.2 * r, -L / 2 - 0.26 + k * 0.065, 1.78, 0), k % 2 ? 0x2a2c2e : 0x141516]);
    }
  pose(parts(bottom), M.dark, false);
  pose(parts(roof), M.white, false);
  if (i === 2) {
    const n = 0x2a2d2f;
    const stem = (x0: number, y0: number, x1: number, y1: number, z: number, r: number): [THREE.BufferGeometry, number] => {
      const l = Math.hypot(x1 - x0, y1 - y0);
      return [new THREE.CylinderGeometry(r, r, l, 8).rotateZ(-Math.atan2(x1 - x0, y1 - y0)).translate((x0 + x1) / 2, (y0 + y1) / 2, z), n];
    };
    pose(
      parts([
        [box(0.9, 0.12, 0.9, 0.2, 3.72, 0), 0x55595b],
        stem(0.5, 3.76, -0.75, 4.62, 0, 0.034),
        ...[-0.32, 0.32].flatMap((z) => [stem(-0.75, 4.62, 0.28, 5.62, z * 0.9, 0.018)]),
        [new THREE.CylinderGeometry(0.02, 0.02, 0.66, 8).rotateX(Math.PI / 2).translate(-0.75, 4.62, 0), n],
        [box(0.05, 0.035, 1.3, 0.16, 5.67, 0), 0x3b3735],
        [box(0.05, 0.035, 1.3, 0.42, 5.67, 0), 0x3b3735],
        ...[-0.62, 0.62].map((z): [THREE.BufferGeometry, number] => [box(0.3, 0.02, 0.03, 0.29, 5.63, z), n]),
      ]),
      M.dark,
    );
  }
  if (end) {
    for (const c of [-1, 1]) {
      const t0 = c * 0.4;
      const t1 = c * 0.64;
      const [a, b] = t0 < t1 ? [t0, t1] : [t1, t0];
      pose(
        nose(
          skin(
            a,
            b,
            () => 0.86,
            () => 1.0,
            8,
            3,
            0.004,
          ),
        ),
        M.black,
        false,
      );
      for (const k of [0.28, 0.72]) {
        const t = a + (b - a) * k;
        pose(
          nose(
            skin(
              t - 0.034,
              t + 0.034,
              () => 0.895,
              () => 0.965,
              4,
              2,
              0.008,
            ),
          ),
          end > 0 ? M.headlight : M.light,
          false,
        );
      }
    }
    const texture = drawing(1.5, 0.24, 260, (context, W, H) => {
      context.fillStyle = "#050607";
      context.fillRect(0, 0, W, H);
      context.fillStyle = "#ffb03a";
      text(context, destSign, W / 2, H * 0.54, H * 0.66, W * 0.94);
      context.fillStyle = "rgba(5,6,7,.55)";
      for (let k = 0; k < W; k += 5) context.fillRect(k, 0, 1.4, H);
      for (let k = 0; k < H; k += 5) context.fillRect(0, k, W, 1.4);
    });
    const geometry = nose(
      skin(
        -0.27,
        0.27,
        () => 2.755,
        () => 2.93,
        16,
        2,
        0.012,
      ),
    );
    {
      const u = geometry.attributes.uv;
      if (end) for (let k = 0; k < u.count; k++) u.setX(k, 1 - u.getX(k));
    }
    pose(
      geometry,
      applyLighting(
        new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: texture, emissiveIntensity: 1.1, roughness: 0.1 }),
        {
          mobile: true,
        },
      ),
      false,
    );
    const [bx, by] = nosePoint(0.05, 1.3);
    const [hx, hy] = nosePoint(0.02, 2.35);
    const l = Math.hypot(hx - bx, hy - by);
    const ess = new THREE.CylinderGeometry(0.012, 0.012, l, 6)
      .rotateZ(-Math.atan2(hx - bx, hy - by))
      .translate((bx + hx) / 2 + 0.035, (by + hy) / 2, 0.12);
    pose(nose(ess), M.black, false);
    for (const c of [-1, 1])
      pose(
        nose(
          parts([
            [box(0.05, 0.28, 0.16, -0.12, 2.5, c * 1.36), 0x121415],
            [
              cylinder(0.012, 0.012, 0.18, 0, 0, 0, 6)
                .rotateX(c * 1.4)
                .translate(-0.12, 2.6, c * 1.2),
              0x121415,
            ],
          ]),
        ),
        M.dark,
        false,
      );
  }
  return group;
}
