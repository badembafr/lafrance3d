import * as THREE from "three";
import { applyLighting } from "../../../rendering/atmosphere.ts";
import { rand } from "../../../shared/random.ts";
import type { Blow } from "./dents.ts";

/** Weakest blow that cracks a window; how far the cracks run, for a light blow and for the worst one, in meters. */
const CRACKS = { from: 0.2, near: 0.32, far: 1.1, most: 3 };
/** Windows are at this height, more or less, in meters; and never lower than this share of the car: the glass of a headlight is not one. */
const PANE = 1.1;
const LOWEST = 0.68;

/** Cracks of the windows, drawn by their material: rays that leave from the blow, and broken rings between them. */
const GLSL = /* glsl */ `
  float chance(float n) { return fract(sin(n) * 43758.5453); }
  /** How cracked the window is here, from 0 to 1. */
  float crackAt(vec3 place) {
    vec3 facing = abs(normalize(cross(dFdx(place), dFdy(place))));
    float most = 0.;
    for (int i = 0; i < ${CRACKS.most}; i++) {
      vec4 blow = cracks[i];
      vec3 d = place - blow.xyz;
      // Along the pane: a side window is upright, a windscreen leans.
      vec2 q = facing.z > .75 ? d.xy : vec2(d.z, length(d.xy) * sign(d.y));
      float r = length(q);
      if (r >= blow.w) continue;
      // A crack thinner than a pixel is paler, not wider.
      float pale = min(1., .0035 / fwidth(r));
      float seed = dot(blow.xyz, vec3(12.9, 78.2, 37.7));
      float thin = .0011 + .7 * fwidth(r);
      float ray = atan(q.y, q.x) / 6.28318 * 17. + .13 * sin(r * 38. + seed) + .08 * sin(r * 91. + seed * 3.);
      float id = floor(ray);
      float off = abs(fract(ray) - .5 - .35 * (chance(id + seed) - .5)) / 17. * 6.28318 * r;
      float reach = blow.w * (.3 + .7 * chance(id + seed + 7.));
      most = max(most, pale * step(r, reach) * (1. - smoothstep(thin * .4, thin, off)));
      float ring = r * (1. + .3 * chance(id * 1.7 + seed)) / .062;
      float gone = step(.5, chance(floor(ring) * 5.3 + id + seed));
      most = max(most, pale * gone * step(r, blow.w * .5) * (1. - smoothstep(thin * .4, thin, abs(fract(ring) - .5) * .062)));
      most = max(most, .85 * smoothstep(.045, .01, r));
    }
    return most;
  }
`;

/** What blows have done to the windows of a car. */
export class Cracks {
  /** Place of each blow on the glass, and how far its cracks run. */
  private readonly blows = Array.from({ length: CRACKS.most }, () => new THREE.Vector4());
  private count = 0;
  get any() {
    return this.count > 0;
  }

  /** The closest pane takes the blow. */
  hit({ x, z, hard }: Blow, panes: THREE.BufferGeometry[], height: number) {
    if (hard < CRACKS.from) return;
    const at = new THREE.Vector3();
    const p = new THREE.Vector3();
    let near = Number.POSITIVE_INFINITY;
    for (const { attributes } of panes)
      for (let i = 0; i < (attributes.position?.count ?? 0); i++) {
        p.fromBufferAttribute(attributes.position, i);
        if (p.y < LOWEST * height) continue;
        const d = (p.x - x) ** 2 + (p.z - z) ** 2 + (p.y - PANE) ** 2;
        if (d < near) [near] = [d, at.copy(p)];
      }
    if (near === Number.POSITIVE_INFINITY) return;
    const random = rand(Math.round(Math.abs(x * 71 + z * 193) * 10) + this.count + 1);
    // Not on the very edge of the pane, and never twice at the same point.
    at.z *= 0.45 + 0.4 * random();
    at.y = Math.min(at.y, PANE + 0.1 * random());
    const reach = CRACKS.near + (CRACKS.far - CRACKS.near) * hard;
    this.blows[this.count++ % CRACKS.most].set(at.x, at.y, at.z, reach);
  }
  repair() {
    for (const blow of this.blows) blow.w = 0;
    this.count = 0;
  }

  /** Draws them on a transparent material. `alone`: seen from the seat, nothing of the glass shows but its cracks. */
  on(material: THREE.MeshPhysicalMaterial, alone = false) {
    const { blows } = this;
    material.userData.key = `cracked-${alone}`;
    material.side = alone ? THREE.BackSide : material.side;
    material.onBeforeCompile = (s) => {
      s.uniforms.cracks = { value: blows };
      s.vertexShader = s.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vPane;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvPane = position;");
      s.fragmentShader = s.fragmentShader
        .replace("#include <common>", `#include <common>\nvarying vec3 vPane;\nuniform vec4 cracks[${CRACKS.most}];\n${GLSL}`)
        .replace(
          "#include <color_fragment>",
          `
            #include <color_fragment>
            float cracked = crackAt(vPane);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.8), cracked);
            diffuseColor.a = mix(${alone ? "0." : "diffuseColor.a"}, .8, cracked);
          `,
        );
    };
    return applyLighting(material);
  }
}
