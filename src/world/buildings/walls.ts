import * as THREE from "three";
import { applyLighting, shared } from "../../rendering/lighting.ts";
import { GLSL_MATERIAL, materialMaps } from "../material-maps.ts";
import { GLSL_VOLUMES } from "./interior.ts";
import { GLSL_SHOP } from "./shop-interior.ts";

const uniWalls = (s: THREE.WebGLProgramParametersWithUniforms) => {
  s.uniforms.planC = materialMaps.wallsC;
  s.uniforms.planR = materialMaps.wallsR;
  s.uniforms.wear = materialMaps.wear;
  s.uniforms.scl = materialMaps.wallScale;
  s.uniforms.time = shared.time;
};
const LAMPS = `
  vec3 lampWall(vec3 p, vec3 n) {
    return texture2D(lamps, (p.xz + n.xz * .9 - frame.xy) / frame.zw).rgb * night * exp(-max(0., abs(p.y - groundY - 3.4) - 1.4) * .3);
  }
`;

/** Walls: roughcast, plaster, concrete, brick, stone, cladding and louvers, with relief and dirt. */
export function wallMaterial() {
  const material = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, shadowSide: THREE.DoubleSide });
  material.onBeforeCompile = (s) => {
    uniWalls(s);
    s.vertexShader = s.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute vec2 uvm; attribute vec4 tint; varying vec2 vUvM; flat varying vec4 vT; varying vec3 vNo;",
      )
      .replace("#include <begin_vertex>", "#include <begin_vertex>\n vUvM = uvm; vT = tint; vNo = normal;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec2 vUvM; flat varying vec4 vT; varying vec3 vNo;\n${GLSL_MATERIAL}`)
      .replace("#include <lights_pars_begin>", `#include <lights_pars_begin>\n${LAMPS}`)
      .replace(
        "#include <color_fragment>",
        `
          #include <color_fragment>
          float lay = floor(vT.a * 255. / 16.), sharp = step(11., mod(vT.a * 255. + .5, 16.)), dM = length(vViewPosition);
          vec3 nMac = normalize(vNo);
          vec2 pM = vUvM + vec2(ha(vT.rg * 91.), 0.) * 3.;
          vec3 gM = texture2D(wear, vUvM / vec2(11., 14.)).rgb, gP = texture2D(wear, vUvM.yx / 3.1 + .3).rgb, cM, rM;
          materialMap(pM, lay, step(lay, 2.5), gM.g * .6 + gP.g * .4, cM, rM);
          // Tints are read on photos taken in full sun: a wall sends back a fifth less than it seems, and its color is a little quieter.
          vec3 teM = tintS(vT.rgb) * (abs(lay - 4.) < .5 ? 1. : .81);
          teM = mix(vec3(dot(teM, vec3(.3, .6, .1))), teM, abs(lay - 4.) < .5 ? .74 : .88);
          if (abs(lay - 4.) < .5) {
            float l0 = dot(cM, vec3(.3, .6, .1)), lt = dot(teM, vec3(.3, .6, .1)), pe = smoothstep(.34, .46, lt);
            // The picture gives the joints and the bricks that differ, the survey gives the color of the whole: that of the photo, on average.
            vec3 nue = teM * mix(vec3(1.), min(cM / max(textureLod(planC, vec3(.5, .5, lay), 12.).rgb, .01), vec3(4.)), .8);
            float ec = smoothstep(.80, .90, gP.r * .55 + gM.b * .55) * .85;
            cM = mix(nue, mix(teM * (1. - .42 * smoothstep(.10, .34, l0)) * (.80 + .4 * gP.g), cM * .9, ec), pe);
          } else
            cM *= 2. * teM;
          if (lay > 7.5) cM = mix(vec3(dot(cM, vec3(.3, .6, .1))), cM, .62);
          cM *= 1. + (gM.g - .5) * .42 + (gP.g - .5) * .16;
          if (lay < 3.5) cM *= 1. - .22 * smoothstep(.55, .95, gM.r) * step(abs(nMac.y), .5);
          if (abs(nMac.y) < .5) {
            float bottom = 1. - smoothstep(0., .55 + gP.g * .9, vUvM.y);
            cM *= mix(vec3(1.), vec3(.60, .57, .52), bottom * .75);
          }
          if (lay < 2.5)
            cM *= 1. - .55 * smoothstep(.35, .9, texture2D(wear, vUvM / 6.3 + ha(vT.gb * 37.)).b) * (1. - smoothstep(12., 45., dM));
          if (sharp > .5) {
            float l0 = dot(texture(planC, vec3(pM / scl[int(lay + .5)], lay)).rgb, vec3(.3, .6, .1));
            cM = lay > 3.5
                     ? teM * clamp(.42 + 2.9 * l0, .3, 1.5) * (.9 + .2 * gP.g)
                     : teM * (.93 + .14 * gM.g + .1 * (l0 - .5)) * (abs(nMac.y) < .5 ? 1. - .16 * (1. - smoothstep(0., .5, vUvM.y)) : 1.);
          }
          if (nMac.y > .7) cM *= vec3(.72, .70, .66) * (.75 + .5 * gP.g);
          if (nMac.y < -.7) cM *= .8;
          diffuseColor.rgb = cM;
        `,
      )
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = clamp(mix(rM.z, .95, smoothstep(15., 70., dM) * .6), .2, 1.);")
      .replace(
        "#include <normal_fragment_maps>",
        "normal = normalize((viewMatrix * vec4(localFrame(nMac, (rM.xy * 2. - 1.) * (1.15 - .75 * sharp * step(lay, 3.5))), 0.)).xyz);",
      )
      .replace(
        "#include <emissivemap_fragment>",
        `
          #include <emissivemap_fragment>
          if (night > .01)
            totalEmissiveRadiance +=
                diffuseColor.rgb * lampWall(vML, nMac) * (1.7 + 1.1 * dot(localFrame(nMac, (rM.xy * 2. - 1.)) - nMac, vec3(0., 1., 0.)));
        `,
      );
  };
  material.userData.key = "wall";
  return applyLighting(material, { fixed: "wall", flat: 0.08 });
}

/** Marks a slate roof in the attribute `ton`, whose last channel is 255 for a surveyed tint. */
export const SLATE = 64;

/** Roofs: the aerial photo gives the tint; up close, slope and color choose tiles, standing seam zinc, slates or gravel. `tone`: tint surveyed by hand where a tree hides the roof. */
export function roofMaterial(photo: THREE.Texture) {
  const material = new THREE.MeshStandardMaterial({ map: photo, roughness: 0.88, shadowSide: THREE.DoubleSide });
  material.onBeforeCompile = (s) => {
    s.uniforms.wear = materialMaps.wear;
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec4 ton; varying vec3 vNo; flat varying vec4 vTon;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\n vNo = normal; vTon = ton;");
    s.fragmentShader = s.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>\nvarying vec3 vNo; flat varying vec4 vTon; uniform sampler2D wear;
      float hT(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }`,
      )
      .replace(
        "#include <map_fragment>",
        `
          #include <map_fragment>
          vec3 nT = normalize(vNo), slopeT = vec3(0.);
          float pT = length(nT.xz), dT = length(vViewPosition), nearT = 1. - smoothstep(55., 150., dT), ruT = .88;
          vec3 blur = texture2D(map, vMapUv, 3.2).rgb;
          vec3 oT = mix(diffuseColor.rgb, blur, .55 * nearT);
          if (vTon.a > .5) oT = pow(vTon.rgb, vec3(2.2));
          vec2 dS = pT > .02 ? nT.xz / pT : vec2(1., 0.), pS = vec2(dot(vML.xz, vec2(-dS.y, dS.x)), dot(vML.xz, dS) / max(nT.y, .25));
          float wT = max(fwidth(pS.x), fwidth(pS.y));
          vec3 u1 = texture2D(wear, pS / 2.3).rgb, u2 = texture2D(wear, vML.xz / 7.1).rgb;
          float g2 = texture2D(wear, vML.xz / .6).g;
          float red = smoothstep(.012, .05, oT.r - oT.b), raide = smoothstep(.10, .20, pT);
          float fT = nearT * (1. - smoothstep(.05, .20, wT));
          vec3 cT = oT * (.86 + .28 * u2.g) * (1. - .16 * smoothstep(.5, .85, u2.r));
          if (raide * red > .3) {
            if (vTon.a < .5) cT = max(mix(vec3(dot(cT, vec3(.3, .6, .1))), cT, 1.6), vec3(.01)) * vec3(.86, .76, .72);
            vec2 t = vec2(pS.x / .215, pS.y / .345);
            float j = floor(t.y), f = fract(t.y), i = floor(t.x), g = fract(t.x), a = hT(vec2(i, j));
            float bottom = smoothstep(.86, .97, f), va = sin(g * 6.283); // interlocking tiles: 34 cm rows, 21 cm waves
            cT *= mix(1., (.80 + .40 * a) * (1. - .55 * bottom) * (.90 + .16 * va) * (.86 + .3 * u1.g), fT);
            cT = mix(cT, cT * vec3(.62, .66, .55), smoothstep(.62, .85, u1.g * .6 + u2.b * .5) * .7 * fT);
            slopeT = (vec3(-dS.y, 0., dS.x) * cos(g * 6.283) * .55 + vec3(dS.x, .2, dS.y) * (bottom - .12) * .9) * fT;
            ruT = .82;
          } else if (raide > .3 && vTon.a > .1 && vTon.a < .5) {
            float j = floor(pS.y / .115), f = fract(pS.y / .115), x = pS.x / .22 + mod(j, 2.) * .5, g = fract(x), a = hT(vec2(floor(x), j));
            float jo = max(smoothstep(.84, .96, f), 1. - smoothstep(.02, .05, min(g, 1. - g)));
            cT *= mix(1., (.78 + .4 * a) * (1. - .5 * jo) * (.9 + .2 * u1.g), fT);
            slopeT = (vec3(dS.x, .2, dS.y) * (jo - .1) + vec3(-dS.y, 0., dS.x) * (a - .5) * .25) * .5 * fT;
            ruT = mix(.88, .58, .7 * nearT);
          } // slates: 11 cm rows, 22 cm wide, each row shifted by half
          else if (raide > .3) {
            float f = abs(fract(pS.x / .56) - .5) * .56, jo = 1. - smoothstep(.012, .02 + wT, .28 - f);
            cT *= mix(1., (.92 + .16 * u1.g) * (1. - .35 * jo), fT);
            slopeT = vec3(-dS.y, 0., dS.x) * sign(fract(pS.x / .56) - .5) * jo * .6 * fT;
            ruT = mix(.88, .52, .7 * nearT);
          } // standing seam zinc
          else {
            float gr = hT(floor(vML.xz / .021));
            cT *= mix(1., mix(.80 + .42 * gr, 1., smoothstep(.012, .04, wT)) * (.86 + .28 * g2), nearT);
          } // gravel
          diffuseColor.rgb = mix(oT, cT, max(nearT, raide * red * .8));
        `,
      )
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = ruT;")
      .replace("#include <normal_fragment_maps>", "normal = normalize((viewMatrix * vec4(normalize(nT + slopeT), 0.)).xyz);");
  };
  material.userData.key = "roof";
  return applyLighting(material, { flat: 0.16 });
}

/** Bays: frames, glazing with a room behind, curtains, roller shutters, doors, shop windows. */
export function bayMaterial() {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.1, metalness: 0 });
  material.onBeforeCompile = (s) => {
    uniWalls(s);
    s.vertexShader = s.vertexShader
      .replace(
        "#include <common>",
        `
          #include <common>
          attribute vec4 what;
          attribute vec4 para;
          attribute vec4 tint;
          varying vec4 vQ;
          flat varying vec4 vP;
          flat varying vec4 vT;
          varying vec3 vNo;
        `,
      )
      .replace("#include <begin_vertex>", "#include <begin_vertex>\n vQ = what; vP = para; vT = tint; vNo = normal;");
    s.fragmentShader = s.fragmentShader
      .replace(
        "#include <common>",
        `
          #include <common>
          varying vec4 vQ;
          flat varying vec4 vP;
          flat varying vec4 vT;
          varying vec3 vNo;
          uniform float time;
          uniform sampler2D wear;
          float h1(float n) { return fract(sin(n * 12.9898 + 4.1) * 43758.5453); }
          ${GLSL_VOLUMES}
          ${GLSL_SHOP}
          vec3 tintS(vec3 c) { return pow(c, vec3(2.2)); }
          float bd(float x, float a, float b, float w) { return smoothstep(a - w, a + w, x) * (1. - smoothstep(b - w, b + w, x)); }
          /** Leaves: xy = slope of the bevel, z = wood or metal (1) versus glass (0), w = pane number. */
          vec4 chassis(vec2 q, vec2 D, float nv, float ny, float wo, float wl, float wm, vec2 w) {
            vec2 p = q - wo, I = D - 2. * wo;
            float lw = I.x / nv, li = clamp(floor(p.x / lw), 0., nv - 1.), lx = p.x - li * lw, ex = min(lx, lw - lx) - wl,
                  H = I.y - 2. * wl, y = p.y - wl, ey = min(y, H - y), e = min(ex, ey);
            vec2 g = ex < ey ? vec2(lx < lw * .5 ? -1. : 1., 0.) : vec2(0., y < H * .5 ? -1. : 1.);
            float id = li;
            if (ny > 1.5) {
              float ch = H / ny, k = clamp(floor(y / ch), 0., ny - 1.), f = y - k * ch,
                    m = min(f + step(k, .5) * 9., ch - f + step(ny - 1.5, k) * 9.) - wm * .5;
              id += k * 7.;
              if (m < e) {
                e = m;
                g = vec2(0., f < ch * .5 ? -1. : 1.);
              }
            }
            float mk = 1. - smoothstep(-max(w.x, w.y), max(w.x, w.y), e), bis = (1. - smoothstep(.0, .012 + w.x, abs(e + .008))) * .8,
                  joint = min(min(lx, lw - lx), min(p.y, I.y - p.y));
            g *= bis;
            if (joint < .006 + w.x && joint > -.004) mk = 1.6;
            return vec4(g, mk, id);
          }
          vec3 part(vec2 q, vec2 D, vec3 rd, float s, float what, out vec3 lightmap) {
            float left = .5 + s * 1.4, Rw = D.x + 1.2 + s * 1.6, Rd = what > 2.5 ? 6. : 3.2 + 1.6 * h1(s * 9.),
                  ground = what > 1.5 ? 0. : (D.y > 1.75 ? -.08 : -.92), Hp = max(what > 2.5 ? 3.1 : 2.5, D.y - ground + .1); // a ceiling lower than its window sends rays backward, and their light has no end
            vec3 ro = vec3(q.x + left, q.y - ground, 0.);
            vec3 t3 = vec3(rd.x > 0. ? (Rw - ro.x) / rd.x : -ro.x / min(rd.x, -1e-4),
                           rd.y > 0. ? (Hp - ro.y) / max(rd.y, 1e-4) : -ro.y / min(rd.y, -1e-4), Rd / max(rd.z, 1e-3));
            float t = min(t3.x, min(t3.y, t3.z));
            vec3 p = ro + rd * t;
            vec3 mu = mix(vec3(.62, .57, .49), mix(vec3(.44, .50, .52), vec3(.60, .42, .33), h1(s * 7.)), step(.55, h1(s * 3.))), c;
            if (t == t3.y)
              c = rd.y > 0. ? vec3(.72) : vec3(.26, .17, .10) * (.8 + .4 * step(.5, fract(p.x * 4.)));
            else {
              c = mu;
              vec2 f = t == t3.z ? p.xy : p.zy;
              float a = h1(floor(f.x / 1.3) + s * 31.);
              if (what > 2.5) {
                // What is sold: packets side by side, bread on wooden shelves in a bakery, clothes on a rail.
                float row = floor(p.y / .42), v = fract(p.y / .42), kind = what > 4.5 ? .7 : h1(s * 53.) < .62 ? .3 : .9;
                if (kind < .5) {
                  float face = floor(f.x / .52 + h1(row + s * 3.)), pr = h1(face * 7.3 + row * 13. + s * 5.), wide = .085 + .1 * h1(pr * 23.),
                        k = fract(f.x / wide), top = .42 + .44 * h1(pr * 17.);
                  vec3 pack = mix(vec3(.42), .5 + .5 * cos(6.283 * (pr + vec3(0., .33, .67))), .55) * .72;
                  pack = mix(pack, vec3(.70, .69, .66), step(abs(v - top * .55), top * .16) * step(abs(k - .5), .34)) * (.72 + .28 * smoothstep(0., .16, k));
                  c = mix(vec3(.24, .24, .23), pack, step(v, top));
                  c = mix(c, vec3(.62, .61, .58), step(v, .07));
                } else if (kind < .8) {
                  float n = floor(f.x / .24), g = h1(n * 3.1 + row * 7. + s * 9.);
                  vec2 a = vec2(fract(f.x / .24) - .5, v - .21);
                  c = mix(vec3(.40, .27, .16), mix(vec3(.66, .41, .16), vec3(.47, .25, .09), g) * (1.12 - 1.1 * a.x * a.x), step(length(a * vec2(1., 3.1)), .44 - .10 * g));
                  c = mix(c, vec3(.52, .37, .22), step(v, .07));
                } else {
                  float n = floor(f.x / .10), g = h1(n * 5.7 + s * 11.), rail = step(.24, fract(f.x / 2.1));
                  vec3 cloth = mix(mix(vec3(.10, .11, .14), vec3(.42, .39, .35), step(.45, g)), mix(vec3(.34, .10, .09), vec3(.12, .20, .32), step(.9, g)), step(.8, g));
                  c = mix(vec3(.60, .585, .55), cloth * (.65 + .35 * abs(sin(f.x * 31.4))), rail * step(.72 + .2 * h1(n * 2.3), p.y) * step(p.y, 1.62));
                  c = mix(c, vec3(.08), rail * step(abs(p.y - 1.68), .012));
                }
                c = mix(c, vec3(.55, .54, .51), step(kind < .8 ? 2.1 : 9., p.y));
              } else {
                if (p.y < .85 && a > .35) c = mix(vec3(.10, .08, .07), vec3(.22, .24, .30), h1(a * 7.));
                vec2 g = vec2(fract(f.x / 1.3) - .5, p.y - 1.55);
                if (a > .5 && abs(g.x) < .26 && abs(g.y) < .2)
                  c = mix(vec3(.05), mix(vec3(.46, .42, .36), vec3(h1(a * 3.), h1(a * 5.), h1(a * 9.)), .28) * .6,
                          step(abs(g.x), .23) * step(abs(g.y), .17));
                if (a < .22 && p.y < 2.) c = vec3(.17, .11, .07) * (.8 + .4 * step(.5, fract(p.y * 2.6)));
              }
            }
            vec3 la = vec3(Rw * .5, Hp - .35, Rd * .45), dl = la - p;
            float i = 1.5 / (1. + dot(dl, dl) * .55), pt = dot(la - ro, rd), pd = length(ro + rd * max(pt, 0.) - la);
            lightmap = c * i + vec3(2.6) * (1. - smoothstep(.10, .15, pd)) * step(pt, t);
            return c * (.16 * exp(-p.z * .75) + .012) + (what > 2.5 ? c * i * .20 : vec3(0.));
          }
        `,
      )
      .replace("#include <lights_pars_begin>", `#include <lights_pars_begin>\n${LAMPS}`)
      .replace(
        "#include <color_fragment>",
        `
          #include <color_fragment>
          vec3 nMac = normalize(vNo), T = normalize(vec3(nMac.z, 0., -nMac.x));
          vec2 q = vQ.xy, D = vQ.zw, w = vec2(fwidth(q.x), fwidth(q.y)) * .7 + 1e-4;
          float ty = floor(vP.x * 10.2 + .5), vo = vP.y, s1 = vP.z, s2 = vP.w, dM = length(vViewPosition),
                end = 1. - smoothstep(.01, .035, w.y);
          vec3 co = tintS(vT.rgb);
          float qp = floor(vT.a * 5.1 + .5);
          vec3 V = normalize(vML - cameraPosition), rd = vec3(dot(V, T), V.y, max(dot(V, -nMac), .02));
          vec2 gN = vec2(0.);
          float ru = .5, glass = 0., shadowB = mix(.62, 1., smoothstep(0., .35, D.y - q.y));
          vec3 em = vec3(0.), al;
          vec4 ch = vec4(0.);
          vec3 cad = vec3(.72, .71, .68);
          if (ty < .5) {
            cad = s1 < .55 ? vec3(.66, .64, .59) : s1 < .8 ? vec3(.30, .33, .34) : vec3(.17, .10, .06);
            ch = chassis(q, D, 2., D.y > 1.7 ? 4. : 3., .05, .055, .026, w);
          } else if (ty < 1.5) {
            cad = s1 < .86 ? vec3(.74, .74, .73) : vec3(.20, .11, .06);
            ch = chassis(q, D, D.x > .95 ? (D.x > 1.6 && s2 > .6 ? 3. : 2.) : 1., 1., .05, .06, .0, w);
          } else if (ty < 2.5) {
            cad = s1 < .6 ? vec3(.10, .105, .11) : vec3(.60, .61, .62);
            ch = chassis(q, D, D.x > 1.4 ? 2. : 1., 1., .045, .05, .0, w);
          } else if (ty < 3.5) {
            ch = chassis(q, D, 2., 1., .05, .07, .0, w);
          } else if (ty < 4.5) {
            cad = co * (.85 + .3 * texture2D(wear, q * vec2(.7, .12) + s1).r);
            float hi = D.y - .46;
            ch = q.y > hi ? chassis(q - vec2(0., hi), vec2(D.x, D.y - hi), 1., 1., .05, .03, 0., w) : vec4(0., 0., 1., 0.);
            if (q.y < hi) {
              float lx = abs(q.x - D.x * .5), bw = D.x * .5;
              vec2 a = vec2(lx - bw * .5, q.y < .95 ? q.y - .5 : q.y - (hi + .95) * .5 - .02),
                   b = vec2(bw * .5 - .10, q.y < .95 ? .34 : (hi - .95) * .5 - .1), e = b - abs(a);
              float m = min(e.x, e.y);
              vec2 di = e.x < e.y ? vec2(sign(a.x) * (q.x > D.x * .5 ? 1. : -1.), 0.) : vec2(0., sign(a.y));
              gN = -di * bd(m, .0, .022, w.x) * .9 + di * bd(m, .035, .05, w.x) * .6;
              if (lx < .004 + w.x) cad *= .25;
              if (bd(lx, .05, .075, w.x) * bd(q.y, 1.02, 1.07, w.y) > .5) {
                cad = vec3(.5, .42, .24);
                ru = .25;
              }
            }
            ru = min(ru, .42);
          } else if (ty < 5.5) {
            cad = vec3(.13, .135, .14);
            ch = chassis(q, D, 2., 1., .06, .075, .0, w);
            float lx = abs(q.x - D.x * .5);
            if (bd(lx, .10, .13, w.x) * bd(q.y, .8, 1.5, w.y) > .5) {
              ch = vec4(0., 0., 1., 0.);
              cad = vec3(.6);
              ru = .25;
            }
          } else if (ty < 6.5) {
            cad = co * .7 + .03;
            ch = q.y < .32 ? vec4(0., 0., 1., 0.)
                           : chassis(q - vec2(0., .32), D - vec2(0., .32), max(1., floor(D.x / 1.35 + .5)), 1., .05, .03, 0., w);
          } else if (ty < 7.5) {
            ch = vec4(0., 0., 1., 0.);
            float k = fract(q.y / .085);
            gN.y = (k - .5) * 1.5 * end;
            cad = vec3(.40, .41, .42) * (.62 + .5 * smoothstep(0., .25, k)) * (.8 + .4 * texture2D(wear, q * vec2(.4, .16) + s1).r);
            ru = .42;
          } else if (ty < 8.5) {
            cad = vec3(.13, .15, .15);
            ch = chassis(q, D, max(2., floor(D.x / .55 + .5)), max(1., floor(D.y / .55 + .5)), .04, .018, .03, w);
          } else {
            ch = vec4(0., 0., 1., 0.);
            float k = fract(q.y / .5) * .5;
            gN.y = (smoothstep(.0, .018, k) - 1. + 1. - smoothstep(.482, .5, k)) * -1.;
            gN.y = k < .018 ? -.7 : k > .482 ? .7 : 0.;
            cad = co * (.8 + .4 * texture2D(wear, q * .3 + s1).r) * (k < .006 + w.y ? .3 : 1.);
            ru = .45;
          }
          if (ch.z > .5) gN += ch.xy;
          if (ch.z > 1.3) cad *= .28;
          float wood = clamp(ch.z, 0., 1.);
          vec3 lightmap;
          // The trade of a shop takes the place of a roller shutter, see \`TRADE\` in shop-interior.ts.
          float trade = ty > 4.5 && ty < 6.5 ? floor(vo * 10. + .5) : 0., along = dot(vML, T);
          vec3 pi = trade > .5 ? shop(vec3(along, q.y + (ty > 5.5 ? .4 : 0.), 0.), rd, trade, co, lightmap) : part(q, D, rd, s2, qp, lightmap);
          float all = step(qp > 2.5 ? .25 : .54, h1(s1 * 77. + s2 * 13.));
          if (trade > .5) all = 1.;
          vec3 lamp = mix(vec3(1., .62, .30), mix(vec3(1., .80, .56), vec3(.62, .78, 1.), step(.9, s2)), step(.45, h1(s2 * 41.)));
          if (trade > .5) lamp = vec3(.5);
          else if (h1(s1 * 19.) > .93) lamp = vec3(.35, .5, 1.) * (.7 + .5 * sin(time * 7. + s1 * 40.) * sin(time * 2.3));
          float ri = 0.;
          if (qp < 2.5 && ty < 3.5 && s1 > .34) {
            float ou = s1 > .72 ? 1. : .22 + .5 * s2, x = abs(q.x / D.x * 2. - 1.);
            ri = smoothstep(1. - ou - .02, 1. - ou + .02, x);
            float pl = .5 + .5 * sin(q.x * 46. + sin(q.y * 1.7 + s1 * 30.) * 1.4 + s2 * 20.);
            vec3 ti =
                mix(vec3(.62, .60, .55), mix(vec3(.48, .36, .24), vec3(.34, .38, .42), step(.5, h1(s2 * 5.))), step(.78, h1(s1 * 11.))) *
                (.62 + .38 * pl);
            float op = h1(s1 * 11.) > .78 ? .97 : .74;
            pi = mix(pi, ti * .42 * (.6 + .4 * smoothstep(D.y, D.y - .5, q.y)), ri * op);
            lightmap = mix(lightmap, ti * lamp * (.5 + .4 * pl) * .55, ri * op);
          }
          if (ty > 7.5 && ty < 8.5) {
            float d = step(.55, h1(ch.w + s1 * 50.));
            pi = mix(pi, vec3(.16, .17, .16), d);
            lightmap *= 1. - d * .5;
          }
          // Shop fronts: frosted film, taped notices or visible display
          if (qp > 2.5 && ty > 5.5 && ty < 6.5) {
            float st = h1(s1 * 57.);
            // Only a hairdresser or an office hides behind a frosted film.
            if (trade > .5 && abs(trade - 4.5) > .6) st = .37 + st * .6;
            if (st < .36) {
              float f = smoothstep(-w.y, w.y, 1.72 + .4 * step(.18, st) - q.y) * .9;
              vec3 fi = vec3(.33, .34, .335) * (.92 + .16 * texture2D(wear, q * .4 + s1).g);
              pi = mix(pi, fi, f);
              lightmap = mix(lightmap, vec3(.42), f * .7);
            } else if (st > .6) {
              float n = floor(q.x / .86), k = h1(n * 3.7 + s1 * 91.);
              vec2 a = vec2(mod(q.x, .86) - .43, q.y - 1.38 - .22 * k);
              float af = step(abs(a.x), .205) * step(abs(a.y), .29) * step(.42, k);
              vec3 ca =
                  mix(vec3(.40, .39, .36), mix(vec3(.36, .09, .07), vec3(.06, .14, .25), step(.5, h1(k * 9.))), step(.55, h1(k * 5.)));
              ca = mix(ca, vec3(.42, .41, .38), step(abs(a.y + .13), .10) * step(abs(a.x), .16));
              ca *= 1. - .5 * step(.55, fract(a.y * 26.)) * step(abs(a.y + .13), .08) * step(abs(a.x), .13);
              pi = mix(pi, ca, af);
              lightmap = mix(lightmap, ca * .35, af);
            }
          }
          al = mix(pi, cad, wood);
          em = lightmap * lamp * all * (1. - wood) * (qp > 2.5 ? 1.1 : .62);
          glass = 1. - wood;
          ru = mix(.055, ru, wood);
          if (glass > .5) {
            gN = (vec2(h1(ch.w + s1 * 9.), h1(ch.w * 3. + s2 * 7.)) - .5) * .018 +
                 vec2(sin(q.y * 2.1 + s1 * 9.), sin(q.x * 2.7 + s2 * 9.)) * .0035;
          }
          if (vo > .01 && ty > .5 && ty < 3.5) {
            float y = q.y - D.y * (1. - vo), sv = smoothstep(-w.y, w.y, y);
            float k = fract(q.y / .055);
            vec3 cv = (s2 < .75  ? vec3(.68, .67, .64)
                       : s2 < .9 ? vec3(.30, .31, .32)
                                 : vec3(.42, .33, .22)) *
                      (.72 + .28 * smoothstep(.0, .3, k) * end + .0) * (.86 + .28 * texture2D(wear, q * vec2(.5, .2) + s2).r);
            cv *= y < .045 ? .7 : 1.;
            al = mix(al * mix(.45, 1., smoothstep(0., -.35, y)), cv, sv);
            em *= 1. - sv;
            glass *= 1. - sv;
            ru = mix(ru, .5, sv);
            gN = mix(gN, vec2(0., (k - .5) * 1.1 * end), sv);
          }
          diffuseColor.rgb = al * shadowB * (glass > .5 && mod(vT.a * 255. + .5, 50.) > 10. ? .26 : 1.);
          glass *= step(.5, glass);
        `,
      )
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = ru;")
      .replace("#include <normal_fragment_maps>", "normal = normalize((viewMatrix * vec4(normalize(nMac + T * gN.x + vec3(0., gN.y, 0.)), 0.)).xyz);")
      .replace(
        "#include <emissivemap_fragment>",
        `
          #include <emissivemap_fragment>
          totalEmissiveRadiance += em * night * night * 2.6;
          if (night > .01) totalEmissiveRadiance += diffuseColor.rgb * lampWall(vML, nMac) * 1.4;
        `,
      )
      .replace(
        "#include <lights_physical_fragment>",
        `
          #include <lights_physical_fragment>
          if (glass > .5) {
            bool shelter = mod(vT.a * 255. + .5, 50.) > 10.;
            material.specularColor = material.specularColorBlended = vec3(shelter ? .018 : .105);
            material.specularF90 = shelter ? .10 : 1.;
          }
        `,
      );
  };
  material.userData.key = "bay";
  return applyLighting(material, { fixed: "wall" });
}

/** Openwork guard rails, drawn bar by bar. Pattern 0 ornate cast iron, 1 bars, 2 perforated sheet, 3 flat picket fence, 4 wire fence, 5 slat fence, 6 horizontal rails. */
export function grilleMaterial() {
  const material = new THREE.MeshStandardMaterial({
    roughness: 0.45,
    metalness: 0.35,
    side: THREE.DoubleSide,
    alphaTest: 0.35,
    alphaToCoverage: true,
  });
  material.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec4 what; attribute vec4 tint; varying vec4 vQ; flat varying vec4 vT;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\n vQ = what; vT = tint;");
    s.fragmentShader = s.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec4 vQ; flat varying vec4 vT;
        // Without accumulation (the light setting of phones), a bar thinner than a pixel would vanish and leave a hole in the fence:
        // there, "calm" is 1, bars keep two thirds of a pixel, and patterns grow with the distance instead of filling up.
        float calm;
        float stroke(float d, float e, float w){ e = max(e, calm * .33 * w); return clamp((e - abs(d)) / w + .5, 0., 1.) * min(1., 2. * e / w); }
        float coarser(float size, float w, float pixels){ return exp2(calm * ceil(log2(max(1., pixels * w / size)))); }`,
      )
      .replace(
        "#include <map_fragment>",
        `
          vec2 q = vQ.xy, D = vQ.zw, w = max(vec2(fwidth(q.x), fwidth(q.y)), 1e-4);
          float mo = floor(vT.a * 10.2 + .5), vT2 = 1., thresholdG = .35, n = max(2., floor(D.x / .115 + .5));
          calm = noiseT > .001 ? 0. : 1.;
          float p = D.x / n;
          p *= coarser(p, w.x, 3.5);
          float x = (fract(q.x / p) - .5) * p, a = max(stroke(q.y - D.y + .022, .022, w.y), stroke(q.y - .035, .012, w.y));
          if (mo < .5) {
            a = max(a, stroke(x, .007, w.x));
            vec2 c = vec2((fract(q.x / (p * 2.)) - .5) * p * 2., q.y - D.y * .5);
            a = max(a, stroke(length(c) - p * .82, .008, w.x));
            a = max(a, stroke(length(vec2(abs(c.x) - p * .5, abs(c.y) - .19)) - p * .38, .007, w.x));
            a = max(a, stroke(q.y - D.y + .13, .007, w.y));
          } else if (mo < 1.5)
            a = max(a, stroke(x, .0085, w.x));
          else if (mo > 2.5) {
            float wq = max(length(vec2(dFdx(q.x), dFdy(q.x))), 1e-4), hq = max(length(vec2(dFdx(q.y), dFdy(q.y))), 1e-4);
            if (mo < 3.5) {
              float c = floor(q.x / .135), u = (fract(q.x / .135) - .5) * .135,
                    so = D.y - .10 * mod(c, 2.) - .03 * fract(sin(c * 12.9) * 43758.5), pl = smoothstep(so - .27, so - .06, q.y);
              a = stroke(u, mix(.0085, .021, pl), wq) * (1. - smoothstep(so - hq, so + hq, q.y)) * step(.04, q.y);
              a = max(a, max(stroke(q.y - .24, .018, hq), stroke(q.y - D.y + .52, .018, hq)));
              vT2 *= mix(1., 1.12, pl);
            } else if (mo < 4.5) {
              vec2 d = vec2(q.x + q.y, q.x - q.y) * .7071, e = fwidth(d) + 1e-4;
              float c = .055 * coarser(.055, max(e.x, e.y), 5.);
              vec2 f = abs(fract(d / c) - .5) * c;
              a = max(stroke(f.x, .0016, e.x), stroke(f.y, .0016, e.y));
              a = max(a, max(stroke(q.y - D.y + .01, .003, hq), stroke(q.y - D.y * .5, .002, hq)));
              thresholdG = mix(.16, .34, calm);
            } else if (mo < 5.5) {
              float c = floor(q.x / .072), r1 = fract(sin(c * 91.7) * 43758.5), r2 = fract(sin(c * 37.3) * 24634.6),
                    u = (fract(q.x / .072) - .5) * .072 + (r1 - .5) * .02 + (q.y - .3) * (r2 - .5) * .06, so = D.y * (.84 + .16 * r2);
              a = stroke(u, .014 + .008 * r1, wq) * (1. - smoothstep(so - hq, so + hq, q.y + abs(u) * 1.6));
              a = max(a, max(stroke(q.y - D.y * .3, .002, hq), stroke(q.y - D.y * .72, .002, hq)));
              vT2 *= .62 + .7 * r1;
            } else if (mo > 6.5) {
              float c = floor(q.x / .145), u = (fract(q.x / .145) - .5) * .145, H = D.y - .05 * mod(c, 2.), y1 = q.y - H + .075;
              a = stroke(u, .0085, wq) * step(q.y, H - .03);
              a = max(a, clamp((.019 * (1. - abs(y1) / .075) - abs(u)) / wq + .5, 0., 1.));
              a = max(a, max(stroke(q.y - .03, .013, hq), max(stroke(q.y - .56, .0095, hq), stroke(q.y - .685, .0095, hq))));
              vec2 r = vec2((fract(q.x / .145 + .5) - .5) * .145, q.y - .6225);
              a = max(a, stroke(length(r) - .05, .0075, wq));
              vec2 s = vec2(abs(u) - .036, q.y - .745);
              a = max(a, stroke(length(s) - .029, .0068, wq));
              s = vec2(abs(u) - .022, q.y - .806);
              a = max(a, stroke(length(s) - .018, .0062, wq));
              if (mod(c, 2.) < .5) {
                a = max(a, max(stroke(q.y - .33, .011, hq), stroke(q.y - .19, .011, hq)) * step(abs(u), .034));
                a = max(a, stroke(u, .017, wq) * step(.2, q.y) * step(q.y, .32));
              }
            } else {
              a = max(stroke(q.y - D.y + .022, .022, hq),
                      max(stroke(q.y - D.y * .74, .009, hq), max(stroke(q.y - D.y * .49, .009, hq), stroke(q.y - D.y * .24, .009, hq))));
              a = max(a, stroke((fract(q.x / 1.55) - .5) * 1.55, .024, wq));
            }
          } else {
            vec2 g = (fract(q / .028) - .5) * .028;
            float t = 1. - smoothstep(.0085 - w.x, .0085 + w.x, length(g));
            a = max(a, step(.05, q.y) * step(q.y, D.y - .05) * mix(1. - t, .72, smoothstep(.006, .02, w.x)));
          }
          diffuseColor.rgb = pow(vT.rgb, vec3(2.2)) * vT2;
          diffuseColor.a = clamp(a * .35 / thresholdG, 0., 1.);
        `,
      )
      // Bars thinner than a pixel: a random draw, which the accumulation blends into the right transparency, instead of bars that vanish in the distance.
      .replace(
        "#include <alphatest_fragment>",
        `
          if (noiseT > .001) {
            if (diffuseColor.a <= .02 + .96 * fract(52.9829189 * fract(dot(gl_FragCoord.xy + noiseT, vec2(.06711056, .00583715))))) discard;
            diffuseColor.a = 1.;
          } else if (diffuseColor.a < .1) discard;
        `,
      );
  };
  material.userData.key = "grille";
  return applyLighting(material);
}
/** Streaks and dirt on the walls. */
export function dirtMaterial() {
  const material = new THREE.MeshStandardMaterial({
    roughness: 0.95,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  material.onBeforeCompile = (s) => {
    s.uniforms.wear = materialMaps.wear;
    s.vertexShader = s.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute vec3 what; attribute vec4 para; varying vec3 vQ; flat varying vec4 vP; varying vec3 vNo;",
      )
      .replace("#include <begin_vertex>", "#include <begin_vertex>\n vQ = what; vP = para; vNo = normal;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vQ; flat varying vec4 vP; varying vec3 vNo; uniform sampler2D wear;")
      .replace(
        "#include <map_fragment>",
        `
          vec3 nMac = normalize(vNo);
          float h = vP.y * 4.25, c = texture2D(wear, vec2(vQ.z / 2.7 + vP.z, vQ.y* h / 9. + vP.z * 3.)).r,
                t = texture2D(wear, vec2(vQ.z / 7., vQ.y* h / 7. + vP.z)).g;
          float a = smoothstep(.40, .92, c * .72 + t * .28 + (vQ.y - .55) * .34) * pow(clamp(vQ.y, 0., 1.), .8) *
                    smoothstep(0., .04, vQ.x) * smoothstep(1., .96, vQ.x) * smoothstep(1., .985, vQ.y);
          diffuseColor.rgb = vec3(.052, .046, .036);
          diffuseColor.a = a * vP.x * .8;
        `,
      );
  };
  material.userData.key = "dirt";
  return applyLighting(material, { fixed: "wall" });
}
