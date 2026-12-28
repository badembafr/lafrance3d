import * as THREE from "three";
import { shared } from "../../rendering/lighting.ts";
import type { TimeOfDay } from "../../rendering/times-of-day.ts";
import type { Frame } from "../../shared/coordinates.ts";
import { GROUND, materialMaps, WALL } from "../material-maps.ts";
import { waterMaterial } from "../nature/water.ts";

/** Light of one square: its map, and where it lies in the scene, as west, north, width, height. */
export interface DistantLight {
  farT: { value: THREE.Texture };
  farC: { value: THREE.Vector4 };
}
/** At most this many districts are cut out of the surroundings. */
const MOST = 8;
const holes = () => ({ value: Array.from({ length: MOST }, () => new THREE.Vector4()) });
/** Open districts bring their own ground and their own buildings: what the squares leave to them, wider for the ground, that a strip joins to theirs. */
export const HOLES = { ground: holes(), rest: holes() };
/** The simple shapes slide this far under a detailed district; its ground gives way this far around it; in meters. */
export const UNDER = 0.5;
export const JOIN = 2.5;
/** Cuts the open districts out of every square. */
export function cutOut(districts: Frame[]) {
  for (const [{ value }, wider] of [
    [HOLES.ground, JOIN],
    [HOLES.rest, -UNDER],
  ] as const)
    value.forEach((hole, i) => {
      const c = districts[i];
      if (c) hole.set(c.x0 - wider, c.z0 - wider, c.x1 + wider, c.z1 + wider);
      else hole.set(0, 0, 0, 0);
    });
}
/** Which of the three maps the sun of this time of day reads. */
const sunMap = { value: new THREE.Vector3(1, 0, 0) };
export const lightAt = (m: TimeOfDay) => void sunMap.value.set(m === "day" ? 1 : 0, m === "golden" ? 1 : 0, m === "morning" ? 1 : 0);

/** Up close, the materials of the detailed district show their grain; from afar, the survey alone is enough. */
const CLOSE = { from: 70, to: 22 };
/** `at`: position in the scene. */
const holesAt = (at: string) => `
  for (int i = 0; i < ${MOST}; i++) {
    vec4 hole = holes[i];
    if (${at}.x > hole.x && ${at}.x < hole.z && ${at}.z > hole.y && ${at}.z < hole.w) discard;
  }
`;
/** Light of the surroundings: a single map (left: afternoon, golden hour and sky; right: morning) gives, for each time of day, the altitude below which a point is in the shade, and the share of sky seen from the ground. */
export function lightDistant<T extends THREE.MeshStandardMaterial>(
  m: T,
  light: DistantLight,
  key: string,
  sky: string,
  before: (s: THREE.WebGLProgramParametersWithUniforms) => void = () => {},
  holes = HOLES.rest,
): T {
  m.onBeforeCompile = (s) => {
    before(s);
    Object.assign(s.uniforms, light, { farM: sunMap, holes });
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
          uniform vec4 holes[${MOST}];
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
export const volumeMaterial = (light: DistantLight) =>
  lightDistant(
    new THREE.MeshStandardMaterial({ roughness: 0.9, vertexColors: true }),
    light,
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

/** Ground of a square: its colors were learned from the laser; up close, asphalt and grass show their grain. */
export const groundMaterial = (map: THREE.Texture, light: DistantLight, holes: typeof HOLES.rest) =>
  lightDistant(
    new THREE.MeshStandardMaterial({ map, alphaTest: 0.5, roughness: 0.94 }),
    light,
    "ground",
    "lo.b",
    (s) => {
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
    },
    holes,
  );

/** Water of the surroundings, cut where a district has its own. */
export function distantWater() {
  const water = waterMaterial();
  const lit = water.onBeforeCompile;
  const key = water.customProgramCacheKey();
  water.onBeforeCompile = (s, renderer) => {
    lit.call(water, s, renderer);
    s.uniforms.holes = HOLES.rest;
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>\nuniform vec4 holes[${MOST}];`)
      .replace("#include <clipping_planes_fragment>", `#include <clipping_planes_fragment>\n${holesAt("vML")}`);
  };
  water.customProgramCacheKey = () => `${key}holes`;
  return water;
}
