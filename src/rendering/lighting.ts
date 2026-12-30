import * as THREE from "three";
import { readImage } from "../data/mesh.ts";
import { type TimeOfDay, VOLUME } from "./times-of-day.ts";
import { dissolve } from "./vanish.ts";

type U<T> = { value: T };
const empty = () => {
  const texture = new THREE.Data3DTexture(new Uint8Array([128, 128, 128, 255]), 1, 1, 1);
  texture.needsUpdate = true;
  return texture;
};
/** Light of the whole city, sent back by its clouds and its fronts. */
const GLOW = "vec3(.17, .15, .143)";

/** Settings shared by all materials: time of day, rain, night lighting, precomputed indirect light, occlusion of the previous frame. */
export const shared = {
  night: { value: 0 },
  wet: { value: 0 },
  time: { value: 0 },
  noiseT: { value: 0 },
  frame: { value: new THREE.Vector4(0, 0, 1, 1) },
  lamps: { value: null } as U<THREE.Texture | null>,
  occ: { value: null } as U<THREE.Texture | null>,
  matOcc: { value: new THREE.Matrix4() },
  withOcc: { value: 0 },
  /** Previous frame, sky of the time of day and its strength: water reflections. */
  pass: { value: null } as U<THREE.Texture | null>,
  sky: { value: null } as U<THREE.Texture | null>,
  skyStrength: { value: 1 },
  /** Light volume; volP: low altitude, height, storeys, brightness of the clear sky. */
  vol: { value: empty() } as U<THREE.Data3DTexture>,
  volP: { value: new THREE.Vector4(30, 60, 1, 0) },
  skyE: { value: new THREE.Vector3(1, 1, 1) },
  sunE: { value: new THREE.Vector3(1, 1, 1) },
  groundY: { value: 33 },
  /** Readable shadow map, its frames and distances: penumbra by distance of the obstacle, sunbeams in the air. */
  shadowB: { value: null } as U<THREE.Texture | null>,
  shadowM: { value: [new THREE.Matrix4(), new THREE.Matrix4()] },
  shadowC: { value: [new THREE.Vector4(), new THREE.Vector4()] },
  withPcss: { value: 0 },
  /** Street reflections: cube image captured around the eye; xyz: its center, w: 1 if it is ready. */
  cubeL: { value: null } as U<THREE.Texture | null>,
  cubeP: { value: new THREE.Vector4() },
  /** Altitude of the ground under the probe: a reflection going down finds the carriageway in its real place. */ groundC: { value: 33 },
  grain: { value: null } as U<THREE.Texture | null>,
  skew: { value: 0 },
  /** Night lamps: position, range, color and cone of each one; then, from the third row on, the four that light each 4 m cell the most. */
  lamD: { value: null } as U<THREE.Texture | null>,
  lamT: { value: new THREE.Vector2(1, 1) },
  /** Headlight of the bike or car: place, direction, strength. */ beamP: { value: new THREE.Vector3() },
  beamD: { value: new THREE.Vector3(1, 0, 0) },
  beamF: { value: 0 },
  /** Underground car park around the player. O: middle of its front wall, floor, ceiling (-999: none); A: way in, depth, half width; D: from its middle to the lane, half width of the door, from its middle to the door. */
  roomO: { value: new THREE.Vector4(0, 0, 0, -999) },
  roomA: { value: new THREE.Vector4(1, 0, 0, 0) },
  roomD: { value: new THREE.Vector3() },
};
/** Tubes under the ceiling of a car park: two rows above the lane, one every `step` meters. */
export const TUBES = { step: 4.9, first: 2.4, w: 1.5 };
/** Set it before creating the materials: on a phone, five-tap shadows, without penumbra or screen reflections. */
export const fineness = { lite: false };
/** Grain of smooth surfaces (paint, plastic, metal, fabric): fine relief and scratches in RG, gloss in B, dust in A. */
function grain() {
  const T = 512;
  const d = new Uint8Array(T * T * 4);
  const h = new Float32Array(T * T);
  const s = new Float32Array(T * T);
  let g = 7;
  const al = () => {
    g = (g * 1664525 + 1013904223) >>> 0;
    return g / 4294967296;
  };
  const layer = (n: number, a: number, q: Float32Array) => {
    const v = Float32Array.from({ length: n * n }, al);
    for (let y = 0; y < T; y++)
      for (let x = 0; x < T; x++) {
        const u = (x / T) * n;
        const w = (y / T) * n;
        const i = Math.floor(u);
        const j = Math.floor(w);
        const a1 = u - i;
        const b1 = w - j;
        const e = a1 * a1 * (3 - 2 * a1);
        const f = b1 * b1 * (3 - 2 * b1);
        const p = (ii: number, jj: number) => v[(jj % n) * n + (ii % n)];
        q[y * T + x] += a * (p(i, j) * (1 - e) * (1 - f) + p(i + 1, j) * e * (1 - f) + p(i, j + 1) * (1 - e) * f + p(i + 1, j + 1) * e * f);
      }
  };
  layer(64, 0.5, h);
  layer(128, 0.35, h);
  layer(256, 0.22, h);
  layer(4, 0.34, s);
  layer(9, 0.28, s);
  layer(23, 0.2, s);
  layer(61, 0.18, s);
  const ray = new Float32Array(T * T);
  for (let k = 0; k < 420; k++) {
    let x = al() * T;
    let y = al() * T;
    const a = al() * 6.283 + 0;
    const c = (al() - 0.5) * 0.02;
    const l = 12 + al() * 90;
    const f = 0.25 + 0.75 * al();
    let an = a;
    for (let i = 0; i < l; i++) {
      x += Math.cos(an);
      y += Math.sin(an);
      an += c;
      ray[(((Math.floor(y) % T) + T) % T) * T + (((Math.floor(x) % T) + T) % T)] = f * Math.min(1, i / 6, (l - i) / 6);
    }
  }
  const H = (x: number, y: number) => {
    const i = ((y + T) % T) * T + ((x + T) % T);
    return h[i] - ray[i] * 0.35;
  };
  for (let y = 0; y < T; y++)
    for (let x = 0; x < T; x++) {
      const i = y * T + x;
      const o = i * 4;
      const c = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));
      d[o] = c(0.5 + (H(x - 1, y) - H(x + 1, y)) * 1.1);
      d[o + 1] = c(0.5 + (H(x, y - 1) - H(x, y + 1)) * 1.1);
      d[o + 2] = c(0.18 + s[i] * 0.45 + (h[i] - 0.5) * 0.35 + ray[i] * 0.4);
      d[o + 3] = c((s[i] - 0.32) * 1.9);
    }
  const texture = new THREE.DataTexture(d, T, T, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}
export interface LightingInfo {
  y0: number;
  hv: number;
  ne: number;
  sky: Record<string, number>;
}
/** Reads a volume stored as an image: four blocks side by side, one storey per row, each with a margin where compression mixes neighbors. */
async function readVolume(url: string) {
  const im = await readImage(url).catch(() => null);
  if (!im) return null;
  const W = im.width;
  const H = im.height;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  context.drawImage(im, 0, 0);
  if ("close" in im) im.close();
  const s = context.getImageData(0, 0, W, H).data;
  const ne = VOLUME.storeys;
  const { gutter } = VOLUME;
  const cx = W / 4 - 2 * gutter;
  const cz = H / ne - 2 * gutter;
  const d = new Uint8Array(cx * cz * ne * 16);
  const s32 = new Uint32Array(s.buffer);
  const d32 = new Uint32Array(d.buffer);
  for (let k = 0; k < ne; k++)
    for (let j = 0; j < cz; j++)
      for (let b = 0; b < 4; b++) {
        const o = (k * (cz + 2 * gutter) + gutter + j) * W + b * (cx + 2 * gutter) + gutter;
        d32.set(s32.subarray(o, o + cx), ((b * ne + k) * cz + j) * cx);
      }
  const texture = new THREE.Data3DTexture(d, cx, cz, ne * 4);
  texture.format = THREE.RGBAFormat;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.wrapS = texture.wrapT = texture.wrapR = THREE.ClampToEdgeWrapping;
  texture.unpackAlignment = 4;
  texture.needsUpdate = true;
  return texture;
}

/** The part of the light that belongs to one district: the rectangle it covers, its volume for each time of day, its lamps. Same names as in the shaders. */
export class PlaceLight {
  readonly uniforms = {
    frame: { value: new THREE.Vector4(0, 0, 1, 1) },
    vol: { value: shared.vol.value },
    volP: { value: new THREE.Vector4(30, 60, 1, 0) },
    lamps: { value: null } as U<THREE.Texture | null>,
    lamD: { value: null } as U<THREE.Texture | null>,
    lamT: { value: new THREE.Vector2(1, 1) },
  };
  info: LightingInfo | null = null;
  private readonly volumes = new Map<TimeOfDay, Promise<THREE.Data3DTexture | null>>();
  private readonly ready = new Map<TimeOfDay, THREE.Data3DTexture>();
  /** Materials that two districts share, such as the paint of road signs: a twin for this one. */
  private readonly twins = new Map<THREE.Material, THREE.Material>();

  constructor(private readonly base: string) {}

  /** Loads the volume of a time of day; only once, even if asked again. */
  async load(m: TimeOfDay) {
    const underway = this.volumes.get(m) ?? readVolume(`${this.base}indirect-${m}.webp`);
    this.volumes.set(m, underway);
    const texture = await underway;
    if (texture) this.ready.set(m, texture);
    else this.volumes.delete(m); // a network failure does not rule out this time of day: it can be tried again
  }
  /** Plugs in the volume of a time of day, if it has arrived. */
  show(m: TimeOfDay) {
    const { vol, volP } = this.uniforms;
    const texture = this.ready.get(m);
    if (!texture || !this.info) {
      volP.value.w = 0;
      return;
    }
    vol.value = texture;
    volP.value.set(this.info.y0, this.info.hv, this.info.ne, this.info.sky[m] ?? 0.3);
  }
  /** What moves takes the light of the district where the player is. */
  follow() {
    const { frame, vol, volP, lamps, lamD, lamT } = this.uniforms;
    shared.frame.value.copy(frame.value);
    shared.vol.value = vol.value;
    shared.volP.value.copy(volP.value);
    shared.lamps.value = lamps.value;
    shared.lamD.value = lamD.value;
    shared.lamT.value.copy(lamT.value);
  }
  /** What does not move keeps the light of its own district, wherever the player goes. Call it once everything is in place, before the first image. */
  settle(root: THREE.Object3D) {
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.material) return;
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map((m) => this.own(m)) : this.own(mesh.material);
    });
  }
  private own(m: THREE.Material): THREE.Material {
    if (!m.userData.lit || m.userData.place === this) return m;
    const known = this.twins.get(m);
    if (known) return known;
    const mine = m.userData.place ? m.clone() : m;
    const build = m.onBeforeCompile;
    const key = m.customProgramCacheKey();
    mine.userData = { ...m.userData, place: this };
    mine.onBeforeCompile = (s, renderer) => {
      build.call(m, s, renderer);
      Object.assign(s.uniforms, this.uniforms);
    };
    mine.customProgramCacheKey = () => key;
    this.twins.set(m, mine);
    return mine;
  }
  /** Frees the memory of the graphics card. */
  /** Gives back the volumes of the other times of day. */
  keepOnly(m: TimeOfDay) {
    if (!this.ready.has(m)) return;
    for (const [other, texture] of this.ready) {
      if (other === m) continue;
      texture.dispose();
      this.ready.delete(other);
      this.volumes.delete(other);
    }
  }
  dispose() {
    for (const texture of this.ready.values()) texture.dispose();
    this.uniforms.lamps.value?.dispose();
    this.uniforms.lamD.value?.dispose();
    for (const m of this.twins.values()) m.dispose();
  }
}

// Sky reflections stop at the roof line: below it, a pane or a car body reflects the light of the street.
const C = THREE.ShaderChunk as Record<string, string>;
if (!C.envmap_physical_pars_fragment.includes("gHor"))
  C.envmap_physical_pars_fragment = `
      uniform samplerCube cubeL;
      uniform vec4 cubeP;
      uniform float groundC;
      float gS = 1., gHor = -9.;
      vec3 gB0 = vec3(0.), gB1 = vec3(0.);
      ${C.envmap_physical_pars_fragment.replace(
        /(vec3 getIBLRadiance[\s\S]*?)return envMapColor\.rgb \* envMapIntensity;/,
        `
        $1
        vec3 skyR = envMapColor.rgb * envMapIntensity;
        skyR = mix(skyR, vec3(dot(skyR, vec3(.3, .6, .1))), clamp(roughness * .8, 0., .7));
        float mr = .05 + roughness * .5;
        vec3 street = mix(gB0 * clamp(1. + 3. * dot(gB1, reflectVec), .25, 3.2), skyR,
                       max(smoothstep(gHor - mr, gHor + mr, reflectVec.y), step(gHor, -8.)));
        #ifdef AVEC_STREET
        float kC = cubeP.w * step(gHor, 2.) * (1. - smoothstep(.45, .8, roughness)) * (1. - smoothstep(26., 60., distance(vML, cubeP.xyz)));
        if (kC > .01) {
          vec3 dC = reflectVec;
          if (reflectVec.y < -.02) dC = normalize(vML + reflectVec * min(max(vML.y - groundC, .04) / -reflectVec.y, 45.) - cubeP.xyz);
          vec4 qC = textureLod(cubeL, dC, roughness * 7.);
          street = mix(street, qC.rgb + skyR * max(0., 1. - qC.a), kC);
        }
        #endif
        return street;
      `,
      )}
    `;

// Sun shadows: the edge softens with the distance between the obstacle and the surface, as outdoors. The grain changes at each frame and accumulation blends it.
const SHADOWS0 = C.shadowmap_pars_fragment.replaceAll(
  "interleavedGradientNoise( gl_FragCoord.xy )",
  "interleavedGradientNoise( gl_FragCoord.xy + noiseT )",
);
/** `skin`: extra offset in grazing light, for low-detail bodies whose facets would shade themselves. */
const shadows = (nb: number, search: boolean, fixed: number, skin = 0) =>
  `
      uniform float noiseT;
      #ifdef AVEC_ECL
      uniform float withPcss;
      uniform highp sampler2D shadowB;
      uniform mat4 shadowM[2];
      #endif
      ${SHADOWS0.replace(
        /vec4 shadowWorldPosition = vec4\( vSunShadowWorldPosition[\s\S]*?return shadow;/,
        `
          float vd = vSunShadowWorldPosition.w;
          int co = shadowIndex * SUN_LIGHT_CASCADES;
          vec4 c0 = sunShadowCascade[co], c1 = sunShadowCascade[co + 1];
          if (vd >= c1.y) return 1.;
          float ph = interleavedGradientNoise(gl_FragCoord.xy + noiseT), ph2 = fract(ph * 7.31 + .37);
          int i = vd < c0.y ? 0 : 1;
          if (i == 0 && vd > c0.z && ph2 < smoothstep(c0.z, c0.y, vd)) i = 1;
          mat4 M;
          float e;
          vec4 W;
          vec3 c;
          for (int a = 0; a < 2; a++) {
            M = i == 0 ? sunShadowMatrix[co] : sunShadowMatrix[co + 1];
            e = i == 0 ? 1. : 2.6;
            W = vec4(vSunShadowWorldPosition.xyz + vSunShadowWorldNormal * (sunLightShadow.shadowNormalBias * e${skin ? ` + ${skin.toFixed(3)} * (1. - .8 * abs(dot(normalize(vec3(M[0][2], M[1][2], M[2][2])), vSunShadowWorldNormal)))` : ""}), 1.);
            c = (M * W).xyz;
            if (c.x > float(i) * .5 + .001 && c.x < float(i) * .5 + .499 && c.y > .002 && c.y < .998) break;
            if (i == 1) return 1.;
            i = 1;
          }
          c.z += sunLightShadow.shadowBias;
          if (c.z > 1.) return 1.;
          vec2 k = vec2(length(vec3(M[0][0], M[1][0], M[2][0])), length(vec3(M[0][1], M[1][1], M[2][1]))),
               bo = vec2(float(i) * .5 + .0015, float(i) * .5 + .4985);
          float R = ${fixed.toFixed(3)} * e;
          ${
            search
              ? `
            #ifdef AVEC_ECL
            if (withPcss > .5) {
              mat4 Mo = i == 0 ? shadowM[0] : shadowM[1];
              vec3 b = (Mo * W).xyz;
              float kz = length(vec3(Mo[0][2], Mo[1][2], Mo[2][2])), s = 0., n = 0.;
              for (int j = 0; j < 6; j++) {
                vec2 q = b.xy + vogelDiskSample(j, 6, ph2 * PI2) * .36 * k;
                float d = textureLod(shadowB, vec2(clamp(q.x, bo.x, bo.y), q.y), 0.).r;
                if (d < b.z - .07 * kz) {
                  s += d;
                  n += 1.;
                }
              }
              if (n < .5) return mix(1., texture(shadowMap, c), sunLightShadow.shadowIntensity);
              R = clamp((b.z - s / n) / kz * .0092, R, .42);
            }
            #endif
          `
              : ""
          }
          float sh = 0.;
          for (int j = 0; j < ${nb}; j++) {
            vec2 q = c.xy + vogelDiskSample(j, ${nb}, ph * PI2) * R * k;
            sh += texture(shadowMap, vec3(clamp(q.x, bo.x, bo.y), q.y, c.z));
          }
          return mix(1., sh / ${nb.toFixed(1)}, sunLightShadow.shadowIntensity);
        `,
      )}
    `;
if (!C.shadowmap_pars_fragment.includes("withPcss")) C.shadowmap_pars_fragment = shadows(8, true, 0.013);
const HEAD = `
  #define AVEC_ECL
  varying vec3 vML;
  uniform float night, groundY, withOcc, skew, wet;
  uniform sampler2D lamps, occ, pass, grain;
  uniform highp sampler2D lamD;
  uniform vec2 lamT;
  uniform vec3 beamP, beamD;
  uniform float beamF;
  uniform highp sampler3D vol;
  uniform vec4 frame, volP;
  uniform vec3 skyE, sunE;
  uniform mat4 matOcc;
  float igR(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
  /** Screen reflection: follows the reflected ray in the previous frame. a: confidence. */
  vec4 refScreen(vec3 P, vec3 N, vec3 V, float ru, float br) {
    float z = -P.z, k = 1. - smoothstep(.26, .44, ru);
    if (k < .01 || z > 140.) return vec4(0.);
    float no = igR(gl_FragCoord.xy + br), a1 = igR(gl_FragCoord.yx + br * 1.7 + 11.) * 6.2831853,
          r1 = ru * ru * sqrt(no / (1.08 - no));
    vec3 T1 = normalize(cross(N, abs(N.y) < .9 ? vec3(0., 1., 0.) : vec3(1., 0., 0.))),
         N1 = normalize(N + (T1 * cos(a1) + cross(N, T1) * sin(a1)) * r1), R = reflect(-V, N1);
    if (dot(R, N) < .01) R = reflect(-V, N);
    vec3 A = P + N * (.015 + z * .0025);
    float L = 5. + z * 1.1;
    vec4 h0 = matOcc * vec4(A, 1.), h1 = matOcc * vec4(A + R * L, 1.);
    if (h1.w < .2) {
      L *= (h0.w - .2) / max(h0.w - h1.w, 1e-3);
      if (L < .25) return vec4(0.);
      h1 = matOcc * vec4(A + R * L, 1.);
    }
    no = igR(gl_FragCoord.xy + br + 29.);
    float av = 0., t = 0.;
    for (int i = 0; i < 18; i++) {
      t = (float(i) + no) / 18.;
      t *= t;
      vec4 h = mix(h0, h1, t);
      vec2 u = h.xy / h.w * .5 + .5;
      if (u.x < .002 || u.y < .002 || u.x > .998 || u.y > .998) return vec4(0.);
      float dz = h.w - textureLod(occ, u, 0.).g, ep = .25 + (t - av) * L * 1.3 + z * .01;
      if (dz > 0. && dz < ep) {
        float a = av, b = t;
        for (int j = 0; j < 4; j++) {
          float m = (a + b) * .5;
          vec4 q = mix(h0, h1, m);
          if (q.w > textureLod(occ, q.xy / q.w * .5 + .5, 0.).g)
            b = m;
          else
            a = m;
        }
        h = mix(h0, h1, b);
        u = h.xy / h.w * .5 + .5;
        vec2 bo = smoothstep(vec2(0.), vec2(.10), u) * smoothstep(vec2(0.), vec2(.10), 1. - u);
        return vec4(min(textureLod(pass, u, 0.).rgb, vec3(12.)), bo.x * bo.y * k);
      }
      av = t;
    }
    return vec4(0.);
  }
`;
/** Down in a car park, no sky and no sun: the light of the tubes, what the walls send back, and what daylight comes through the door. a: 1 inside. */
const INDOORS = `
  uniform vec4 roomO, roomA;
  uniform vec3 roomD;
  bool sheltered(vec3 p) {
    if (p.y > roomO.w + .03 || p.y < roomO.y - .5) return false;
    vec2 d = p.xz - roomO.xz;
    float u = dot(d, roomA.xy);
    return u > -.25 && u < roomA.z + .2 && abs(dot(d, vec2(-roomA.y, roomA.x))) < roomA.w + .2;
  }
  vec4 indoors(vec3 p, vec3 n) {
    if (!sheltered(p)) return vec4(0.);
    vec2 d = p.xz - roomO.xz;
    float u = dot(d, roomA.xy), w = dot(d, vec2(-roomA.y, roomA.x));
    float axis = w + roomD.x, front = w + roomD.z, corner = min(min(u, roomA.z - u), roomA.w - abs(w));
    vec3 nR = vec3(dot(n.xz, roomA.xy), n.y, dot(n.xz, vec2(-roomA.y, roomA.x)));
    float e = (.24 - .07 * n.y) * (.6 + .4 * smoothstep(-.1, 1.2, corner)), k = floor((u - ${TUBES.first.toFixed(2)}) / ${TUBES.step.toFixed(2)} + .5);
    for (int i = 0; i < 6; i++) {
      float uT = ${TUBES.first.toFixed(2)} + (k + float(i / 2 - 1)) * ${TUBES.step.toFixed(2)};
      if (uT < 0. || uT > roomA.z - .7) continue;
      vec3 v = vec3(uT - u, roomO.w - .05 - p.y, (i % 2 == 0 ? -${TUBES.w.toFixed(2)} : ${TUBES.w.toFixed(2)}) - axis);
      float d2 = dot(v, v) + .1;
      v /= sqrt(d2);
      e += max(dot(nR, v), 0.) * (.25 + .75 * max(v.y, 0.)) / (d2 + .5) * 1.25;
    }
    float day = roomD.y * (roomO.w - roomO.y) / (u * u + front * front * .6 + 1.6) * max(.12, .35 - .65 * nR.x);
    return vec4(vec3(1., 1.01, .93) * e + skyE * day * .8, smoothstep(-.12, .08, u));
  }
`;
/** Basis of all materials: indirect light, reflections bounded by the roofs, street lamps, occlusion. `fixed`: wall or ground, with their own overall normal. */
export function applyLighting<T extends THREE.Material>(
  m: T,
  o: {
    fixed?: "wall" | "ground";
    height?: number;
    mobile?: boolean /** Simplified light: two shadow reads instead of five, bounces without direction. */;
    foliage?: boolean;
    /** Large flat surface that also casts a shadow: its points are looked at this far in front of it, in meters, or a low sun would draw stripes on it. */
    flat?: number;
  } = {},
): T {
  if (m.userData.lit) return m;
  m.userData.lit = true;
  const before = m.onBeforeCompile;
  const h = o.height ?? 5;
  m.onBeforeCompile = (s, renderer) => {
    before?.call(m, s, renderer);
    shared.grain.value ??= grain();
    for (const k of [
      "night",
      "wet",
      "noiseT",
      "groundY",
      "withOcc",
      "lamps",
      "vol",
      "volP",
      "occ",
      "frame",
      "skyE",
      "sunE",
      "matOcc",
      "pass",
      "grain",
      "cubeL",
      "cubeP",
      "groundC",
      "shadowB",
      "shadowM",
      "withPcss",
      "skew",
      "lamD",
      "lamT",
      "beamP",
      "beamD",
      "beamF",
      "roomO",
      "roomA",
      "roomD",
    ] as const)
      s.uniforms[k] = shared[k];
    /** Walls, ground and trees never go down there. */
    const underground = !o.fixed && !o.foliage;
    const material = m as unknown as THREE.MeshPhysicalMaterial;
    const gra =
      o.fixed || o.foliage || !material.isMeshStandardMaterial
        ? 0
        : ((m.userData.grain as number | undefined) ??
          (m.userData.key || m.transparent || material.normalMap || material.roughness < 0.12 || material.clearcoat > 0 ? 0 : 0.4));
    const dirty = (m.userData.dirty as number | undefined) ?? 0;
    s.vertexShader = s.vertexShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vML;${gra ? " varying vec3 vMO, vNO, vOx, vOy, vOz;" : ""}`)
      .replace(
        "#include <project_vertex>",
        `
            #include <project_vertex>
            vec4 pML = vec4(transformed, 1.);
            #ifdef USE_INSTANCING
            pML = instanceMatrix * pML;
            #endif
            vML = (modelMatrix * pML).xyz;
            ${gra ? "\n vMO = position; vNO = normal; mat3 mOb = normalMatrix;\n#ifdef USE_INSTANCING\n mOb = mOb * mat3(instanceMatrix);\n#endif\n vOx = mOb[0]; vOy = mOb[1]; vOz = mOb[2];" : ""}
          `,
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>\n#define AVEC_STREET\n${HEAD}${underground ? INDOORS : ""}${gra ? " varying vec3 vMO, vNO, vOx, vOy, vOz;" : ""}`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        o.fixed
          ? `
            #include <emissivemap_fragment>${
              m.userData.key === "ground" || m.userData.key === "water" || String(m.userData.key).startsWith("paint")
                ? ""
                : `
              if (wet > .01) {
                float hU = wet * smoothstep(.45, .85, transformNormalByInverseViewMatrix(normal, viewMatrix).y);
                diffuseColor.rgb *= 1. - .40 * hU;
                roughnessFactor = mix(roughnessFactor, .16, .75 * hU);
              }
            `
            }
          `
          : `
            #include <emissivemap_fragment>
            ${
              o.foliage
                ? ""
                : `
              if (wet > .01 && !sheltered(vML)) {
                float hU = wet * smoothstep(.45, .85, transformNormalByInverseViewMatrix(normal, viewMatrix).y);
                diffuseColor.rgb *= 1. - .40 * hU;
                roughnessFactor = mix(roughnessFactor, .16, .75 * hU);
              }
            `
            }
            ${
              gra
                ? `
                  {
                    vec3 aO = pow(abs(normalize(vNO)), vec3(5.));
                    aO /= aO.x + aO.y + aO.z;
                    float tO = igR(gl_FragCoord.yx + 13.7 + noiseT), dO = length(fwidth(vMO));
                    int xO = tO < aO.x ? 0 : tO < aO.x + aO.y ? 1 : 2;
                    vec2 qO = xO == 0 ? vMO.zy : xO == 1 ? vMO.xz : vMO.xy;
                    float nO = log2(max(dO * 512. * 2.6, 1.)), fO = (1. - smoothstep(3., 6.5, nO)) * ${gra.toFixed(2)};
                    vec4 g1 = textureLod(grain, qO * 2.6, nO), g2 = textureLod(grain, qO * .43 + .31, max(nO - 2.6, 0.));
                    vec2 rO = (g1.xy + g2.xy * .6 - .8) * fO * .55;
                    normal = normalize(normal + (xO == 0   ? normalize(vOz) * rO.x + normalize(vOy) * rO.y
                                                 : xO == 1 ? normalize(vOx) * rO.x + normalize(vOz) * rO.y
                                                           : normalize(vOx) * rO.x + normalize(vOy) * rO.y));
                    float pO = smoothstep(.35, .95, g2.a) * .7 + ${dirty.toFixed(2)} * exp(-max(vMO.y, 0.) * 4.5);
                    pO *= ${Math.min(1, gra * 1.3).toFixed(2)};
                    roughnessFactor = clamp(roughnessFactor + (g2.b * .6 + g1.b * .4 - .5) * .34 * ${gra.toFixed(2)} + pO * .22, .04, 1.);
                    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * .72 + vec3(.022, .019, .015), pO * .55);
                  }
                `
                : ""
            }
            if (night > .01) {
              vec3 nL = transformNormalByInverseViewMatrix(normal, viewMatrix);
              totalEmissiveRadiance += diffuseColor.rgb * texture2D(lamps, (vML.xz - frame.xy) / frame.zw).rgb * night * .34 *
                                       (.55 + .45 * nL.y) * (1. - smoothstep(${(33 + h).toFixed(1)}, ${(33 + h * 2.6).toFixed(1)}, vML.y));
            }
          `,
      )
      .replace(
        "#include <lights_fragment_maps>",
        `
          vec3 nM = transformNormalByInverseViewMatrix(geometryNormal, viewMatrix), nGl = ${o.fixed ? "nMac" : "nM"}, pV = vML + nGl * vec3(${o.fixed ? "1.6, .9, 1.6" : "1., .5, 1."});
          vec3 eI;
          if (volP.w > 0.) {
            vec3 uV =
                vec3((pV.xz - frame.xy) / frame.zw, clamp(sqrt(max(0., (pV.y - volP.x) / volP.y)), .5 / volP.z, 1. - .5 / volP.z) * .25);
            vec3 a0 = texture(vol, uV).rgb, b0 = texture(vol, uV + vec3(0., 0., .5)).rgb, ${o.foliage ? "a1 = vec3(0., .34, 0.), b1 = vec3(0., -.12, 0.)" : "a1 = texture(vol, uV + vec3(0., 0., .25)).rgb * 2. - 1.004, b1 = texture(vol, uV + vec3(0., 0., .75)).rgb * 2. - 1.004"};
            a0 *= a0 * ${VOLUME.maxSky.toFixed(2)};
            a0 = mix(a0, vec3(dot(a0, vec3(.3, .6, .1))), .22);
            b0 *= b0 * ${VOLUME.maxBounce.toFixed(2)};
            gS = clamp(dot(a0, vec3(.3, .6, .1)) / volP.w, 0., 1.);
            gB0 = b0;
            gB1 = b1;
            eI = PI * (a0 * max(.06, 1. + 2. * dot(a1, nM)) + b0 * max(.06, 1. + 2. * dot(b1, nM)));
            // No night is black in a city: the clouds and the fronts around send its own light back.
            eI += ${GLOW} * night * (.4 + .6 * gS) * (.8 + .2 * nM.y);
          } else {
            gS = .75;
            gB0 = sunE * .04;
            eI = skyE * (1. + nM.y * .5) + sunE * .1;
          }
          gHor = clamp((1. - gS) * .62 - .04, -.05, .6);
          ${
            underground
              ? `
            vec4 iR = indoors(vML, nM);
            if (iR.a > 0.) {
              reflectedLight.directDiffuse *= 1. - iR.a;
              reflectedLight.directSpecular *= 1. - iR.a;
              eI = mix(eI, iR.rgb, iR.a);
              gB0 = mix(gB0, iR.rgb * .16, iR.a);
              gB1 *= 1. - iR.a;
              gS *= 1. - iR.a;
              gHor = mix(gHor, 9., iR.a);
            }
          `
              : ""
          }
          if (beamF > 0.) {
            vec3 dP = beamP - vML;
            float d2 = dot(dP, dP), dN = sqrt(d2), ca = -dot(dP, beamD) / dN, co = smoothstep(.86, .985, ca);
            if (co > 0. && dN < 34.) {
              IncidentLight lP;
              lP.color = vec3(1., .93, .80) * (beamF * co * co * (1. - smoothstep(18., 34., dN)) / (d2 + 1.));
              lP.direction = normalize((viewMatrix * vec4(dP, 0.)).xyz);
              lP.visible = true;
              RE_Direct(lP, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
            }
          }
          if (night > .3) {
            vec2 uG = (vML.xz - frame.xy) / frame.zw;
            if (uG.x > 0. && uG.y > 0. && uG.x < 1. && uG.y < 1.) {
              vec4 lG = texelFetch(lamD, ivec2(uG * lamT) + ivec2(0, 2), 0);
              for (int i = 0; i < 4; i++) {
                int id = int(lG[i] + .5) - 1;
                if (id < 0) break;
                vec4 lA = texelFetch(lamD, ivec2(id, 0), 0), lB = texelFetch(lamD, ivec2(id, 1), 0);
                vec3 dL = lA.xyz - vML;
                float d2 = dot(dL, dL), dN = sqrt(d2), at = clamp(1. - d2 * d2 / (lA.w * lA.w * lA.w * lA.w), 0., 1.);
                IncidentLight lL;
                lL.color = lB.rgb * (at * at / (d2 + .25) * night * mix(1., smoothstep(.04, .62, dL.y / dN), lB.w));
                lL.direction = normalize((viewMatrix * vec4(dL, 0.)).xyz);
                lL.visible = true;
                RE_Direct(lL, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
              }
            }
          }
          #include <lights_fragment_maps>
          irradiance = eI;
          ${
            fineness.lite || o.foliage
              ? ""
              : `
                if (withOcc > .5) {
                  vec4 reF = refScreen(-vViewPosition, geometryNormal, geometryViewDir, material.roughness, noiseT);
                  radiance = mix(radiance, reF.rgb, reF.a);
                #ifdef USE_CLEARCOAT
                  vec4 reC = refScreen(-vViewPosition, geometryClearcoatNormal, geometryViewDir, material.clearcoatRoughness, noiseT + 3.7);
                  clearcoatRadiance = mix(clearcoatRadiance, reC.rgb, reC.a);
                #endif
                }
              `
          }
        `,
      )
      .replace(
        "#include <aomap_fragment>",
        `
          #include <aomap_fragment>
          {
            float o1 = 1., o2 = 1.;
            if (withOcc > .5) {
              vec4 pO = matOcc * vec4(-vViewPosition, 1.);
              vec2 uO = pO.xy / pO.w * .5 + .5;
              if (uO.x > 0. && uO.y > 0. && uO.x < 1. && uO.y < 1.) {
                vec3 tO = texture2D(occ, uO).rgb;
                float eO = .05 * pO.w + .15;
                if (abs(tO.g - pO.w) < eO) {
                  o1 = tO.r;
                  o2 = tO.b;
                } else {
                  float wO = 0., s1 = 0., s2 = 0.;
                  vec2 rO = vec2(.012, .016) * clamp(3. / pO.w, .25, 1.5);
                  for (int i = 0; i < 6; i++) {
                    float a = float(i) * 1.0472 + igR(gl_FragCoord.xy + noiseT) * 6.283;
                    vec3 q = texture2D(occ, uO + vec2(cos(a), sin(a)) * rO * (i % 2 == 0 ? 1. : 2.2)).rgb;
                    if (abs(q.g - pO.w) < eO * 1.6) {
                      s1 += q.r;
                      s2 += q.b;
                      wO++;
                    }
                  }
                  if (wO > .5) {
                    o1 = s1 / wO;
                    o2 = s2 / wO;
                  } else {
                    o1 = .8;
                  }
                }
              }
            }
            reflectedLight.indirectDiffuse *= o1;
            float smoothedO = smoothstep(.04, .5, material.roughness);
            reflectedLight.indirectSpecular *= mix(1., o1, .2 + .6 * smoothedO) * mix(1., gS, .35 * smoothedO);
            ${
              m.userData.key === "people"
                ? `
              {
                float rasO = 1. - clamp(dot(geometryNormal, geometryViewDir), 0., 1.);
                reflectedLight.indirectSpecular += getIBLRadiance(geometryViewDir, geometryNormal, .8) * rasO * rasO * rasO * .34 * o1;
              }
            `
                : ""
            } o2 = mix(o2, 1., night);
            reflectedLight.directDiffuse *= (.8 + .2 * o1) * o2;
            // The sun in a window is thousands of times brighter than the street: captured as it is, a few such dots would light every leaf around.
            reflectedLight.directSpecular = min(reflectedLight.directSpecular * o2, vec3(cubeP.w < .5 ? 6. : 80.));
          }
        `,
      );
    if (!o.foliage)
      for (const [k, u] of [
        ["map_fragment", "map, vMapUv"],
        ["normal_fragment_maps", "normalMap, vNormalMapUv"],
        ["roughnessmap_fragment", "roughnessMap, vRoughnessMapUv"],
      ])
        s.fragmentShader = s.fragmentShader.replace(`#include <${k}>`, C[k].replaceAll(`texture2D( ${u} )`, `texture2D( ${u}, skew )`));
    const skin = o.flat ?? (m.userData.key === "people" && !fineness.lite ? 0.045 : 0);
    if (skin && !fineness.lite) s.fragmentShader = s.fragmentShader.replace("#include <shadowmap_pars_fragment>", shadows(8, true, 0.013, skin));
    if (o.foliage || fineness.lite)
      s.fragmentShader = s.fragmentShader.replace(
        "#include <shadowmap_pars_fragment>",
        shadows(o.foliage ? 3 : 5, false, o.foliage ? 0.05 : 0.03, skin),
      );
    if (o.mobile)
      s.fragmentShader = s.fragmentShader.replace("#include <dithering_fragment>", "#include <dithering_fragment>\n gl_FragColor.a = 0.;");
  };
  if (m.userData.vanishes) {
    const lit = m.onBeforeCompile;
    m.onBeforeCompile = (s, renderer) => {
      lit.call(m, s, renderer);
      s.uniforms.going = m.userData.going ?? { value: 0 };
      s.fragmentShader = `uniform float going;\n${s.fragmentShader}`.replace(
        "#include <clipping_planes_fragment>",
        `${dissolve(fineness.lite)}\n#include <clipping_planes_fragment>`,
      );
    };
  }
  const key = `${m.userData.vanishes ? "v" : ""}${m.userData.grain ?? ""}s${m.userData.dirty ?? ""}${o.fixed ?? ""}${h}${o.mobile ? "m" : ""}${o.foliage ? "f" : ""}${m.userData.key ?? ""}`;
  m.customProgramCacheKey = () => key;
  return m;
}
