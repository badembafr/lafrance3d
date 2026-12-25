import * as THREE from "three";

/** Halo of a source in damp air and in the lens: a very bright point, a glow that fades quickly, a wide veil under the rain. Drawn as added light, hidden by what passes in front. */
export interface Source {
  x: number;
  y: number;
  z: number /** Radius of the glow, in meters. */;
  r: number;
  c: [number, number, number] /** Lit direction: the source only shines when seen from that side. */;
  dx?: number;
  dy?: number;
  dz?: number;
}
export class Glints {
  readonly mesh: THREE.Mesh;
  private g = new THREE.InstancedBufferGeometry();
  private a: THREE.InstancedBufferAttribute[];
  private u = { force: { value: 0 }, veil: { value: 0 } };
  private n = 0;
  constructor(private max = 160) {
    this.g.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    this.g.setIndex([0, 1, 2, 0, 2, 3]);
    this.a = ["src", "tint", "direction"].map((k) => {
      const attr = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4);
      attr.setUsage(THREE.DynamicDrawUsage);
      this.g.setAttribute(k, attr);
      return attr;
    });
    this.g.instanceCount = 0;
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: this.u,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
      vertexShader: `
        attribute vec4 src, tint, direction;
        varying vec2 vQ;
        varying vec3 vC;
        varying float vK;
        void main() {
          vec4 c = viewMatrix * vec4(src.xyz, 1.);
          float d = max(-c.z, .1), s = src.w * (1. + d * .035);
          vec3 v = normalize(cameraPosition - src.xyz);
          float f = dot(direction.xyz, direction.xyz) > .1 ? smoothstep(-.10, .55, dot(v, normalize(direction.xyz))) : 1.;
          vQ = position.xy;
          vC = tint.rgb * f / (1. + d * d * .00012);
          vK = src.w / s;
          c.xyz += normalize(-c.xyz) * min(.35, d * .1);
          c.xy += position.xy * s;
          gl_Position = f < .004 ? vec4(2., 2., 2., 1.) : projectionMatrix * c;
        }
      `,
      fragmentShader: `
        uniform float force, veil;
        varying vec2 vQ;
        varying vec3 vC;
        varying float vK;
        void main() {
          float r = length(vQ);
          if (r > 1.) discard;
          float b = 1. - r;
          b *= b;
          float k = exp(-r * r * 260.) * 2.2 + exp(-r * 17.) * .32 + exp(-r * 5.2) * .030 * b + b * b * .010 * veil;
          gl_FragColor = vec4(vC * k * force, 0.);
        }
      `,
    });
    this.mesh = new THREE.Mesh(this.g, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 30;
    this.mesh.name = "glints";
  }
  /** `night` from 0 to 1, `rain` from 0 to 1. */
  configure(night: number, rain: number) {
    this.u.force.value = night;
    this.u.veil.value = 0.4 + 0.6 * rain;
  }
  empty() {
    this.n = 0;
  }
  add(s: Source) {
    if (this.n >= this.max) return;
    const k = this.n++ * 4;
    const [p, c, d] = this.a.map((attr) => attr.array as Float32Array);
    p[k] = s.x;
    p[k + 1] = s.y;
    p[k + 2] = s.z;
    p[k + 3] = s.r;
    c[k] = s.c[0];
    c[k + 1] = s.c[1];
    c[k + 2] = s.c[2];
    d[k] = s.dx ?? 0;
    d[k + 1] = s.dy ?? 0;
    d[k + 2] = s.dz ?? 0;
  }
  push() {
    this.g.instanceCount = this.n;
    this.mesh.visible = this.n > 0 && this.u.force.value > 0.01;
    for (const attr of this.a) {
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, this.n * 4);
      attr.needsUpdate = true;
    }
  }
}
