import * as THREE from "three";
import { applyLighting, shared } from "../../../rendering/atmosphere.ts";
import { GLSL_PASSENGERS, GLSL_VOLUMES } from "../../buildings/interior.ts";
import type { CarDesign } from "./design.ts";

export interface PaintOptions {
  /** Strength of the headlights, of the tail lights and of the hazard lights. */
  lights: { value: THREE.Vector3 };
  /** The car moves: its pixels are marked for motion blur. */
  moving: boolean;
  /** Distant car: no varnish, closed wheel arches, and nothing behind the windows unless `inside` asks for it. */
  simple?: boolean;
  inside?: boolean;
  /** Road dirt on the lower body, from 0 to 1. */
  dirt?: number;
  /** Random draw of the driver, 0 for an empty car; and how far the steering wheel is turned, in radians. */
  driver?: { value: number };
  steering?: { value: number };
  /** How far the doors of a bus are open, from 0 to 1. */
  opening?: { value: number };
}

/** Pieces of a car, in the fourth value of the `piece` attribute; the first three are the color of an added part. */
export const PIECE = { body: 0, cabin: 1, part: 2 } as const;

const TOOLS = /* glsl */ `
  varying vec3 vCar, vEye;
  varying vec4 vPiece;
  varying float vAround;
  uniform vec3 lamps2;
  uniform float opening;
  float stroke(float d, float l) { return 1. - smoothstep(l, l + fwidth(d) * 1.3, abs(d)); }
  float within(float v, float a, float b) {
    float e = fwidth(v) * .8;
    return smoothstep(a - e, a + e, v) * (1. - smoothstep(b - e, b + e, v));
  }
`;

/** The inside of the car, met by the ray that goes through a window: seats, dashboard, steering wheel, driver. */
const inside = (passengers?: [number, number]) => /* glsl */ `
  uniform vec4 room, seat;
  uniform vec3 leather, skyV, groundV;
  uniform float driver, steering;
  ${GLSL_VOLUMES}
  ${passengers ? GLSL_PASSENGERS : ""}
  #define MEET(object, color) hit = object; if (hit < t) { t = hit; c = color; street = false; }
  vec3 throughGlass(vec3 o, vec3 d, float day) {
    vec3 low = vec3(room.x, .30, -room.z), high = vec3(room.y, room.w, room.z), k = 1. / d, wall = max((low - o) * k, (high - o) * k);
    float t = min(min(wall.x, wall.y), wall.z), hit;
    if (t < 0.) return vec3(0.);
    vec3 p = o + d * t, n = vec3(0., 1., 0.), c = vec3(${passengers ? ".20, .20, .19" : ".030, .030, .032"}), air = skyV * .34 + groundV * .035;
    bool street = false;
    if (wall.y < min(wall.x, wall.z)) c = d.y > 0. ? vec3(.34, .33, .31) : vec3(${passengers ? ".07" : ".02"});
    else if (p.y > seat.w + .02 && p.y < room.w - .07) {
      float pillar = wall.z < wall.x ? smoothstep(.10, .06, abs(p.x - seat.x + .28)) : 0.;
      street = pillar < .5 && (wall.z < wall.x || d.x > 0. || room.x < 0.);
    }
    vec3 beyond = mix(vec3(.13, .125, .115) * air, skyV * .40, smoothstep(-.08, .06, d.y)) * day;
    for (int i = 0; i < ${passengers ? 1 : 2}; i++) {
      float z = i == 0 ? -seat.z : seat.z;
      MEET(bte(o, d, vec3(seat.x - .17, seat.y + .34, z), vec3(.065, .33, .23), n, t), leather)
      MEET(bte(o, d, vec3(seat.x - .22, seat.y + .77, z), vec3(.045, .085, .125), n, t), leather)
    }
    if (${passengers ? "false" : "room.x < 0."}) MEET(bte(o, d, vec3(seat.x - 1.05, seat.y + .30, 0.), vec3(.08, .36, .60), n, t), leather * .9)
    MEET(bte(o, d, vec3(room.y - .16, seat.y + .24, 0.), vec3(.24, .17, room.z), n, t), vec3(.026))
    vec3 hub = vec3(seat.x + .44, seat.y + .40, -seat.z), facing = normalize(vec3(-.88, .47, 0.));
    float reach = dot(hub - o, facing) / dot(d, facing);
    if (reach > 0. && reach < t) {
      vec3 w = o + d * reach - hub;
      float r = length(w);
      if (abs(r - .18) < .014 || (r < .18 && abs(w.y * cos(steering) + w.z * sin(steering) + .02) < .022)) { t = reach; c = vec3(.022); n = facing; street = false; }
    }
    if (driver > 0.) {
      float g1 = fract(driver * 7.13), g2 = fract(driver * 3.71);
      vec3 b = vec3(seat.x, seat.y, -seat.z);
      MEET(eli(o, d, b + vec3(-.05, .36, 0.), vec3(.135, .31, .215), n, t), garment(g1))
      for (int i = 0; i < 2; i++) MEET(eli(o, d, b + vec3(.14, .34, i == 0 ? -.20 : .20), vec3(.20, .065, .055), n, t), garment(g1) * .9)
      MEET(eli(o, d, b + vec3(-.01, .635, 0.), vec3(.055, .09, .052), n, t), skinG(g2) * .8)
      MEET(eli(o, d, b + vec3(.015, .775, 0.), vec3(.092, .122, .076), n, t), skinG(g2))
      MEET(eli(o, d, b + vec3(-.018, .80, 0.), vec3(.096, .112, .085), n, t), mix(vec3(.018, .014, .011), vec3(.11, .075, .045), step(.7, fract(driver * 11.7))))
    }
    ${
      passengers
        ? `{
            // Seats two by two on both sides, a yellow pole every other row, a strip of light along the ceiling.
            vec2 ends = vec2(${passengers.map((v) => v.toFixed(2)).join(", ")});
            for (int i = 0; i < 2; i++) {
              float z = i == 0 ? -.72 : .72, x = o.x + d.x * (z - o.z) * k.z;
              if (x < ends.x || x > ends.y) continue;
              vec3 a = vec3((floor(x / .86) + .5) * .86, 0., z);
              MEET(bte(o, d, a + vec3(-.24, 1.12, 0.), vec3(.04, .34, .36), n, t), leather)
              MEET(bte(o, d, a + vec3(-.04, .80, 0.), vec3(.22, .05, .36), n, t), leather * .8)
              MEET(bte(o, d, vec3((floor(x / 1.72) + .5) * 1.72, 1.45, z * .42), vec3(.017, 1.1, .017), n, t), vec3(.62, .44, .05))
            }
            bool seen = false;
            passengers(o, d, 3., ends, t, c, n, seen);
            if (seen) street = false;
            if (!street && wall.y <= t + .001 && d.y > 0. && abs(abs(p.z) - .5) < .07) return vec3(.8, .78, .72) * (.35 + 1.3 * night);
          }`
        : ""
    }
    if (street) return beyond * .62;
    p = o + d * t;
    float facingUs = .5 + .5 * abs(n.z), h = smoothstep(seat.y - .1, room.w - .1, p.y);
    return c * (air * day * (${passengers ? ".46 + .40" : ".20 + .62"} * h) * (facingUs * .8 + .35 * max(n.y, 0.) + .25 * max(n.x, 0.)) + vec3(.9, .8, .65) * night * ${passengers ? ".85 * facingUs" : ".012"});
  }
`;

/**
 * One varnished material for a whole car. The drawings of the design tell where the paint gives way to black plastic, glass and lamps;
 * added parts keep their own color.
 */
export function paint(design: CarDesign, o: PaintOptions) {
  const { dimensions: d, interior } = design;
  const m = o.simple
    ? new THREE.MeshStandardMaterial({ metalness: 0.3, roughness: 0.36 })
    : new THREE.MeshPhysicalMaterial({ metalness: 0.3, roughness: 0.34, clearcoat: 1, clearcoatRoughness: 0.03 });
  const withInside = o.inside ?? !o.simple;
  m.userData.key = `car-${design.id}-${o.simple ? "simple" : "fine"}-${withInside}-${o.moving}-${o.dirt ?? 0}`;
  m.userData.vanishes = o.moving;
  const axle = (x: number) => `distance(q.xy, vec2(${x.toFixed(3)}, ${d.radius.toFixed(3)})) < ${d.arch.toFixed(3)}`;
  const arches = `az > .45 && (${axle(d.front)} || ${axle(d.rear)})`;
  m.onBeforeCompile = (s) => {
    s.uniforms.lamps2 = o.lights;
    s.uniforms.opening = o.opening ?? { value: 0 };
    s.vertexShader = s.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute vec4 piece;\nvarying vec3 vCar, vEye;\nvarying vec4 vPiece;\nvarying float vAround;",
      )
      .replace(
        "#include <begin_vertex>",
        /* glsl */ `
          #include <begin_vertex>
          vCar = position;
          vPiece = piece;
          vAround = uv.x;
          #ifdef USE_INSTANCING
          vEye = (inverse(modelMatrix * instanceMatrix) * vec4(cameraPosition, 1.)).xyz;
          #else
          vEye = (inverse(modelMatrix) * vec4(cameraPosition, 1.)).xyz;
          #endif
        `,
      );
    if (withInside) {
      s.uniforms.room = { value: new THREE.Vector4(...interior.room) };
      s.uniforms.seat = { value: new THREE.Vector4(...interior.seat) };
      s.uniforms.leather = { value: new THREE.Color(interior.leather) };
      s.uniforms.driver = o.driver ?? { value: 0 };
      s.uniforms.steering = o.steering ?? { value: 0 };
      s.uniforms.skyV = shared.skyE;
      s.uniforms.groundV = shared.sunE;
    }
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>\n${TOOLS}${withInside ? inside(design.passengers) : ""}`)
      .replace(
        "#include <color_fragment>",
        /* glsl */ `
          #include <color_fragment>
          vec3 q = vCar;
          float az = abs(q.z), s = vAround, part = step(1.5, vPiece.w), black = 0., seam = 0., pane = 0., white = 0., red = 0., second = 0., hole = 0.;
          if (vPiece.w < .5) {
            ${design.dark}
            ${design.lights}
            ${design.livery?.body ?? ""}
            if (${arches}) ${o.simple ? "{ black = 1.; white = red = 0.; }" : "discard;"}
          } else if (vPiece.w < 1.5) {
            ${design.windows}
            ${design.livery?.cabin ?? ""}
          }
          ${design.livery ? `diffuseColor.rgb = mix(diffuseColor.rgb, ${design.livery.color}, clamp(second, 0., 1.));` : ""}
          pane = max(pane, hole);
          float plastic = max(black, seam) * (1. - pane);
          diffuseColor.rgb = mix(mix(diffuseColor.rgb, vec3(.006), max(plastic, pane)), vPiece.rgb, part);
          ${
            o.dirt
              ? `{
                  float low = smoothstep(.62, .15, q.y) * ${o.dirt.toFixed(2)};
                  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.16, .14, .12), low * (1. - pane));
                }`
              : ""
          }
        `,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        "#include <roughnessmap_fragment>\nroughnessFactor = mix(mix(mix(mix(roughnessFactor, .5, plastic), .03, pane), 1., hole), .45, part);",
      )
      .replace(
        "#include <metalnessmap_fragment>",
        "#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor * (1. - max(plastic, pane)), .35, part);",
      )
      .replace(
        "#include <emissivemap_fragment>",
        /* glsl */ `
          #include <emissivemap_fragment>
          totalEmissiveRadiance += vec3(1., .95, .86) * white * lamps2.x + vec3(1., .035, .015) * red * lamps2.y
            + vec3(1., .36, .03) * max(white, red) * smoothstep(${(d.track - 0.16).toFixed(2)}, ${(d.track - 0.04).toFixed(2)}, az) * lamps2.z;
          ${withInside ? `if (pane > .5) totalEmissiveRadiance += throughGlass(vCar, normalize(vCar - vEye), 1. - night) * ${interior.glass.toFixed(2)};` : ""}
        `,
      );
    if (!o.simple)
      s.fragmentShader = s.fragmentShader.replace(
        "#include <lights_physical_fragment>",
        "#include <lights_physical_fragment>\nmaterial.clearcoat *= (1. - plastic) * (1. - part) * (1. - hole);",
      );
  };
  return applyLighting(m, { mobile: o.moving });
}

/** Tires, rims, brakes and the seats: each vertex has its color. */
export const colored = (moving: boolean, roughness = 0.45, metalness = 0.35) =>
  applyLighting(new THREE.MeshStandardMaterial({ vertexColors: true, roughness, metalness, userData: { vanishes: moving } }), { mobile: moving });
