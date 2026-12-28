import * as THREE from "three";
import { applyLighting, shared } from "../../rendering/lighting.ts";

/** Canal water: green and cloudy, it reflects the sky, and the banks found in the previous image by following the reflected ray. */
export function waterMaterial() {
  const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.09, metalness: 0 });
  material.userData.key = "water";
  material.onBeforeCompile = (s) => {
    s.uniforms.tWater = shared.time;
    s.uniforms.pass = shared.pass;
    s.uniforms.skyT = shared.sky;
    s.uniforms.skyF = shared.skyStrength;
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWorld;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\n vWorld = (modelMatrix * vec4(position, 1.)).xyz;");
    s.fragmentShader = s.fragmentShader
      .replace(
        "#include <common>",
        `
          #include <common>
          varying vec3 vWorld;
          uniform float tWater, skyF;
          uniform sampler2D skyT;
          vec3 skyE2(vec3 d, float lvl) {
            float el = asin(clamp(d.y, 0., 1.)) / 1.5707963;
            vec3 e = textureLod(skyT, vec2(atan(d.x, d.z) / 6.2831853, clamp(pow(max(el, 1e-5), .5882353), .012, .99)),
                                lvl + log2(float(textureSize(skyT, 0).x) / 3072.))
                         .rgb;
            e *= e;
            return min(1.2 * e / max(1. - e, .02) * skyF, vec3(12.));
          }
        `,
      )
      .replace(
        "#include <color_fragment>",
        `
          vec3 nMac = vec3(0., 1., 0.);
          {
            vec2 q = vWorld.xz;
            float a = sin(q.x * .11 + 1.3 * sin(q.y * .07)) * .5 + sin(q.y * .19 + 1.7 * sin(q.x * .05)) * .5;
            diffuseColor.rgb = mix(vec3(.018, .048, .047), vec3(.029, .061, .053), .5 + .5 * a);
          }
        `,
      )
      .replace(
        "#include <normal_fragment_maps>",
        `
          vec2 q = vWorld.xz;
          float dE = distance(cameraPosition, vWorld), strideE = dE * dE * .0014 / max(cameraPosition.y - vWorld.y, .8), s2 = 0.;
          vec2 g = vec2(0.);
          for (int i = 0; i < 9; i++) {
            float k = float(i), a = k * 2.399 + .5, f = .75 * pow(1.56, k), A = .0035 + .0023 * k,
                  vi = smoothstep(.45, 2.2, 6.283 / f / strideE);
            vec2 di = vec2(cos(a), sin(a));
            s2 += A * A * (1. - vi * vi);
            g += di * cos(dot(q, di) * f + k * 7.3 + tWater * (.5 + .42 * k) + 2.1 * sin(dot(q, di.yx) * f * .37 + k + tWater * .21)) * A * vi;
          }
          float ris = .45 + .80 * smoothstep(-.5, .9,
                                             sin(q.x * .045 + tWater * .05) + sin(q.y * .06 - tWater * .04 + q.x * .02) +
                                                 .5 * sin(q.x * .21 - q.y * .13 + tWater * .11));
          g *= ris;
          float flE = sqrt(s2) * ris;
          if (noiseT > .001) {
            vec2 al = vec2(fract(52.9829189 * fract(dot(gl_FragCoord.xy + noiseT * 1.7 + 11., vec2(.06711056, .00583715)))),
                           fract(52.9829189 * fract(dot(gl_FragCoord.yx + noiseT * 2.3 + 47., vec2(.06711056, .00583715))))) -
                      .5;
            g += al * flE * 2.6;
          } /* ripples finer than a pixel: random slope, which accumulation turns into a stretched reflection */
          vec3 nW = normalize(vec3(g.x, 1., g.y));
          normal = normalize((viewMatrix * vec4(nW, 0.)).xyz);
        `,
      )
      .replace(
        "#include <opaque_fragment>",
        `
          {
            vec3 Pv = -vViewPosition, vd = normalize(Pv), rv = reflect(vd, normal), rw = transformNormalByInverseViewMatrix(rv, viewMatrix);
            rw.y = max(rw.y, .012 + abs(rw.y) * .3);
            rw = normalize(rw);
            rv = normalize((viewMatrix * vec4(rw, 0.)).xyz);
            vec3 re = mix(gB0 * 2.2 + skyE2(vec3(rw.x, .3, rw.z), 5.) * .12, skyE2(rw, 1. + dE * .012 + flE * 40.),
                          smoothstep(gHor * .6 - .05, gHor * .6 + .06, rw.y));
            if (withOcc > .5) {
              float no = fract(52.9829189 * fract(dot(gl_FragCoord.xy + noiseT, vec2(.06711056, .00583715)))), l = .4 + dE * .012, lp = 0.,
                    ok = 0., ga = 1.4 / (max(cameraPosition.y - vWorld.y, .8) * 420.);
              vec2 uh = vec2(.5);
              for (int i = 0; i < 40; i++) {
                float p = l * (1. + .16 * no);
                vec4 c = matOcc * vec4(Pv + rv * p, 1.);
                if (c.w < .3) break;
                vec2 u = c.xy / c.w * .5 + .5;
                if (u.x < .002 || u.x > .998 || u.y < .002 || u.y > .998) break;
                float dz = c.w - textureLod(occ, u, 0.).g;
                float ep = .03 + c.w * c.w * ga;
                if (dz > ep && dz < (p - lp) * 1.8 + .5 + ep) {
                  float a = lp, b = p;
                  for (int k = 0; k < 5; k++) {
                    float mi = (a + b) * .5;
                    vec4 cm = matOcc * vec4(Pv + rv * mi, 1.);
                    if (cm.w - textureLod(occ, cm.xy / cm.w * .5 + .5, 0.).g > ep)
                      b = mi;
                    else
                      a = mi;
                  }
                  vec4 cf = matOcc * vec4(Pv + rv * b, 1.);
                  uh = cf.xy / cf.w * .5 + .5;
                  ok = 1.;
                  break;
                }
                lp = p;
                l *= 1.16;
              }
              if (ok > .5) {
                vec2 bo = smoothstep(vec2(0.), vec2(.07), uh) * smoothstep(vec2(0.), vec2(.07), 1. - uh);
                re = mix(re, min(textureLod(pass, uh, 0.).rgb, vec3(12.)), bo.x * bo.y);
              }
            }
            float F = .02 + .98 * pow(1. - clamp(dot(-vd, normal), 0., 1.), 5.);
            outgoingLight = totalDiffuse * (1. - F) + re * min(F, .9) + reflectedLight.directSpecular;
          }
          #include <opaque_fragment>
        `,
      );
  };
  return applyLighting(material, { fixed: "ground" });
}
