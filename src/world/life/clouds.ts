import * as THREE from "three";
import { shared } from "../../rendering/lighting.ts";
import { VOLUME } from "../../rendering/times-of-day.ts";

const PUFFS = 120;
/** Own color, width when it starts and when it is gone, height gained on the way, in meters; seconds it lasts, and how much it hides. */
const KINDS = {
  rubber: { color: [0.72, 0.72, 0.72], from: 0.5, to: 2.6, rises: 0.75, lasts: 1.5, thick: 0.3 },
  motor: { color: [0.24, 0.24, 0.25], from: 0.45, to: 1.9, rises: 1.7, lasts: 2.4, thick: 0.5 },
  dust: { color: [0.74, 0.65, 0.53], from: 0.35, to: 2.3, rises: 0.4, lasts: 1.4, thick: 0.42 },
  plaster: { color: [0.86, 0.83, 0.77], from: 0.4, to: 2.8, rises: 0.5, lasts: 1.8, thick: 0.5 },
  soil: { color: [0.44, 0.35, 0.24], from: 0.25, to: 1.5, rises: 0.3, lasts: 0.9, thick: 0.4 },
} as const;
export type Cloud = keyof typeof KINDS;

const { night, vol, volP, frame, lamps, skyE, sunE } = shared;
const light = { night, vol, volP, frame, lamps, skyE, sunE };

/** Blends the color over the street and leaves the mark of moving objects as it is. */
export const OVER = {
  transparent: true,
  depthWrite: false,
  blending: THREE.CustomBlending,
  blendSrc: THREE.SrcAlphaFactor,
  blendDst: THREE.OneMinusSrcAlphaFactor,
  blendSrcAlpha: THREE.ZeroFactor,
  blendDstAlpha: THREE.OneFactor,
} as const;

/** Smoke of the tires and of a hurt motor, dust of a blow: soft puffs that curl, rise and thin out. One draw call for all of them, none when the air is clear. */
export class Clouds {
  readonly points: THREE.Points;
  private readonly puffs = Array.from({ length: PUFFS }, () => ({ speed: new THREE.Vector3(), age: 1, lasts: 1 }));
  private next = 0;

  constructor() {
    const g = new THREE.BufferGeometry();
    for (const [name, size] of [
      ["position", 3],
      ["color", 3],
      ["life", 1],
      ["shape", 4],
    ] as const)
      g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(PUFFS * size), size).setUsage(THREE.DynamicDrawUsage));
    (g.attributes.life.array as Float32Array).fill(1);
    const material = new THREE.ShaderMaterial({
      ...OVER,
      uniforms: { ...light, wide: { value: 900 } },
      vertexShader: `
        attribute vec3 color;
        attribute float life;
        attribute vec4 shape;
        uniform float wide, night;
        uniform sampler3D vol;
        uniform sampler2D lamps;
        uniform vec4 volP, frame;
        uniform vec3 skyE, sunE;
        varying float vAge, vSeed, vThick;
        varying vec3 vColor;
        /** Light of that place at that hour: the sky and the walls around, the sun where the sky is open, the lamps at night. */
        vec3 lit(vec3 p) {
          vec2 u = (p.xz - frame.xy) / frame.zw;
          vec3 around = skyE * .4;
          float open = 1.;
          if (volP.w > 0.) {
            vec3 q = vec3(u, clamp(sqrt(max(0., (p.y - volP.x) / volP.y)), .5 / volP.z, 1. - .5 / volP.z) * .25);
            vec3 sky = textureLod(vol, q, 0.).rgb, walls = textureLod(vol, q + vec3(0., 0., .5), 0.).rgb;
            sky *= sky * ${VOLUME.maxSky.toFixed(2)};
            open = clamp(dot(sky, vec3(.3, .6, .1)) / volP.w, 0., 1.);
            around = sky * (1. - .45 * night) + walls * walls * ${VOLUME.maxBounce.toFixed(2)};
          }
          return around + sunE * .12 * open * open + textureLod(lamps, u, 0.).rgb * night * .34;
        }
        void main() {
          vAge = life;
          vColor = color * lit(position + vec3(0., 1., 0.));
          vThick = shape.w;
          vSeed = fract(position.x * 3.7 + position.z * 5.3);
          float size = mix(shape.x, shape.y, sqrt(life));
          // A puff rests on the ground instead of being cut by it.
          vec4 p = modelViewMatrix * vec4(position + vec3(0., shape.x * .2 + shape.z * life, 0.), 1.);
          gl_Position = projectionMatrix * p;
          gl_PointSize = life < 1. ? min(420., wide * size / max(.5, -p.z)) : 0.;
        }
      `,
      fragmentShader: `
        varying float vAge, vSeed, vThick;
        varying vec3 vColor;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
        float cloud(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3. - 2. * f);
          return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + 1.), f.x), f.y);
        }
        void main() {
          vec2 q = gl_PointCoord - .5;
          float r = length(q) * 2.;
          vec2 p = q * (3.2 - vAge) + vSeed * 40. + vec2(0., vAge * 1.4);
          float curls = cloud(p) * .55 + cloud(p * 2.3) * .3 + cloud(p * 4.7) * .15;
          float soft = smoothstep(1., .15, r + (curls - .5) * .9) * smoothstep(1., .75, r) * (1. - vAge) * (1. - vAge) * min(1., vAge * 14.);
          // Lit from above: the top of each puff is brighter.
          gl_FragColor = vec4(vColor * mix(1.1, .6, smoothstep(.2, .9, gl_PointCoord.y + (curls - .5) * .5)), soft * vThick);
        }
      `,
    });
    this.points = new THREE.Points(g, material);
    this.points.name = "clouds";
    this.points.frustumCulled = false;
    this.points.visible = false;
  }

  /** `strength`, from 0 to 1, widens and thickens it; `vx`, `vy`, `vz` in m/s. */
  puff(kind: Cloud, x: number, y: number, z: number, strength = 1, vx = 0, vy = 0, vz = 0) {
    const { color, from, to, rises, lasts, thick } = KINDS[kind];
    // Rain keeps the dust on the ground.
    if (kind !== "rubber" && kind !== "motor") strength *= 1 - 0.75 * shared.wet.value;
    const k = this.next++ % PUFFS;
    const p = this.puffs[k];
    const a = this.points.geometry.attributes as Record<string, THREE.BufferAttribute>;
    const s = 0.55 + 0.45 * strength;
    a.position.setXYZ(k, x, y, z);
    a.color.setXYZ(k, color[0], color[1], color[2]);
    a.shape.setXYZW(k, from * s, to * s, rises, thick * s);
    a.color.needsUpdate = a.shape.needsUpdate = true;
    p.speed.set(vx + (Math.random() - 0.5) * 0.7, vy, vz + (Math.random() - 0.5) * 0.7);
    p.lasts = lasts * (0.8 + Math.random() * 0.4);
    p.age = 0;
    this.points.visible = true;
  }

  animate(dt: number) {
    if (!this.points.visible) return;
    const { position, life } = this.points.geometry.attributes as Record<string, THREE.BufferAttribute>;
    let alive = false;
    this.puffs.forEach((p, k) => {
      if (p.age >= 1) return;
      p.age = Math.min(1, p.age + dt / p.lasts);
      if (p.age < 1) alive = true;
      position.setXYZ(k, position.getX(k) + p.speed.x * dt, position.getY(k) + p.speed.y * dt, position.getZ(k) + p.speed.z * dt);
      p.speed.multiplyScalar(Math.exp(-dt * 1.6));
      life.setX(k, p.age);
    });
    position.needsUpdate = life.needsUpdate = true;
    this.points.visible = alive;
  }
}
