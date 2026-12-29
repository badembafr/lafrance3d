import * as THREE from "three";
import { applyLighting } from "../../rendering/atmosphere.ts";
import { box, drawing, type Pose, parts, repeat, text } from "../helpers3d.ts";

/** Clear glass: almost invisible head-on, it reflects the sky and the street at an angle. */
export function clearGlass(tint = 0x9fb4b0, backdrop = 0.1) {
  const material = new THREE.MeshStandardMaterial({
    color: tint,
    roughness: 0.04,
    metalness: 0,
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  material.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader
      .replace(
        "#include <opaque_fragment>",
        `
          vec3 spec = reflectedLight.directSpecular + reflectedLight.indirectSpecular;
          gl_FragColor = vec4(diffuseColor.rgb * (reflectedLight.indirectDiffuse + reflectedLight.directDiffuse) * ${backdrop.toFixed(2)} + spec,
                              ${backdrop.toFixed(2)} + .5 * clamp(max(spec.r, max(spec.g, spec.b)), 0., 1.));
        `,
      )
      .replace("#include <premultiplied_alpha_fragment>", "");
  };
  material.userData.key = `glass${backdrop}`;
  return applyLighting(material);
}

/** Made-up posters, without brands: local events. */
const POSTERS: ((context: CanvasRenderingContext2D, L: number, H: number) => void)[] = [
  (context, L, H) => {
    context.fillStyle = "#f3ead7";
    context.fillRect(0, 0, L, H);
    for (let i = 0; i < 9; i++) {
      context.fillStyle = ["#1f5d7a", "#2f86a6", "#6db3c4"][i % 3];
      context.beginPath();
      const y = H * (0.62 + i * 0.045);
      context.moveTo(0, y);
      for (let k = 0; k <= 24; k++) context.lineTo((L * k) / 24, y + Math.sin(k * 0.9 + i * 1.7) * H * 0.012);
      context.lineTo(L, H);
      context.lineTo(0, H);
      context.fill();
    }
    context.fillStyle = "#d9482b";
    context.beginPath();
    context.arc(L * 0.68, H * 0.4, L * 0.2, 0, 7);
    context.fill();
    context.fillStyle = "#20323c";
    context.beginPath();
    context.moveTo(L * 0.12, H * 0.655);
    context.lineTo(L * 0.74, H * 0.655);
    context.lineTo(L * 0.66, H * 0.71);
    context.lineTo(L * 0.2, H * 0.71);
    context.fill();
    context.fillRect(L * 0.24, H * 0.6, L * 0.3, H * 0.055);
    context.fillStyle = "#f7d774";
    for (let k = 0; k < 4; k++) context.fillRect(L * (0.27 + k * 0.07), H * 0.615, L * 0.04, H * 0.02);
    context.fillStyle = "#20323c";
    context.textAlign = "left";
    text(context, "FÊTE", L * 0.36, H * 0.13, H * 0.13, L * 0.6, "900 {}px Arial Black, Arial, sans-serif");
    text(context, "DU CANAL", L * 0.45, H * 0.235, H * 0.09, L * 0.8, "900 {}px Arial Black, Arial, sans-serif");
    context.fillStyle = "#f3ead7";
    text(context, "péniches, musique et guinguette", L / 2, H * 0.93, H * 0.032, L * 0.86);
  },
  (context, L, H) => {
    context.fillStyle = "#c8342b";
    context.fillRect(0, 0, L, H);
    context.fillStyle = "#f6c445";
    for (let k = 0; k < 7; k++) {
      context.save();
      context.translate(L * (0.12 + ((k * 37) % 76) / 100), H * (0.42 + ((k * 53) % 40) / 100));
      context.rotate(k);
      context.beginPath();
      context.ellipse(0, 0, L * 0.12, L * 0.085, 0, 0, 7);
      context.fill();
      context.restore();
    }
    context.fillStyle = "#3f7d3a";
    for (let k = 0; k < 9; k++) {
      context.save();
      context.translate(L * (0.08 + ((k * 61) % 84) / 100), H * (0.46 + ((k * 29) % 38) / 100));
      context.rotate(k * 1.3);
      context.beginPath();
      context.ellipse(0, 0, L * 0.05, L * 0.13, 0, 0, 7);
      context.fill();
      context.restore();
    }
    context.fillStyle = "#fff6e4";
    text(context, "LE GRAND", L / 2, H * 0.1, H * 0.075, L * 0.84, "900 {}px Arial Black, Arial, sans-serif");
    text(context, "MARCHÉ", L / 2, H * 0.205, H * 0.125, L * 0.88, "900 {}px Arial Black, Arial, sans-serif");
    text(context, "mardi, vendredi, dimanche", L / 2, H * 0.32, H * 0.042, L * 0.86);
  },
  (context, L, H) => {
    const g = context.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, "#101a3a");
    g.addColorStop(0.7, "#37407f");
    g.addColorStop(1, "#d3725b");
    context.fillStyle = g;
    context.fillRect(0, 0, L, H);
    context.fillStyle = "#fff";
    for (let k = 0; k < 60; k++) context.fillRect((L * ((k * 7919) % 997)) / 997, H * 0.62 * (((k * 104729) % 991) / 991), 2, 2);
    context.fillStyle = "#f8f3e0";
    context.save();
    context.translate(L * 0.5, H * 0.52);
    context.transform(1, -0.06, 0, 1, 0, 0);
    context.fillRect(-L * 0.33, -H * 0.12, L * 0.66, H * 0.24);
    context.restore();
    context.fillStyle = "#0b0f22";
    for (let k = 0; k < 11; k++) {
      context.beginPath();
      context.arc(L * (0.06 + k * 0.09), H * (0.86 + (k % 2) * 0.03), L * 0.04, 0, 7);
      context.fill();
      context.fillRect(L * (0.01 + k * 0.09), H * (0.9 + (k % 2) * 0.03), L * 0.1, H * 0.2);
    }
    context.fillStyle = "#ffd86b";
    text(context, "CINÉMA", L / 2, H * 0.12, H * 0.12, L * 0.88, "900 {}px Arial Black, Arial, sans-serif");
    text(context, "EN PLEIN AIR", L / 2, H * 0.22, H * 0.065, L * 0.86, "900 {}px Arial Black, Arial, sans-serif");
    context.fillStyle = "#2a3158";
    text(context, "ce soir à la tombée du jour", L / 2, H * 0.52, H * 0.03, L * 0.6);
  },
];
/** One of the made-up posters, behind its glass. */
export const poster = (k: number) => {
  const texture = drawing(1.18, 1.72, 300, POSTERS[k % POSTERS.length]);
  const material = new THREE.MeshStandardMaterial({
    map: texture,
    emissive: 0xffffff,
    emissiveMap: texture,
    emissiveIntensity: 0.12,
    roughness: 0.12,
  });
  return applyLighting(material);
};

export interface Shelter extends Pose {
  name: string;
  /** On a tram platform rather than at a bus stop. */
  tram: boolean;
  /** Ten meters instead of five, with plans and a ticket machine. */
  long?: boolean;
}
/** Bus shelters: anthracite frame, glass walls, slatted bench, poster case, real name of the stop. */
export function placeShelters(l: Shelter[], plan: THREE.Material | null) {
  const group = new THREE.Group();
  if (!l.length) return { group, night: (_: number) => {} };
  const F = 0x2b3134;
  const F2 = 0x3a4145;
  const painted = applyLighting(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.35 }));
  const wood = 0x8a6340;
  const P: [THREE.BufferGeometry, number][] = [];
  for (const z of [-1.95, -0.65, 0.65, 1.95]) P.push([box(0.06, 2.42, 0.09, -0.52, 1.21, z), F], [box(0.14, 0.02, 0.2, -0.52, 0.01, z), F]);
  P.push(
    [box(1.56, 0.055, 4.4, 0.12, 2.515, 0), F],
    [box(0.045, 0.15, 4.4, 0.91, 2.47, 0), F],
    [box(0.045, 0.12, 4.4, -0.66, 2.48, 0), F],
    [box(1.5, 0.11, 0.045, 0.12, 2.47, -2.18), F],
    [box(1.5, 0.11, 0.045, 0.12, 2.47, 2.18), F],
    [box(1.44, 0.012, 4.26, 0.12, 2.482, 0), 0xdfe2e0],
    ...[-1.3, 0, 1.3].map((z): [THREE.BufferGeometry, number] => [box(1.4, 0.05, 0.05, 0.1, 2.46, z), F2]),
  );
  P.push(
    [box(0.05, 0.05, 3.9, -0.52, 2.29, 0), F],
    [box(0.05, 0.05, 3.9, -0.52, 0.27, 0), F],
    [box(0.98, 0.04, 0.045, -0.03, 2.29, -1.95), F],
    [box(0.98, 0.04, 0.045, -0.03, 0.27, -1.95), F],
    [box(0.05, 2.42, 0.06, 0.46, 1.21, -1.95), F],
  );
  for (let k = 0; k < 5; k++) P.push([box(0.062, 0.028, 2.5, -0.4 + k * 0.078, 0.475 + (k === 0 ? 0.012 : 0), 0.55), wood]);
  for (const z of [-0.5, 0.55, 1.6]) P.push([box(0.44, 0.045, 0.05, -0.3, 0.44, z), F2], [box(0.045, 0.44, 0.05, -0.16, 0.22, z), F2]);
  for (let k = 0; k < 2; k++) P.push([box(0.026, 0.07, 2.5, -0.475, 0.72 + k * 0.1, 0.55), wood]);
  // Poster case at the end, information frame at the back
  P.push(
    [box(1.36, 2.06, 0.05, 0.12, 1.31, 2.02), F],
    [box(1.36, 0.1, 0.2, 0.12, 2.3, 2.02), F],
    [box(1.36, 0.2, 0.2, 0.12, 0.26, 2.02), F],
    [box(0.07, 2.12, 0.2, -0.54, 1.28, 2.02), F],
    [box(0.07, 2.12, 0.2, 0.78, 1.28, 2.02), F],
    [box(1.1, 0.18, 0.16, 0.12, 0.09, 2.02), F2],
  );
  P.push(
    [box(0.05, 1.26, 0.03, -0.48, 1.42, -1.84), F2],
    [box(0.05, 1.26, 0.03, -0.48, 1.42, -0.76), F2],
    [box(0.05, 0.03, 1.1, -0.48, 2.05, -1.3), F2],
    [box(0.05, 0.03, 1.1, -0.48, 0.79, -1.3), F2],
    [box(0.015, 1.24, 1.06, -0.5, 1.42, -1.3), 0xe9eae6],
  );
  group.add(repeat(parts(P), painted, l));
  const pane = [
    ...[-1.3, 0, 1.3].map((z) => new THREE.PlaneGeometry(1.2, 1.96).rotateY(Math.PI / 2).translate(-0.52, 1.28, z)),
    new THREE.PlaneGeometry(0.96, 1.96).translate(-0.03, 1.28, -1.95),
  ].map((geometry) => [geometry, 0xffffff] as [THREE.BufferGeometry, number]);
  const instances = repeat(parts(pane), clearGlass(), l, false);
  instances.renderOrder = 3;
  group.add(instances);
  const bands: THREE.BufferGeometry[] = [];
  for (const z of [0, 1.3])
    for (const y of [1.05, 1.58])
      for (let k = 0; k < 14; k++) bands.push(new THREE.PlaneGeometry(0.045, 0.045).rotateY(Math.PI / 2).translate(-0.512, y, z - 0.55 + k * 0.085));
  group.add(
    repeat(
      parts(bands.map((geometry) => [geometry, 0xe8ecea])),
      applyLighting(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide })),
      l,
      false,
    ),
  );
  const lighting = applyLighting(new THREE.MeshStandardMaterial({ color: 0xf2f2ea, emissive: 0xf4f8ff, emissiveIntensity: 0.05, roughness: 0.4 }));
  group.add(repeat(box(0.07, 0.02, 3.6, 0.42, 2.468, 0), lighting, l, false));
  const pubs = POSTERS.map((_, k) => poster(k));
  pubs.forEach((material, k) => {
    const face = l.filter((_, i) => i % 3 === k);
    const back = l.filter((_, i) => (i + 1) % 3 === k);
    if (face.length) group.add(repeat(new THREE.PlaneGeometry(1.18, 1.72).translate(0.12, 1.31, 2.052), material, face, false));
    if (back.length) group.add(repeat(new THREE.PlaneGeometry(1.18, 1.72).rotateY(Math.PI).translate(0.12, 1.31, 1.988), material, back, false));
  });
  if (plan) group.add(repeat(new THREE.PlaneGeometry(1.02, 1.2).rotateY(Math.PI / 2).translate(-0.488, 1.42, -1.3), plan, l, false));
  for (const name of new Set(l.map((a) => a.name))) {
    const texture = drawing(2.6, 0.12, 300, (context, L, H) => {
      context.fillStyle = "#2b3134";
      context.fillRect(0, 0, L, H);
      context.fillStyle = "#fff";
      text(context, name, L / 2, H * 0.54, H * 0.74, L * 0.94);
    });
    const material = applyLighting(
      new THREE.MeshStandardMaterial({ map: texture, emissive: 0xffffff, emissiveMap: texture, emissiveIntensity: 0.15, roughness: 0.5 }),
    );
    group.add(
      repeat(
        new THREE.PlaneGeometry(2.6, 0.12).rotateY(Math.PI / 2).translate(0.934, 2.47, 0),
        material,
        l.filter((a) => a.name === name),
        false,
      ),
    );
  }
  return {
    group,
    night: (n: number) => {
      for (const material of pubs) material.emissiveIntensity = n > 0.1 ? 0.3 + n * 0.9 : 0.12;
      lighting.emissiveIntensity = n > 0.1 ? 0.4 + n * 3 : 0.05;
    },
  };
}
