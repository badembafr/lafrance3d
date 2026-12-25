import * as THREE from "three";

/** Reproducible generator: the same trees at each visit. */
export const sunDir = { value: new THREE.Vector3(0, 1, 0) };
/** Sway: the whole tree, then branches, then leaves. `h`: height above the foot, `f`: 1 for a leaf. */
export const WIND = `
  uniform float tWind;
  vec3 wind(vec3 p, vec3 o, float h, float f) {
    float t = tWind, a = o.x * .13 + o.z * .17;
    vec2 g = vec2(sin(t * .9 + a), cos(t * .7 + a * 1.3)) * .012 +
             vec2(sin(t * 2.3 + a * 5. + p.y * .6), cos(t * 1.9 + a * 4. + p.y * .5)) * .006;
    p.xz += g * h * h * .16;
    p += f * .022 * vec3(sin(t * 5.1 + p.x * 3.7 + a), sin(t * 4.3 + p.z * 4.1), cos(t * 4.7 + p.y * 3.3));
    return p;
  }
`;
/** Leaf cutout. Up close, a sharp edge; as soon as several leaves fit in a pixel, a random draw per pixel and per frame, which accumulation turns into light foliage. `l`, `h`: image size in pixels; `face`: 0 for a card seen edge-on, which fades out. */
export const CUTOUT = (l: number, h: number, face = "1.") =>
  `
    vec2 dT = vMapUv * vec2(${l}., ${h}.), ddx = dFdx(dT), ddy = dFdy(dT);
    float lvl = max(0., .5 * log2(max(dot(ddx, ddx), dot(ddy, ddy)))),
          tir = fract(52.9829189 * fract(dot(gl_FragCoord.xy + noiseT, vec2(.06711056, .00583715))));
    diffuseColor.a = clamp(diffuseColor.a * (1. + lvl * .10), 0., 1.) * smoothstep(.45, 1.5, length(vViewPosition));
    if (diffuseColor.a < mix(.42, .10 + .74 * tir, smoothstep(.2, 1.5, lvl)) || ${face} < .02 + .96 * tir) discard;
  `;
/** Normal of a leaf, between its face and the shape of the canopy, and the light that goes through it when backlit. */
export const NORMALE = (hedge: boolean) =>
  `
    vec3 nC = normalize(vCr * vec3(1., .8, 1.) + vec3(0., .25, 0.)), nF = transformNormalByInverseViewMatrix(normal, viewMatrix);
    if (dot(nF, nC) < 0.) nF = -nF;
    vec3 nW = normalize(${hedge ? "nF * .26 + nC * .85 + dirS * .34" : "nF * .26 + nC * .85 + dirS * .36"});
    normal = normalize((viewMatrix * vec4(nW, 0.)).xyz);
    float tra = pow(max(dot(normalize(vML - cameraPosition), dirS), 0.), 3.) * .9;
    diffuseColor.rgb *= mix(vec3(1.), vec3(1.55, 1.5, .75), tra);
  `;
/** Greens measured on photos of the place: red at 70% of green, blue at half; a leaf is never pure green. */
export const GREEN = " diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(.3, .6, .1))), diffuseColor.rgb, .60) * vec3(1.02, .98, .98);\n";
export const MAT = `${GREEN}#include <lights_physical_fragment>\n material.specularColor *= .35; material.specularColorBlended *= .35; material.specularF90 = .06;`;

/** Tree twigs: each leaf has its own tilt, read in the relief of the sheet. A leaf is thin: seen from the sun side it reflects light, seen from the other side it lets it through, yellower and darker. */
export const NORMALEF = (relief: boolean) =>
  `
    vec3 rl = ${relief ? "texture2D(relT, vMapUv, skew - .7).rgb" : "vec3(.5, .5, .8)"};
    vec2 ofF = rl.xy * 2. - 1.;
    vec3 nC = normalize(vCr * vec3(1., .8, 1.) + vec3(0., .25, 0.)), nG = transformNormalByInverseViewMatrix(normal, viewMatrix),
         bG = normalize(cross(gl_FrontFacing ? nG : -nG, vTa.xyz));
    vec3 nE = dot(nG, nC) < 0. ? -nG : nG, nW = normalize(nC * .72 + nE * .30 + (vTa.xyz * vTa.w * ofF.x + bG * ofF.y) * 1.25);
    float nd = dot(nW, dirS), tr = smoothstep(.05, -.05, nd);
    nW = normalize(nW - 2. * min(nd, 0.) * dirS);
    normal = normalize((viewMatrix * vec4(nW, 0.)).xyz);
    diffuseColor.rgb *= mix(vec3(1.), vec3(.98, .92, .42), tr) * mix(.46, 1.10, rl.b);
  `;
export const MATF = `
  ${GREEN}
  #include <lights_physical_fragment>
  {
    float reL = .34 * (1. - tr);
    material.specularColor *= reL;
    material.specularColorBlended *= reL;
    material.specularF90 = .06 * (1. - tr);
  } // a backlit leaf does not reflect the sky
`;
