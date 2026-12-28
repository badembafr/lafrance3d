import * as THREE from "three";
import { applyLighting } from "../../rendering/lighting.ts";
import { miters } from "../../shared/geometry.ts";
import { GLSL_MATERIAL, materialMaps } from "../material-maps.ts";
import { sunDir } from "./trees.ts";

/**
 * Trimmed hedge: a solid skin and three openwork skins of blades, with relief and light through the leaves. `type`: thuja or boxwood.
 * `curtain`: a clipped row of trees, whose leaves are three times larger and still cut its outline from far away.
 */
export function hedgeMaterial(type: string, curtain = false) {
  const [seen, leaf] = curtain ? ["75.", ".36"] : ["26.", "1."];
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
          materialMap(vUh * ${leaf}, ${k}., 1., g1.g * .7 + g2.g * .3, cH, rH);
          float threshold = vPe * .24 + .06 * (g2.g - .5);
          diffuseColor.a = vPe < .5 ? 1. : smoothstep(threshold - .04, threshold + .04, rH.z + .10 * (g1.g - .5)) * step(dH, ${seen} - vPe * 5.);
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
  material.userData.key = `hedge${k}${curtain ? "-curtain" : ""}`;
  return applyLighting(material, { height: 6 });
}

/** `q`: points of its axis, x, z and altitude of the ground, about a meter apart. */
interface Row {
  q: number[][];
  l: number;
  h: number;
  bottom: number;
}
/** From this height above the ground, it is a row of trees clipped like a curtain, not a hedge. */
export const CURTAIN = 1.8;
/** One tree every so many meters in such a row. */
const TREES = 4.2;
/** Distance of each skin from the first one, in meters: the leaves of a curtain stick out more than those of a hedge. */
const SKINS = { hedge: [0, 0.03, 0.06, 0.095], curtain: [0, 0.12, 0.26, 0.42] };

const chance = (x: number, y: number) => {
  const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return v - Math.floor(v);
};
/** Soft bumps, between -1 and 1. */
function bumps(x: number, y: number) {
  const [i, j] = [Math.floor(x), Math.floor(y)];
  const [u, v] = [x - i, y - j].map((t) => t * t * (3 - 2 * t));
  const mix = (a: number, b: number, t: number) => a + (b - a) * t;
  return mix(mix(chance(i, j), chance(i + 1, j), u), mix(chance(i, j + 1), chance(i + 1, j + 1), u), v) * 2 - 1;
}

/** Shape of trimmed hedges and of clipped rows of trees: nobody cuts them as straight as a ruler, corners wear off, and each tree of a row swells a little. */
export function hedgeShape(rows: Row[]) {
  const [position, normal, uv, skin, index]: number[][] = [[], [], [], [], []];
  /** One surface, a grid of points: its normals are smooth, its edges are not. */
  const surface = (grid: number[][][], uvs: number[][][], outward: number[], k: number) => {
    const first = position.length / 3;
    const [n, m] = [grid.length, grid[0].length];
    grid.forEach((line, i) => {
      line.forEach((p, j) => {
        const [a, b] = [grid[Math.max(0, i - 1)][j], grid[Math.min(n - 1, i + 1)][j]];
        const [c, d] = [line[Math.max(0, j - 1)], line[Math.min(m - 1, j + 1)]];
        const [x, y] = [b.map((v, t) => v - a[t]), d.map((v, t) => v - c[t])];
        const cross = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
        const size = (Math.hypot(...cross) || 1) * (cross[0] * outward[0] + cross[1] * outward[1] + cross[2] * outward[2] < 0 ? -1 : 1);
        position.push(...p);
        normal.push(...cross.map((v) => v / size));
        uv.push(...uvs[i][j]);
        skin.push(k);
      });
    });
    const at = (i: number, j: number) => first + i * m + j;
    for (let i = 1; i < n; i++)
      for (let j = 1; j < m; j++) index.push(at(i - 1, j - 1), at(i, j - 1), at(i, j), at(i - 1, j - 1), at(i, j), at(i - 1, j));
  };
  rows.forEach(({ q, l, h, bottom }, row) => {
    const curtain = bottom >= CURTAIN;
    const wild = curtain ? 1 : 0.22;
    const [high, wide] = curtain ? [6, 4] : [3, 2];
    const along = miters(q);
    let u = 0;
    const lengths = q.map((p, i) => (u += i ? Math.hypot(p[0] - q[i - 1][0], p[1] - q[i - 1][1]) : 0));
    for (const [k, e] of SKINS[curtain ? "curtain" : "hedge"].entries()) {
      const swell = (s: number) => (curtain ? 0.6 * (Math.abs(Math.cos((Math.PI * s) / TREES + row)) ** 0.6 - 0.75) : 0);
      const out = (s: number, y: number, side: number) =>
        e + swell(s) + wild * (0.3 * bumps(s * 0.55 + side * 31, y * 0.6 + row * 7) + 0.2 * bumps(s * 1.3 + side * 17, y * 1.5 + row));
      const top = (s: number) => h + e * 0.7 + swell(s) * 0.8 + wild * (0.36 * bumps(s * 0.4, row * 5 + 3) + 0.2 * bumps(s * 1.4, row + 8));
      const foot = (s: number) =>
        Math.max(0, bottom - e * 0.5 - (curtain ? swell(s) * 0.7 : 0) + wild * 0.38 * bumps(s * 0.8, row * 3 + 9) * Math.min(1, bottom));
      /** Point of the skin: `t` from the foot, 0, to the top, 1. */
      const side = (i: number, t: number, way: number) => {
        const s = lengths[i];
        const y = foot(s) + (top(s) - foot(s)) * t;
        // The edges are worn: they lean in.
        const worn = wild * (0.3 * Math.max(0, t * 4 - 3) ** 2 + 0.16 * Math.max(0, 1 - t * 5) ** 2);
        return [y, way * (l / 2 + out(s, y, way) - worn)];
      };
      const place = (i: number, across: number, y: number) => [q[i][0] + along[i].n[0] * across, q[i][2] + y, q[i][1] + along[i].n[1] * across];
      const steps = (n: number) => Array.from({ length: n + 1 }, (_, j) => j / n);
      for (const way of [1, -1]) {
        const points = q.map((_, i) => steps(high).map((t) => side(i, t, way)));
        const [dx, dz] = along[0].d2;
        surface(
          points.map((line, i) => line.map(([y, across]) => place(i, across, y))),
          points.map((line, i) => line.map(([y]) => [lengths[i], y])),
          [dz * way, 0, -dx * way],
          k,
        );
      }
      const [left, right] = [1, -1].map((way) => q.map((_, i) => side(i, 1, way)));
      const across = (i: number, t: number) => left[i][1] + (right[i][1] - left[i][1]) * t;
      surface(
        q.map((_, i) =>
          steps(wide).map((t) => place(i, across(i, t), left[i][0] + wild * 0.34 * Math.sin(Math.PI * t) ** 0.5 * (curtain ? 1 : 0.4))),
        ),
        q.map((_, i) => steps(wide).map((t) => [lengths[i], 40 + Math.abs(across(i, t) - left[i][1])])),
        [0, 1, 0],
        k,
      );
      for (const [i, way] of [
        [0, -1],
        [q.length - 1, 1],
      ]) {
        const [dx, dz] = along[i].d2;
        const line = steps(high).map((t) => [side(i, t, 1), side(i, t, -1)]);
        const grid = line.map(([a, b]) =>
          steps(wide).map((t) => {
            const [x, y, z] = place(i, a[1] + (b[1] - a[1]) * t, a[0]);
            const round = way * (e + wild * 0.3 * Math.sin(Math.PI * t) ** 0.5);
            return [x + dx * round, y, z + dz * round];
          }),
        );
        surface(
          grid,
          line.map(([a, b]) => steps(wide).map((t) => [a[1] + (b[1] - a[1]) * t, a[0]])),
          [dx * way, 0, dz * way],
          k,
        );
      }
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute("uvh", new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute("skin", new THREE.Float32BufferAttribute(skin, 1));
  geometry.setIndex(index);
  return geometry;
}
