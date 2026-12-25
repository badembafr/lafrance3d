import * as THREE from "three";
import { applyLighting } from "../../rendering/lighting.ts";
import { GLSL_MATERIAL, materialMaps } from "../material-maps.ts";
import { sunDir } from "./trees.ts";

/** Trimmed hedge: a solid skin and three openwork skins of blades, with relief and light through the leaves. `type`: thuja or boxwood. */
export function hedgeMaterial(type: string) {
  const k = type === "boxwood" ? 1 : 0;
  const material = new THREE.MeshStandardMaterial({ roughness: 0.75, alphaTest: 0.5, alphaToCoverage: true, side: THREE.DoubleSide });
  material.onBeforeCompile = (s) => {
    s.uniforms.planC = materialMaps.hedgesC;
    s.uniforms.planR = materialMaps.hedgesR;
    s.uniforms.wear = materialMaps.wear;
    s.uniforms.scl = { value: [0.8, 0.62, 1, 1, 1, 1, 1, 1, 1] };
    s.uniforms.dirS = sunDir;
    s.vertexShader = s.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute vec2 uvh; attribute float skin; varying vec2 vUh; varying float vPe; varying vec3 vNo;",
      )
      .replace("#include <begin_vertex>", "#include <begin_vertex>\n vUh = uvh; vPe = skin; vNo = normal;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec2 vUh; varying float vPe; varying vec3 vNo; uniform vec3 dirS;\n${GLSL_MATERIAL}`)
      .replace(
        "#include <map_fragment>",
        `
          vec3 nMac = normalize(vNo), cH, rH;
          float dH = length(vViewPosition);
          vec3 g1 = texture2D(wear, vUh / 5.3).rgb, g2 = texture2D(wear, vUh.yx / 1.7 + .3).rgb;
          materialMap(vUh, ${k}., 1., g1.g * .7 + g2.g * .3, cH, rH);
          float threshold = vPe * .24 + .06 * (g2.g - .5);
          diffuseColor.a = vPe < .5 ? 1. : smoothstep(threshold - .04, threshold + .04, rH.z + .10 * (g1.g - .5)) * step(dH, 26. - vPe * 5.);
          if (diffuseColor.a < .5) discard;
          float depth = mix(.42, 1.12, smoothstep(.15, .95, rH.z)) * (.72 + .13 * vPe);
          cH *= depth * (.72 + .55 * g1.g) * mix(vec3(1.), vec3(1.16, 1.0, .82), smoothstep(.6, .9, g1.r) * .4);
          if (nMac.y > .5)
            cH *= vec3(1.16, 1.18, 1.05);
          else if (vUh.y < 30.)
            cH *= mix(.58, 1., smoothstep(0., 1.1, vUh.y));
          cH = mix(vec3(dot(cH, vec3(.3, .6, .1))), cH, ${k ? ".56" : ".60"});
          diffuseColor.rgb = cH * ${k ? "vec3(.84, .84, .74)" : "vec3(.40, .41, .38)"};
        `,
      )
      .replace(
        "#include <normal_fragment_maps>",
        `
          vec3 nH = localFrame(nMac, (rH.xy * 2. - 1.) * 1.5 * (1. - .6 * smoothstep(10., 45., dH)));
          normal = normalize((viewMatrix * vec4(nH, 0.)).xyz);
          float tra = pow(max(dot(normalize(vML - cameraPosition), dirS), 0.), 3.);
          diffuseColor.rgb *= mix(vec3(1.), vec3(1.4, 1.38, .8), tra * .6);
        `,
      )
      .replace(
        "#include <lights_physical_fragment>",
        "#include <lights_physical_fragment>\n material.specularColor *= .4; material.specularColorBlended *= .4; material.specularF90 = .07;",
      );
  };
  material.userData.key = `hedge${k}`;
  return applyLighting(material, { height: 6 });
}
