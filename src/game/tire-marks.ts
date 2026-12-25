import * as THREE from "three";
import { shared } from "../rendering/lighting.ts";
import type { Driver } from "./car-driving.ts";

const SEGMENTS = 360;
const PUFFS = 48;
const WIDTH = 0.21;
/** Shortest stretch of a mark, in meters. */
const STRIDE = 0.35;

/** Blends the color over the street and leaves the mark of moving objects as it is. */
const OVER = {
  transparent: true,
  depthWrite: false,
  blending: THREE.CustomBlending,
  blendSrc: THREE.SrcAlphaFactor,
  blendDst: THREE.OneMinusSrcAlphaFactor,
  blendSrcAlpha: THREE.ZeroFactor,
  blendDstAlpha: THREE.OneFactor,
} as const;

interface Wheel {
  front: boolean;
  side: number;
  last: THREE.Vector3 | null;
}

/** What tires leave when they slip: black marks on the road, and smoke. Old marks give way to new ones. */
export class TireMarks {
  readonly group = new THREE.Group();
  private readonly marks: THREE.Mesh;
  private readonly smoke: THREE.Points;
  private readonly wheels: Wheel[];
  private readonly life = new Float32Array(PUFFS);
  private readonly rise = Array.from({ length: PUFFS }, () => new THREE.Vector3());
  private segment = 0;
  private puff = 0;
  private lag = 0;

  constructor(
    private readonly axles: () => { front: number; rear: number; track: number },
    private readonly ground: (x: number, z: number) => number,
  ) {
    this.wheels = [true, false].flatMap((front) => [-1, 1].map((side) => ({ front, side, last: null })));

    const strip = new THREE.BufferGeometry();
    strip.setAttribute("position", new THREE.BufferAttribute(new Float32Array(SEGMENTS * 12), 3).setUsage(THREE.DynamicDrawUsage));
    strip.setAttribute("dark", new THREE.BufferAttribute(new Float32Array(SEGMENTS * 4), 1).setUsage(THREE.DynamicDrawUsage));
    strip.setIndex(Array.from({ length: SEGMENTS }, (_, k) => [0, 1, 2, 2, 1, 3].map((i) => k * 4 + i)).flat());
    const rubber = new THREE.ShaderMaterial({
      ...OVER,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
      vertexShader:
        "attribute float dark; varying float vDark; void main() { vDark = dark; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
      fragmentShader: "varying float vDark; void main() { gl_FragColor = vec4(vec3(.012), vDark * .62); }",
    });
    this.marks = new THREE.Mesh(strip, rubber);

    const cloud = new THREE.BufferGeometry();
    cloud.setAttribute("position", new THREE.BufferAttribute(new Float32Array(PUFFS * 3), 3).setUsage(THREE.DynamicDrawUsage));
    cloud.setAttribute("age", new THREE.BufferAttribute(new Float32Array(PUFFS).fill(1), 1).setUsage(THREE.DynamicDrawUsage));
    const steam = new THREE.ShaderMaterial({
      ...OVER,
      uniforms: { night: shared.night, wide: { value: 900 } },
      vertexShader: `
        attribute float age;
        uniform float wide;
        varying float vAge, vSeed;
        void main() {
          vAge = age;
          vSeed = fract(position.x * 3.7 + position.z * 5.3);
          // The puff rests on the ground instead of being cut by it.
          vec4 p = modelViewMatrix * vec4(position + vec3(0., .1 + .75 * age, 0.), 1.);
          gl_Position = projectionMatrix * p;
          gl_PointSize = age < 1. ? min(420., wide * (.5 + 2.1 * age) / max(.5, -p.z)) : 0.;
        }
      `,
      fragmentShader: `
        uniform float night;
        varying float vAge, vSeed;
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
          float soft = smoothstep(1., .15, r + (curls - .5) * .9) * (1. - vAge) * (1. - vAge);
          // Lit from above: the top of each puff is brighter.
          vec3 day = mix(vec3(.72), vec3(.42, .43, .45), smoothstep(.2, .9, gl_PointCoord.y + (curls - .5) * .5));
          gl_FragColor = vec4(mix(day, vec3(.05, .047, .044), night), soft * .3);
        }
      `,
    });
    this.smoke = new THREE.Points(cloud, steam);
    for (const o of [this.marks, this.smoke]) o.frustumCulled = false;
    this.group.add(this.marks, this.smoke);
    this.group.name = "tire-marks";
  }

  /** `d`: the car, or null when nobody drives it. */
  animate(d: Driver | null, dt: number) {
    if (d) this.follow(d, dt);
    else for (const w of this.wheels) w.last = null;
    const { position, age } = this.smoke.geometry.attributes as Record<string, THREE.BufferAttribute>;
    let alive = false;
    for (let k = 0; k < PUFFS; k++) {
      if (this.life[k] >= 1) continue;
      alive = true;
      this.life[k] = Math.min(1, this.life[k] + dt / 1.5);
      const { x, y, z } = this.rise[k];
      position.setXYZ(k, position.getX(k) + x * dt, position.getY(k) + y * dt, position.getZ(k) + z * dt);
      age.setX(k, this.life[k]);
    }
    this.smoke.visible = alive;
    if (alive) position.needsUpdate = age.needsUpdate = true;
  }

  private follow(d: Driver, dt: number) {
    const [cx, cz] = [Math.cos(d.heading), Math.sin(d.heading)];
    this.lag += dt;
    const breathe = this.lag > 0.045;
    if (breathe) this.lag = 0;
    const { front, rear, track } = this.axles();
    for (const w of this.wheels) {
      const slip = d.slip[w.front ? 0 : 1];
      const [ahead, aside] = [w.front ? front : rear, w.side * track];
      const [x, z] = [d.x + cx * ahead - cz * aside, d.z + cz * ahead + cx * aside];
      if (slip < 0.12) {
        w.last = null;
        continue;
      }
      const here = new THREE.Vector3(x, this.ground(x, z) + 0.012, z);
      if (!w.last) w.last = here;
      else if (w.last.distanceTo(here) > STRIDE) {
        this.stretch(w.last, here, slip);
        w.last = here;
      }
      if (breathe && slip > 0.55 && !w.front) this.exhale(here, d);
    }
  }

  private stretch(a: THREE.Vector3, b: THREE.Vector3, slip: number) {
    const { position, dark } = this.marks.geometry.attributes as Record<string, THREE.BufferAttribute>;
    const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const [nx, nz] = [(-(b.z - a.z) / l) * (WIDTH / 2), ((b.x - a.x) / l) * (WIDTH / 2)];
    const at = this.segment * 4;
    [a, a, b, b].forEach((p, i) => {
      const side = i % 2 ? -1 : 1;
      position.setXYZ(at + i, p.x + nx * side, p.y, p.z + nz * side);
      dark.setX(at + i, Math.min(1, slip));
    });
    this.segment = (this.segment + 1) % SEGMENTS;
    position.needsUpdate = dark.needsUpdate = true;
  }

  private exhale({ x, y, z }: THREE.Vector3, d: Driver) {
    const k = this.puff;
    this.puff = (k + 1) % PUFFS;
    this.life[k] = 0;
    this.smoke.geometry.attributes.position.setXYZ(k, x, y + 0.2, z);
    this.rise[k].set(
      Math.cos(d.heading) * d.v * 0.12 + (Math.random() - 0.5) * 0.8,
      0.5 + Math.random() * 0.5,
      Math.sin(d.heading) * d.v * 0.12 + (Math.random() - 0.5) * 0.8,
    );
  }
}
