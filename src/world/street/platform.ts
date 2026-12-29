import * as THREE from "three";
import { shared } from "../../rendering/lighting.ts";
import type { V2 } from "../../shared/coordinates.ts";
import { box } from "../helpers3d.ts";
import { GLSL_MATERIAL, materialMaps } from "../material-maps.ts";

/** Height of the railing behind a platform, in meters. */
export const RAILING = 1.02;
const THICK = 0.24;

/** A platform and its sides. Its paving is measured along the track, then across: attribute `uvm`, in meters. */
export function platformGeometry(outline: V2[], top: number, heading: number) {
  const geometry = new THREE.ExtrudeGeometry(new THREE.Shape(outline.map(([x, z]) => new THREE.Vector2(x, -z))), {
    depth: THICK,
    bevelEnabled: false,
  })
    .rotateX(-Math.PI / 2)
    .translate(0, top - THICK, 0);
  const at = geometry.attributes.position;
  const [c, s] = [Math.cos(heading), Math.sin(heading)];
  const uvm = new Float32Array(at.count * 2);
  for (let k = 0; k < at.count; k++) uvm.set([at.getX(k) * c + at.getZ(k) * s, -at.getX(k) * s + at.getZ(k) * c], k * 2);
  geometry.setAttribute("uvm", new THREE.BufferAttribute(uvm, 2));
  return geometry;
}

/** Long slabs of dark stone laid along the track, each row shifted; the sides are of plain concrete. */
export function platformMaterial() {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.85 });
  material.onBeforeCompile = (s) => {
    s.uniforms.planC = materialMaps.groundsC;
    s.uniforms.planR = materialMaps.groundsR;
    s.uniforms.wear = materialMaps.wear;
    s.uniforms.scl = materialMaps.groundScale;
    s.uniforms.wet = shared.wet;
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec2 uvm; varying vec2 vUvM; varying vec3 vNo;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\n vUvM = uvm; vNo = normal;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec2 vUvM; varying vec3 vNo;\n${GLSL_MATERIAL}`)
      .replace(
        "#include <map_fragment>",
        `
          vec3 cM, rM, nMac = normalize(vNo);
          bool flatM = abs(nMac.y) > .5;
          materialMap(flatM ? vUvM : vec2(vUvM.x, vML.y), 2., 0., 0., cM, rM);
          vec3 g1 = texture2D(wear, vML.xz / 9.).rgb, g2 = texture2D(wear, vML.zx / 3.3 + .4).rgb;
          float grain = clamp(dot(cM, vec3(.3, .6, .1)) / .245, .6, 1.5);
          vec3 tone = flatM ? vec3(.170, .178, .188) : vec3(.120, .120, .118);
          if (flatM) {
            float j = floor(vUvM.y / .3), x = vUvM.x / .98 + .37 * mod(j, 3.), w = fwidth(vUvM.x) + fwidth(vUvM.y);
            vec2 e = vec2((.5 - abs(fract(x) - .5)) * .98, (.5 - abs(fract(vUvM.y / .3) - .5)) * .3);
            tone *= mix(.84, 1.16, mix(ha(vec2(floor(x), j)), .5, smoothstep(.05, .2, w)));
            tone = mix(tone, vec3(.045), (1. - smoothstep(.002, .005 + w * .7, min(e.x, e.y))) * .8 * (1. - smoothstep(.02, .10, w)));
          }
          diffuseColor.rgb = tone * mix(1., grain, .55) * (.84 + .28 * g1.g + .1 * g2.g) * (1. - .25 * smoothstep(.6, .95, g2.b));
        `,
      )
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = mix(.72 + .2 * rM.z, .3, wet * .7);")
      .replace("#include <normal_fragment_maps>", "normal = normalize((viewMatrix * vec4(localFrame(nMac, (rM.xy * 2. - 1.) * .6), 0.)).xyz);");
  };
  material.userData.key = "platform";
  return material;
}

/** One meter of the railing that keeps people off the street: five tubes on leaning flat posts, on a low concrete curb. It stands along x. */
export function railingPieces(): [THREE.BufferGeometry, number][] {
  const STEEL = 0x74797c;
  const across = (y: number, r: number, out: number): [THREE.BufferGeometry, number] => [
    new THREE.CylinderGeometry(r, r, 1.02, 8).rotateZ(Math.PI / 2).translate(0, y, out),
    STEEL,
  ];
  return [
    [box(1.02, 0.14, 0.2, 0, 0.05, 0), 0x9a978f],
    across(RAILING, 0.026, 0),
    ...[0.27, 0.45, 0.63, 0.81].map((y) => across(y, 0.015, 0)),
    [box(0.02, RAILING - 0.1, 0.07, -0.5, (RAILING - 0.1) / 2 + 0.1, 0), STEEL],
  ];
}
