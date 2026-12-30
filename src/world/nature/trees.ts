import * as THREE from "three";
import { readTexture } from "../../data/mesh.ts";
import { applyLighting, shared } from "../../rendering/lighting.ts";
import { rand } from "../../shared/random.ts";
import { type Canopies, plantCanopies } from "./canopies.ts";
import { CUTOUT, MAT, NORMALE, sunDir } from "./foliage.ts";

export { sunDir } from "./foliage.ts";

/** Cell of hedge foliage: dense bunch when uv.x is shifted by 10, otherwise a twig of the species of the bed, drawn by 2.3 m patches. */
const HEDGE_CELL = `
  float tight = step(5., uv.x);
  vec2 pH = floor(instanceMatrix[3].xz / 2.3);
  float eH = fract(sin(dot(pH, vec2(12.9898, 78.233))) * 43758.5453);
  vMapUv = vec2((clamp(uv.x - 10. * tight, .004, .996) + (tight > .5 ? 3. : eH < .55 ? 0. : 1.)) / 4., uv.y);
`;
/** Foliage of hedges and bushes. `front`: the depth is already laid by the prepass, only visible leaves are lit. */
function leafMaterial(map: THREE.Texture) {
  const material = new THREE.MeshStandardMaterial({
    map: map,
    alphaTest: 0,
    alphaToCoverage: false,
    side: THREE.DoubleSide,
    roughness: 0.62,
    depthFunc: THREE.EqualDepth,
    depthWrite: false,
  });
  material.onBeforeCompile = (s) => {
    s.uniforms.dirS = sunDir;
    s.uniforms.tWind = shared.time;
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\ninvariant gl_Position; varying float vGr; varying float vYoung; varying vec3 vCr;")
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\n vGr = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453); vCr = position * vec3(1., .9, 1.); vYoung = 1. - smoothstep(.37, .5, length(instanceMatrix[0].xyz));",
      )
      .replace("#include <uv_vertex>", `#include <uv_vertex>\n ${HEDGE_CELL}`);
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vCr; varying float vGr; varying float vYoung; uniform vec3 dirS;")
      .replace(
        "#include <map_fragment>",
        `
          diffuseColor *= texture2D(map, vMapUv, skew - .7);
          diffuseColor.a = 1.;
          diffuseColor.rgb *= vMapUv.x > .75 ? vec3(.86, .92, .74) : vMapUv.x > .25 ? vec3(.72, .74, .70) : vec3(.98, 1., .86);
          float rC = clamp(length(vCr), 0., 1.3), prf = mix(.34, 1., smoothstep(.25, 1., rC)) * mix(.72, 1.08, smoothstep(-1., .8, vCr.y));
          diffuseColor.rgb *= mix(vec3(1.), mix(vec3(.86, .98, .80), vec3(1.22, 1.08, .70), vGr), .75) * prf * .62 *
                              mix(vec3(1.), vec3(.66, .76, .74), step(.7, fract(vGr * 7.3)) * .6);
          // A low hedge clipped several times a year is all young shoots, of a fresh green.
          diffuseColor.rgb *= mix(vec3(1.), vec3(1.55, 1.75, 1.15), vYoung);
        `,
      )
      .replace("#include <normal_fragment_maps>", NORMALE(true))
      .replace("#include <lights_physical_fragment>", MAT);
  };
  material.userData.key = "hedges";
  return applyLighting(material, { height: 7, foliage: true });
}
/** Prepass: lays the depth of the leaves without lighting anything. */
function prepass(map: THREE.Texture) {
  const material = new THREE.MeshBasicMaterial({ map: map, side: THREE.DoubleSide, colorWrite: false });
  material.onBeforeCompile = (s) => {
    s.uniforms.noiseT = shared.noiseT;
    s.uniforms.skew = shared.skew;
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\ninvariant gl_Position; varying vec3 vViewPosition;")
      .replace("#include <project_vertex>", "#include <project_vertex>\n vViewPosition = -mvPosition.xyz;")
      .replace("#include <uv_vertex>", `#include <uv_vertex>\n ${HEDGE_CELL}`);
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vViewPosition; uniform float noiseT, skew;")
      .replace("#include <map_fragment>", `diffuseColor *= texture2D(map, vMapUv, skew - .7);\n ${CUTOUT(2048, 512)}`);
  };
  material.customProgramCacheKey = () => "prehaies";
  return material;
}
/** Doubles a repeated shape: same geometry, same poses, drawn right before it. */
function doubled(instances: THREE.InstancedMesh, material: THREE.Material) {
  const instances2 = new THREE.InstancedMesh(instances.geometry, material, instances.instanceMatrix.count);
  instances2.instanceMatrix = instances.instanceMatrix;
  instances2.frustumCulled = instances.frustumCulled;
  instances2.boundingSphere = instances.boundingSphere;
  instances2.name = instances.name;
  instances2.renderOrder = -3;
  instances.renderOrder = -2;
  Object.defineProperty(instances2, "count", { get: () => instances.count, set: () => {} });
  Object.defineProperty(instances2, "visible", { get: () => instances.visible, set: () => {} });
  return instances2;
}

export interface Plantation {
  group: THREE.Group /** `range`: distance of the sharp shadows. */;
  watch: (cam: THREE.PerspectiveCamera, here: THREE.Vector3, range: number) => void /** Detailed trees and hedge leaves, useless in a reflection. */;
  fineness: THREE.Object3D[];
  /** Bends the bushes around whoever goes through, `reach` meters wide. Returns how deep they are in the leaves, from 0 to 1. */
  part: (at: { x: number; z: number }, reach: number, dt: number) => number;
}
type Leaves = Awaited<ReturnType<typeof readLeaves>>;
/** Leaves and twigs: the same pictures for every district. */
export async function readLeaves(lite: boolean) {
  const image = async (u: string, l = 0) => {
    const texture = await readTexture(u, lite ? l : 0);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = lite ? 2 : 8;
    texture.generateMipmaps = true;
    return texture;
  };
  const [map, crown, orient] = await Promise.all([
    image("materials/leaves.webp", 1024),
    image("materials/twigs.webp", 2048),
    lite ? null : image("materials/twigs-relief.webp"),
  ]);
  if (orient) {
    orient.colorSpace = THREE.NoColorSpace;
    orient.anisotropy = 4;
  }
  return { map, crown, orient };
}
/** Trees: x, ground, z, height, radius, canopy base, species (-1: assumed from the silhouette). Bushes: x, ground, z, height. Positions, sizes and canopy shapes come from the LiDAR. */
export async function plantTrees(
  d: { trees: number[][]; bushes: number[][]; canopies?: Canopies },
  { map, crown, orient }: Leaves,
  lite: boolean,
): Promise<Plantation> {
  const { group, fineness, watch } = plantCanopies(d.trees, d.canopies, crown, orient, lite);
  const random = rand(93201);
  const matrix = new THREE.Matrix4();
  const rotation = new THREE.Quaternion();
  const Y = new THREE.Vector3(0, 1, 0);
  const F = new THREE.Frustum();
  const matrix2 = new THREE.Matrix4();
  const S = new THREE.Sphere();

  // Hedges and bushes: twigs of real leaves around each LiDAR point or surveyed shrub; many and thin up close, wider far away
  const D = new THREE.Vector3();
  const O = new THREE.Vector3();
  /** Untrimmed shrub: twigs going from the heart outwards, bumpy outline, young shoots sticking out. */
  const shrub = (nq: number, t0: number, t1: number, tight: number) => {
    const pos: number[] = [];
    const normals: number[] = [];
    const uv: number[] = [];
    const ind: number[] = [];
    const U = new THREE.Vector3();
    const X = new THREE.Vector3();
    const N = new THREE.Vector3();
    const b3 = Array.from(
      { length: 7 },
      () => [new THREE.Vector3(random() - 0.5, random() * 0.8 - 0.2, random() - 0.5).normalize(), 0.14 + 0.2 * random()] as const,
    );
    for (let i = 0; i < nq; i++) {
      const y = 1 - (1.86 * (i + random())) / nq;
      const a = i * 2.39996 + random();
      const po = y > 0.1 && random() < 0.22;
      D.set(Math.cos(a) * Math.sqrt(Math.max(0, 1 - y * y)), y, Math.sin(a) * Math.sqrt(Math.max(0, 1 - y * y)));
      let bo = 0.84;
      for (const [c, e] of b3) bo += e * Math.max(0, D.dot(c)) ** 5;
      const t = t0 + t1 * random();
      const b = pos.length / 3;
      U.copy(D)
        .add(new THREE.Vector3(random() - 0.5, random() * 0.9 - 0.1, random() - 0.5).multiplyScalar(po ? 0.5 : 1.5))
        .normalize();
      X.set(random() - 0.5, random() - 0.5, random() - 0.5)
        .cross(U)
        .normalize();
      N.copy(X).cross(U);
      O.copy(D)
        .multiplyScalar(bo * (po ? 1.16 : 0.72 + 0.34 * random()))
        .addScaledVector(U, -t * (tight ? 0.2 : 0.55));
      for (const [e, f] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ]) {
        pos.push(O.x + (X.x * e + U.x * f) * t, Math.max(-0.94, O.y + (X.y * e + U.y * f) * t), O.z + (X.z * e + U.z * f) * t);
        normals.push(N.x * 0.3 + D.x, N.y * 0.3 + D.y, N.z * 0.3 + D.z);
        uv.push(tight + (e + 1) / 2, (f + 1) / 2);
      }
      ind.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(ind);
    return geometry;
  };
  const gNearN = shrub(lite ? 80 : 190, lite ? 0.36 : 0.235, 0.13, 0);
  const gMiN = shrub(lite ? 44 : 96, 0.32, 0.15, 0);
  const gFarN = lite ? shrub(22, 0.34, 0.14, 10) : shrub(62, 0.32, 0.15, 0);
  const gVeryFarN = lite ? gFarN : shrub(26, 0.46, 0.16, 0);
  const gCore = new THREE.IcosahedronGeometry(0.6, 0);
  const mCore = (() => {
    const material = new THREE.MeshStandardMaterial({ color: 0x16230d, roughness: 1 });
    material.onBeforeCompile = (s) => {
      s.fragmentShader = s.fragmentShader.replace(
        "#include <map_fragment>",
        `
          if (length(vViewPosition) < 3.2 + 6. * fract(52.9829189 * fract(dot(gl_FragCoord.xy + noiseT, vec2(.06711056, .00583715)))))
            discard;
        `,
      );
    };
    material.userData.key = "core";
    return applyLighting(material, { height: 7 });
  })();
  const material2 = leafMaterial(map);
  const mHP = prepass(map);
  const material3 = (() => {
    const material = new THREE.MeshDepthMaterial({ map: map, alphaTest: 0.4, side: THREE.DoubleSide });
    material.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace("#include <uv_vertex>", `#include <uv_vertex>\n ${HEDGE_CELL}`);
    };
    material.customProgramCacheKey = () => "shadow-hedge";
    return material;
  })();
  // Four lists rebuilt for each frame (near, medium, far, shadows), plus a dark core
  const nat = d.bushes.map(([x, ground, z, h, ra]) => {
    const k = ra ? 0 : 0.25;
    return [x + (random() - 0.5) * k, ground, z + (random() - 0.5) * k, h, ra ?? Math.max(0.62, h * 0.36)];
  });
  const nN = nat.length;
  const mN = new Float32Array(nN * 16);
  const mC = new Float32Array(nN * 16);
  nat.forEach(([x, ground, z, h, ra], i) => {
    matrix.compose(new THREE.Vector3(x, ground + h * 0.48, z), rotation.setFromAxisAngle(Y, random() * 6.283), new THREE.Vector3(ra, h * 0.53, ra));
    matrix.toArray(mN, i * 16);
    if (h < 1.05 && ra < 0.4) matrix.scale(new THREE.Vector3(0.5, 0.6, 0.5));
    matrix.toArray(mC, i * 16);
  });
  // Bushes by cells of four meters, and those that are bent at this moment: lean and its speed, along x and z.
  const cells = new Map<string, number[]>();
  nat.forEach(([x, , z], i) => {
    const key = `${Math.floor(x / 4)},${Math.floor(z / 4)}`;
    cells.set(key, [...(cells.get(key) ?? []), i]);
  });
  const bent = new Map<number, { x: number; z: number; vx: number; vz: number }>();
  const part: Plantation["part"] = (at, reach, dt) => {
    let deep = 0;
    const pushed = new Set<number>();
    const [cx, cz] = [Math.floor(at.x / 4), Math.floor(at.z / 4)];
    for (let a = -1; a < 2; a++)
      for (let b = -1; b < 2; b++)
        for (const i of cells.get(`${cx + a},${cz + b}`) ?? []) {
          const [x, , z, h, ra] = nat[i];
          const [dx, dz] = [x - at.x, z - at.z];
          const d = Math.hypot(dx, dz);
          const inside = 1 - d / (reach + ra);
          if (inside <= 0) continue;
          deep = Math.max(deep, Math.min(1, inside * 1.8) * Math.min(1, h / 1.1));
          const lean = bent.get(i) ?? { x: 0, z: 0, vx: 0, vz: 0 };
          const force = 260 * inside * dt;
          lean.vx += (dx / (d || 1)) * force;
          lean.vz += (dz / (d || 1)) * force;
          bent.set(i, lean);
          pushed.add(i);
        }
    // Branches spring back, and swing a little before they rest.
    const steps = Math.max(1, Math.ceil(dt * 90));
    for (const [i, l] of bent) {
      for (let k = 0; k < steps; k++) {
        const t = dt / steps;
        l.vx += (-l.x * 130 - l.vx * 9) * t;
        l.vz += (-l.z * 130 - l.vz * 9) * t;
        l.x = Math.max(-0.9, Math.min(0.9, l.x + l.vx * t));
        l.z = Math.max(-0.9, Math.min(0.9, l.z + l.vz * t));
      }
      if (!pushed.has(i) && Math.hypot(l.x, l.z) + Math.hypot(l.vx, l.vz) * 0.1 < 0.004) bent.delete(i);
    }
    return deep;
  };
  const lN = nN
    ? [gNearN, gMiN, gFarN, gVeryFarN, gCore, gVeryFarN].map((geometry, k) => {
        const instances = new THREE.InstancedMesh(geometry, k === 4 ? mCore : material2, nN);
        instances.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        instances.frustumCulled = false;
        instances.receiveShadow = true;
        instances.count = 0;
        instances.name = "hedges";
        if (k === 3) {
          instances.layers.set(1);
          instances.customDepthMaterial = material3;
          instances.castShadow = !lite;
          fineness.push(instances);
        } else if (k < 3 || k === 5) {
          const instances2 = doubled(instances, mHP);
          group.add(instances2);
          fineness.push(instances, instances2);
        }
        group.add(instances);
        return instances;
      })
    : [];
  const shrubs = (here: THREE.Vector3, range: number) => {
    if (!nN) return;
    const n = [0, 0, 0, 0, 0, 0];
    const s0 = lite ? 10 : 11;
    const s1 = lite ? 26 : 28;
    const met = (k: number, i: number, src: Float32Array) => {
      const array = lN[k].instanceMatrix.array as Float32Array;
      const at = n[k]++ * 16;
      array.set(src.subarray(i * 16, i * 16 + 16), at);
      const lean = bent.get(i);
      if (!lean) return;
      // The foot stays in place: the top goes with the push, and comes down a little.
      const half = array[at + 5];
      array[at + 4] += lean.x * half;
      array[at + 6] += lean.z * half;
      array[at + 12] += lean.x * half;
      array[at + 14] += lean.z * half;
      array[at + 5] *= 1 - 0.3 * Math.hypot(lean.x, lean.z);
    };
    for (let i = 0; i < nN; i++) {
      const [x, ground, z, h, ra] = nat[i];
      const di = Math.hypot(x - here.x, z - here.z);
      if (di < Math.min(48, range + 6)) met(3, i, mN);
      S.center.set(x, ground + h / 2, z);
      S.radius = h * 0.7 + ra * 1.3;
      if (!F.intersectsSphere(S)) continue;
      met(di < s0 ? 0 : di < s1 ? 1 : di < 62 ? 2 : 5, i, mN);
      met(4, i, mC);
    }
    lN.forEach((instances, k) => {
      instances.count = n[k];
      const attr = instances.instanceMatrix;
      attr.clearUpdateRanges();
      if (n[k]) {
        attr.addUpdateRange(0, n[k] * 16);
        attr.needsUpdate = true;
      }
    });
  };
  const watch2 = (cam: THREE.PerspectiveCamera, here: THREE.Vector3, range: number) => {
    watch(cam, here, range);
    F.setFromProjectionMatrix(matrix2.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    shrubs(here, range);
  };
  return { group, watch: watch2, fineness, part };
}
