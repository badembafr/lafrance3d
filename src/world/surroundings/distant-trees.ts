import * as THREE from "three";
import { rand } from "../../shared/random.ts";
import { type DistantLight, lightDistant } from "./materials.ts";
import { inCells, Repeated } from "./repeated.ts";

/** Trees of the surroundings, one canopy of twigs for each one that the laser measured: x, ground, z, height, radius. */
export function distantTrees(trees: number[][], leaves: THREE.Texture, light: DistantLight, lite: boolean): Repeated[] {
  const random = rand(77);
  const pos: number[] = [];
  const normals: number[] = [];
  const uv: number[] = [];
  const ind: number[] = [];
  const D = new THREE.Vector3();
  const O = new THREE.Vector3();
  const Z = new THREE.Vector3(0, 0, 1);
  const rotation = new THREE.Quaternion();
  const nq = lite ? 34 : 62;
  for (let i = 0; i < nq; i++) {
    const y = 1 - (2 * (i + random())) / nq;
    const a = i * 2.39996 + random();
    D.set(Math.cos(a) * Math.sqrt(1 - y * y), y, Math.sin(a) * Math.sqrt(1 - y * y));
    O.copy(D).multiplyScalar(0.44 + 0.44 * Math.sqrt(random()));
    rotation.setFromUnitVectors(
      Z,
      D.clone()
        .add(new THREE.Vector3(random() - 0.5, random() * 0.8, random() - 0.5).multiplyScalar(1.5))
        .normalize(),
    );
    const t = 0.3 + 0.16 * random();
    const b = pos.length / 3;
    const tw = random() * 6.283;
    for (const [e, g] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]) {
      const p = new THREE.Vector3((e * Math.cos(tw) - g * Math.sin(tw)) * t, (e * Math.sin(tw) + g * Math.cos(tw)) * t, 0)
        .applyQuaternion(rotation)
        .add(O);
      pos.push(p.x, p.y, p.z);
      normals.push(D.x, D.y, D.z);
      uv.push((e + 1) / 2, (g + 1) / 2);
    }
    ind.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(ind);
  const geometry2 = new THREE.CylinderGeometry(0.55, 1, 1, 5, 1, true).translate(0, 0.5, 0);
  const material = lightDistant(
    new THREE.MeshStandardMaterial({ map: leaves, alphaTest: 0.36, side: THREE.DoubleSide, roughness: 0.75 }),
    light,
    "leaves",
    ".80",
    (s) => {
      s.vertexShader = s.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vCr; varying float vGr;")
        .replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\n vCr = position; vGr = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453);",
        )
        .replace("#include <uv_vertex>", "#include <uv_vertex>\n vMapUv = vec2((clamp(uv.x, .004, .996) + floor(vGr0() * 2.99)) / 4., uv.y);")
        .replace("void main() {", "float vGr0(){ return fract(sin(dot(instanceMatrix[3].xz, vec2(39.3468, 11.135))) * 24634.6345); }\nvoid main() {");
      s.fragmentShader = s.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vCr; varying float vGr;")
        .replace(
          "#include <map_fragment>",
          `
            #include <map_fragment>
            {
              vec2 dT = vMapUv * vec2(2048., 512.), dx = dFdx(dT), dy = dFdy(dT);
              diffuseColor.a = clamp(diffuseColor.a * (1. + max(0., .5 * log2(max(dot(dx, dx), dot(dy, dy)))) * .34), 0., 1.);
            }
            diffuseColor.rgb *= mix(vec3(.86, .98, .80), vec3(1.22, 1.08, .70), vGr) * mix(.36, 1., smoothstep(.2, 1., length(vCr))) *
                                mix(.62, 1.06, smoothstep(-1., .7, vCr.y));
          `,
        )
        .replace(
          "#include <normal_fragment_maps>",
          "normal = normalize((viewMatrix * vec4(normalize(vCr * vec3(1., .8, 1.) + vec3(0., .25, 0.)), 0.)).xyz);",
        );
    },
  );
  const material2 = lightDistant(new THREE.MeshStandardMaterial({ color: 0x5b4c3d, roughness: 1 }), light, "trunks", ".6");
  const matrix = new THREE.Matrix4();
  const Y = new THREE.Vector3(0, 1, 0);
  return inCells(trees, 180).map((cell) => {
    const crowns = new THREE.InstancedMesh(geometry, material, cell.length);
    const trunks = new THREE.InstancedMesh(geometry2, material2, cell.length);
    cell.forEach(([x, s, zz, h, ra], i) => {
      const c = h > 6 ? Math.min(3.2, h * 0.34) : h * 0.22;
      rotation.setFromAxisAngle(Y, random() * 6.283);
      crowns.setMatrixAt(i, matrix.compose(O.set(x, s + (h + c) / 2, zz), rotation, D.set(ra * 1.06, ((h - c) / 2) * 1.08, ra * 1.06)));
      trunks.setMatrixAt(i, matrix.compose(O.set(x, s - 0.1, zz), rotation, D.set(0.1 + h * 0.014, c + (h - c) * 0.4, 0.1 + h * 0.014)));
    });
    crowns.name = trunks.name = "surroundings-trees";
    return new Repeated([crowns, trunks], cell);
  });
}
