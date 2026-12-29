import * as THREE from "three";
import { type Cloud, type Clouds, OVER } from "../world/life/clouds.ts";
import type { Driver } from "./car-driving.ts";

const SEGMENTS = 360;
const WIDTH = 0.21;
/** Shortest stretch of a mark, in meters. */
const STRIDE = 0.35;

interface Wheel {
  front: boolean;
  side: number;
  last: THREE.Vector3 | null;
}

/** What tires leave when they slip: black marks and smoke on the road, dust on a lawn. Old marks give way to new ones. */
export class TireMarks {
  readonly group = new THREE.Group();
  private readonly marks: THREE.Mesh;
  private readonly wheels: Wheel[];
  private segment = 0;
  private lag = 0;

  constructor(
    private readonly axles: () => { front: number; rear: number; track: number },
    private readonly ground: (x: number, z: number) => number,
    private readonly clouds: Clouds,
    /** Above 0: grass or soil, that tires tear up instead of leaving rubber on it. */
    private readonly soft: (x: number, z: number) => number,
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

    this.marks.frustumCulled = false;
    this.group.add(this.marks);
    this.group.name = "tire-marks";
  }

  /** `d`: the car, or null when nobody drives it. */
  animate(d: Driver | null, dt: number) {
    if (d) this.follow(d, dt);
    else for (const w of this.wheels) w.last = null;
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
      if (breathe && slip > 0.55 && !w.front) this.exhale(this.soft(x, z) > 0.5 ? "soil" : "rubber", here, d);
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

  private exhale(kind: Cloud, { x, y, z }: THREE.Vector3, d: Driver) {
    this.clouds.puff(kind, x, y + 0.2, z, 1, Math.cos(d.heading) * d.v * 0.12, 0.3, Math.sin(d.heading) * d.v * 0.12);
  }
}
