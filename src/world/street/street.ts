import * as THREE from "three";
import type { Zone } from "../../data/zone.ts";
import { parkedBike, shadowBike } from "../../game/bike.ts";
import type { Disc, Obstacles } from "../../game/obstacles.ts";
import { applyLighting } from "../../rendering/atmosphere.ts";
import type { Source } from "../../rendering/glints.ts";
import { inFrame, type V2 } from "../../shared/coordinates.ts";
import { d2, inRing, projected } from "../../shared/geometry.ts";
import { rand } from "../../shared/random.ts";
import { box, cylinder, drawing, type Pose, panel, parts, repeat, text } from "../helpers3d.ts";
import { heightOf, type Kind, parkedCars, TINTS } from "../life/cars/traffic-cars.ts";
import { GIVES_WAY } from "./breakables.ts";
import { empties, LAMP, type LampSurvey, lampPost, pose as placeFurniture, planMaterial } from "./furniture.ts";
import { closest, crossed, footpaths, type Line, streets } from "./network.ts";
import { Placing } from "./placing.ts";
import { type BadSign, buildRoadSigns, judge } from "./road-signs.ts";
import { placeShelters, type Shelter } from "./shelter.ts";
import type { Storefront } from "./shopfronts.ts";
import { erect, type Mat } from "./signs.ts";
import { drawTramShelters, platforms, type ShelterSurvey, tramShelters } from "./tram-stop.ts";

/** Two plans of the district are never closer than this, in meters. */
const ONE_PLAN = 25;
/** A sidewalk runs along a building when one stands this close, in meters. */
const SIDEWALK = 12;
/** Meters between two docks of a bike station, and between two bike stands. */
const DOCK = 0.85;
const STAND = 0.95;

export interface Light {
  p: V2;
  axis: number;
}
/** Dock of a station: where the bike stands, its direction, and whether there is one. */
export interface Place {
  p: V2;
  heading: number;
  taken: boolean;
  display: (yes: boolean) => void;
}
export interface Station {
  p: V2;
  name: string;
  places: Place[];
}
export interface Scenery {
  group: THREE.Group;
  discs: Disc[];
  lights: Light[];
  green: (f: Light, t: number) => 0 | 1 | 2;
  animate: (t: number, night: number) => void;
  /** Every road sign, and those that a driver would find misplaced. */
  signs: Mat[];
  badSigns: () => BadSign[];
  passages: V2[];
  station: Station[];
  lamps: [number, number, number][];
  shops: { p: V2; heading: number; name: string }[];
  /** Where cars are repaired. */
  workshops: V2[];
  shelters: V2[] /** Shelters and benches, to seat people. */;
  shelterPoses: Pose[];
  seats: Pose[];
  watch: (here: THREE.Vector3, F: THREE.Frustum) => void;
  /** Cars parked along the street, that somebody can drive away. */
  parked: Pick<ReturnType<typeof parkedCars>, "within" | "remove">;
  visibleLenses: (t: number) => Source[];
}

/** Everything along the carriageway. `lights`: brush of the night light map. `cars`: parking surveyed by LiDAR [x, z, heading, height]. */
export function buildStreet(
  zone: Zone,
  panels: number[][],
  cars: number[][],
  walls: Obstacles,
  ground: (x: number, z: number) => number,
  trams: Line[],
  trees: number[][],
  lightSpots: (x: number, z: number, r: number, hue: number, force: number) => void,
  mobile: boolean,
  road: (x: number, z: number) => number,
  supports: { p: number[][]; side: number }[] = [],
  storefronts: Storefront[] = [],
  realLamps: LampSurvey[] = [],
  bins: [number, number, number, string][] = [],
  /** Doors and shop windows: x, height, z. */
  sills: number[][] = [],
  tramStops: ShelterSurvey[] = [],
  zebras: { p: V2; half: number }[] = [],
): Scenery {
  /** Nearest retaining wall: foot, direction, and normal toward the upper ground. */
  const wall = (p: V2) => {
    let r = { d: 99, q: p, heading: 0, n: [0, 0] as V2 };
    for (const s of supports)
      for (let i = 1; i < s.p.length; i++) {
        const a = s.p[i - 1];
        const b = s.p[i];
        const ex = b[0] - a[0];
        const ez = b[1] - a[1];
        const l = Math.hypot(ex, ez) || 1;
        const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * ex + (p[1] - a[1]) * ez) / (l * l)));
        const q: V2 = [a[0] + ex * t, a[1] + ez * t];
        const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
        if (d < r.d) {
          const c = a[3] > a[2] ? s.side : -s.side;
          r = { d, q, heading: Math.atan2(ez, ex) + (c > 0 ? Math.PI : 0), n: [(ez / l) * c, (-ex / l) * c] };
        }
      }
    return r;
  };
  const group = new THREE.Group();
  const R = streets(zone);
  const RC = R.filter((street) => street.road);
  const placing = new Placing(zone.frame, walls, road, trams, RC, (p) => ground(...p));
  const { discs } = placing;
  const random = rand(8);
  const inside = (p: V2) => inFrame(p, zone.frame, 3);
  const std = (o: THREE.MeshStandardMaterialParameters = {}) =>
    applyLighting(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.2, ...o }));
  const slabs = platforms(zone, ground);
  const pose = (p: V2, heading = 0, dy = 0): Pose => ({
    x: p[0],
    y: (slabs.find((s) => inRing(p, s.pts))?.top ?? ground(...p)) + dy,
    z: p[1],
    heading,
  });
  const onTram = (p: V2, d: number) => placing.onTram(p, d);
  const isFree = (p: V2, r = 0.5) => placing.isFree(p, r);
  const onRoad = (p: V2, r = 0) => placing.onRoad(p, r);
  const trot = (p: V2, m = 0.4) => closest(p, RC).d > closest(p, RC).r.l / 2 + m;
  const nodeList = zone.osm
    .filter((o) => o.pts.length === 1)
    .map((o) => ({ p: o.pts[0], t: o.tags }))
    .filter((o) => inside(o.p));
  for (const a of trees) if (a[3] > 4) discs.push([a[0], a[2], 0.28]);
  /** Nearest sidewalk edge, on the side of the point. */
  const edge = (p: V2, m = 0.9): { p: V2; heading: number } => {
    const k = closest(p, RC);
    const s = -Math.sin(k.heading) * (p[0] - k.q[0]) + Math.cos(k.heading) * (p[1] - k.q[1]) >= 0 ? 1 : -1;
    const w = Math.max(k.d, k.r.l / 2 + m);
    return {
      p: placing.offRoad([k.q[0] - Math.sin(k.heading) * w * s, k.q[1] + Math.cos(k.heading) * w * s]),
      heading: s > 0 ? k.heading - Math.PI / 2 : k.heading + Math.PI / 2,
    };
  };
  const mat: [THREE.BufferGeometry, number][] = [[cylinder(0.035, 0.035, 2.6), 0x8a8f93]];
  const post = parts(mat);
  const metal = std({ roughness: 0.4, metalness: 0.7 });
  const M = empties();
  // Street lamps: those read on the aerial photo first; elsewhere no public data, so one every 28 m along named streets.
  const lamps: Pose[] = [];
  const light = (p: V2, heading: number, high = LAMP.high) => {
    const e = high / LAMP.high;
    lamps.push({ ...pose(p, heading), e });
    placing.take(p, 0.16, GIVES_WAY.lamp);
    lightSpots(p[0] + Math.cos(heading) * LAMP.arm * e, p[1] + Math.sin(heading) * LAMP.arm * e, 16 * e, 0xffdcb8, 1);
  };
  for (const { p, heading, h } of realLamps) light(p, heading, h);
  /** Along a street whose lamps are known, none is made up between them. */
  const known = (p: V2) => realLamps.some((l) => d2(l.p, p) < 25);
  for (const street of RC)
    if (street.name) {
      let s = 9;
      let side = 1;
      for (let i = 1; i < street.pts.length; i++) {
        const [a, b] = [street.pts[i - 1], street.pts[i]];
        const L = d2(a, b);
        const c = Math.atan2(b[1] - a[1], b[0] - a[0]);
        for (; s < L; s += 28, side = street.doubled ? -side : 1) {
          const w = street.l / 2 + 1;
          const p: V2 = placing.offRoad([a[0] + Math.cos(c) * s - Math.sin(c) * w * side, a[1] + Math.sin(c) * s + Math.cos(c) * w * side]);
          if (onRoad(p) || known(p) || !isFree(p, 0.45) || onTram(p, 2.2) || !trot(p, 0.3) || lamps.some((q) => d2(p, [q.x, q.z]) < 17)) continue;
          light(p, c - (Math.PI / 2) * side);
        }
        s -= L;
      }
    }
  const lampGlass = new THREE.MeshStandardMaterial({ color: 0xc9c4b6, roughness: 0.25, emissive: 0xffc98e, emissiveIntensity: 0 });
  if (lamps.length) {
    const c = lampPost();
    group.add(repeat(c.mat, std({ roughness: 0.42, metalness: 0.35 }), lamps), repeat(c.pane, lampGlass, lamps, false));
  }

  // Street name plates: real names, on the facade closest to each junction.
  const nodes = new Map<string, { p: V2; names: Map<string, number>; n: number }>();
  for (const street of RC)
    for (const [i, j] of [
      [0, 1],
      [street.pts.length - 1, street.pts.length - 2],
    ]) {
      const p = street.pts[i];
      const k = `${Math.round(p[0])},${Math.round(p[1])}`;
      const o = nodes.get(k) ?? { p, names: new Map(), n: 0 };
      nodes.set(k, o);
      o.n++;
      if (street.name) o.names.set(street.name, Math.atan2(street.pts[j][1] - p[1], street.pts[j][0] - p[0]));
    }
  const F = panels
    .map((q) => ({
      a: [q[1] / 100, q[2] / 100] as V2,
      b: [q[3] / 100, q[4] / 100] as V2,
      ground: q[5] / 100,
      H: Math.min(q[6], q[7]) / 100,
      partyWall: q[10] / 100,
      bat: q[0],
    }))
    .filter((f) => d2(f.a, f.b) > 1.6 && f.H > 3.4 && f.partyWall < 1);
  /** Foot of a facade where one walks: on a slope, it is higher than the lowest corner of the building. `n`: where the facade looks. */
  const footAt = (f: { ground: number }, p: V2, n: number) =>
    Math.max(f.ground, Math.min(...[0.7, 1.5].map((d) => ground(p[0] + Math.cos(n) * d, p[1] + Math.sin(n) * d))));
  /** Far enough from the wall to pass in front of its moldings. */
  const PLATE = 0.08;
  const plates = new Map<string, Pose[]>();
  for (const o of nodes.values())
    if (o.n >= 3)
      for (const [name, heading] of o.names) {
        let m: { d: number; p: V2; heading: number; y: number } | null = null;
        for (const f of F) {
          const c = Math.atan2(f.b[1] - f.a[1], f.b[0] - f.a[0]);
          if (Math.abs(Math.sin(c - heading)) > 0.35) continue;
          const k = projected(o.p, f.a, f.b);
          const L = d2(f.a, f.b);
          const s = Math.max(0.8, Math.min(L - 0.8, d2(f.a, k.q)));
          const p: V2 = [f.a[0] + ((f.b[0] - f.a[0]) * s) / L, f.a[1] + ((f.b[1] - f.a[1]) * s) / L];
          const d = d2(o.p, p);
          const n = c + Math.PI / 2;
          if (d < 24 && (!m || d < m.d)) m = { d, p: [p[0] + Math.cos(n) * PLATE, p[1] + Math.sin(n) * PLATE], heading: n, y: footAt(f, p, n) };
        }
        if (m) {
          const l = plates.get(name) ?? plates.set(name, []).get(name)!;
          if (!l.some((q) => d2([q.x, q.z], m!.p) < 9)) l.push({ x: m.p[0], y: m.y + 2.95, z: m.p[1], heading: m.heading });
        }
      }
  for (const [name, l] of plates) {
    const [, type, rest] = name.match(/^(\S+(?: de la| de| des| du)?)\s+(.*)$/) ?? [name, "", name];
    const texture = drawing(1, 0.62, 300, (context, L, H) => {
      context.fillStyle = "#1f6b45";
      context.fillRect(0, 0, L, H);
      context.fillStyle = "#143d86";
      context.fillRect(L * 0.03, L * 0.03, L * 0.94, H - L * 0.06);
      context.fillStyle = "#fff";
      text(context, type.toUpperCase(), L / 2, H * 0.27, H * 0.19, L * 0.86);
      text(context, rest.toUpperCase(), L / 2, H * 0.6, H * 0.31, L * 0.88);
    });
    group.add(panel(texture, 0.95, 0.59, l, { luminous: 0.03 }));
  }

  const passages = nodeList.filter((o) => o.t.highway === "crossing" && o.t["crossing:markings"] !== "no").map((o) => o.p);
  const lights: Light[] = [];
  const pf: Pose[] = [];
  /** A street can be wider than the map says: a light left on it moves to the right of its traffic, sideways or else to the closest curb. */
  const besideRoad = (p: V2, heading: number): V2 => {
    if (!onRoad(p)) return p;
    // Past a wall it is no longer the sidewalk, but the inside of a building.
    const stands = (q: V2) => !onRoad(q) && isFree(q, 0.2) && !onTram(q, 1.8) && walls.isFree(p, q);
    const toward = (angle: number): V2 => [Math.cos(heading + angle), Math.sin(heading + angle)];
    // From where the traffic comes to where it goes: of two curbs as close, the one before the crossing wins.
    const around = Array.from({ length: 13 }, (_, i) => toward(Math.PI - (i * Math.PI) / 12));
    return placing.behindCurb(p, [toward(Math.PI / 2)], 12, stands) ?? placing.behindCurb(p, around, 12, stands) ?? p;
  };
  for (const o of nodeList)
    if (o.t.highway === "traffic_signals" || (o.t.highway === "crossing" && o.t.crossing === "traffic_signals")) {
      const k = closest(o.p, RC);
      if (k.d > 7 || lights.some((f) => d2(f.p, k.q) < 9)) continue;
      lights.push({ p: k.q, axis: k.heading });
      for (const s of k.r.doubled ? [1, -1] : [k.r.direction === "Sens inverse" ? -1 : 1]) {
        const c = k.heading + (s > 0 ? 0 : Math.PI);
        const p = besideRoad(
          [k.q[0] - Math.cos(c) * 2.5 - Math.sin(c) * (k.r.l / 2 + 0.65), k.q[1] - Math.sin(c) * 2.5 + Math.cos(c) * (k.r.l / 2 + 0.65)],
          c,
        );
        if (!placing.fits(p, 0.2)) continue; // no sidewalk around: rather no light than one in the middle of the street
        pf.push({ ...pose(p, c + Math.PI), tint: lights.length - 1 });
        placing.take(p, 0.12, GIVES_WAY.light);
      }
    }
  const lenses: THREE.InstancedMesh[] = [];
  if (pf.length) {
    const P = pf.map(({ tint: _, ...p }) => p);
    group.add(
      repeat(
        parts([
          [cylinder(0.06, 0.05, 3.3), 0x2c3134],
          [box(0.2, 0.86, 0.28, 0.02, 2.95, 0), 0x16181a],
          ...[3.22, 2.95, 2.68].map((y): [THREE.BufferGeometry, number] => [
            new THREE.CylinderGeometry(0.12, 0.12, 0.16, 12, 1, true, 0.6, 5.1)
              .rotateZ(Math.PI / 2)
              .rotateX(Math.PI)
              .translate(0.19, y, 0),
            0x0c0d0e,
          ]),
        ]),
        std({ side: THREE.DoubleSide }),
        P,
      ),
    );
    for (const y of [3.22, 2.95, 2.68]) {
      const instances = repeat(
        new THREE.CircleGeometry(0.095, 16).rotateY(Math.PI / 2).translate(0.13, y, 0),
        new THREE.MeshBasicMaterial(),
        P.map((p) => ({ ...p, tint: 0x111111 })),
        false,
      );
      lenses.push(instances);
      group.add(instances);
    }
  }
  /** 0 green, 1 orange, 2 red. Two phases depending on the axis of the street. */
  const axis0 = lights[0]?.axis ?? 0;
  const green = (f: Light, t: number): 0 | 1 | 2 => {
    const k = Math.abs(Math.cos(f.axis - axis0)) > 0.7 ? 0 : 21;
    const u = (t + k) % 42;
    return u < 17 ? 0 : u < 20 ? 1 : 2;
  };
  const halts = nodeList.filter((o) => o.t.highway === "bus_stop");
  const shelters: Shelter[] = [];
  /** Four meters of flat and empty sidewalk. */
  const holdsShelter = (p: V2, heading: number) => {
    const under = [-2, -1, 0, 1, 2].map((k): V2 => [p[0] - Math.sin(heading) * k, p[1] + Math.cos(heading) * k]);
    const heights = under.map((q) => ground(...q));
    return Math.max(...heights) - Math.min(...heights) < 0.25 && under.every((q) => placing.fits(q, 0.8));
  };
  const takeShelter = (p: V2, heading: number) => {
    for (const k of [-1.4, 0, 1.4]) placing.take([p[0] - Math.sin(heading) * k, p[1] + Math.cos(heading) * k], 0.45);
  };
  for (const o of halts) {
    const b = edge(o.p, 1.5);
    if (onTram(b.p, 2.6)) continue;
    const beside = (back: number, side: number): V2 => [
      b.p[0] - Math.cos(b.heading) * back - Math.sin(b.heading) * side,
      b.p[1] - Math.sin(b.heading) * back + Math.cos(b.heading) * side,
    ];
    const spot = [0, 2, -2, 4, -4].map((side) => beside(1.1, side)).find((p) => holdsShelter(p, b.heading));
    if (spot) {
      shelters.push({ ...pose(spot, b.heading), name: o.t.name ?? "Bus", tram: false });
      takeShelter(spot, b.heading);
      lightSpots(...spot, 6, 0xdfeaff, 0.8);
    }
    // The shelter already says the name of the stop: a pole in front of it would only hide it.
    const q = spot ? null : placing.near(beside(0.35, 0), 0.1);
    if (!q) continue;
    placing.take(q, 0.08, GIVES_WAY.sign);
    const texture = drawing(1.1, 0.34, 260, (context, L, H) => {
      context.fillStyle = "#f3f4f2";
      context.fillRect(0, 0, L, H);
      context.fillStyle = "#11508f";
      context.fillRect(0, 0, L * 0.2, H);
      context.fillStyle = "#fff";
      text(context, "BUS", L * 0.1, H * 0.53, H * 0.4, L * 0.17);
      context.fillStyle = "#14202c";
      text(context, (o.t.name ?? "Arrêt").replace(" - ", " · "), L * 0.6, H * 0.53, H * 0.42, L * 0.74);
    });
    for (const s of [0, Math.PI])
      group.add(
        panel(
          texture,
          1.1,
          0.34,
          [
            {
              ...pose(q, b.heading + Math.PI / 2 + s, 2.55),
              x: q[0] + Math.cos(b.heading + Math.PI / 2 + s) * 0.05 + Math.cos(b.heading) * 0.5,
              z: q[1] + Math.sin(b.heading + Math.PI / 2 + s) * 0.05 + Math.sin(b.heading) * 0.5,
            },
          ],
          { luminous: 0.25 },
        ),
      );
    group.add(repeat(post, metal, [pose(q)]));
  }
  for (const { p, heading, y, long } of tramShelters(zone, trams, ground, tramStops)) {
    const name = nodeList.filter((o) => o.t.railway === "tram_stop").sort((a, b) => d2(a.p, p) - d2(b.p, p))[0]?.t.name ?? "Tram";
    if (!long && !isFree(p, 0.6)) continue;
    shelters.push({ x: p[0], y, z: p[1], heading, name, tram: true, long });
    takeShelter(p, heading);
    lightSpots(...p, 7, 0xdfeaff, 0.9);
  }
  const signs = buildRoadSigns(
    zone,
    RC,
    placing,
    shelters.map((v): V2 => [v.x, v.z]),
  );
  /** Lit lenses of the traffic lights, for their glint. */
  const visibleLenses = (t: number): Source[] =>
    pf.map((p) => {
      const e = green(lights[p.tint!], t);
      const c = Math.cos(p.heading ?? 0);
      const s = Math.sin(p.heading ?? 0);
      return {
        x: p.x + c * 0.16,
        y: p.y + [2.68, 2.95, 3.22][e],
        z: p.z + s * 0.16,
        r: 0.24,
        c: (
          [
            [0.1, 1.8, 0.7],
            [2, 1, 0.08],
            [2.2, 0.08, 0.04],
          ] as [number, number, number][]
        )[e],
        dx: c,
        dy: 0,
        dz: s,
      };
    });
  const shelterRows = [
    placeShelters(
      shelters.filter((s) => !s.tram),
      planMaterial(zone),
    ),
    drawTramShelters(
      shelters.filter((s) => s.tram),
      zone,
    ),
  ];
  for (const row of shelterRows) group.add(row.group);

  // Shops: real type (OpenStreetMap), generic made-up sign, without any brand.
  const shops: { p: V2; heading: number; name: string }[] = [];
  const stores: Pose[] = [];
  const neons: THREE.MeshStandardMaterial[] = [];
  // A sign hangs above the door and the windows of its shop, never above a blank wall.
  for (const { sign: me, kind: k, front } of storefronts) {
    if (!front) continue;
    const { heading: n, board, awning } = front;
    const { wide: w, tall } = board;
    const [x, foot, z] = front.at;
    const c = n - Math.PI / 2;
    const p: V2 = [x, z];
    const above = foot + board.y;
    shops.push({ p, heading: n, name: me.name });
    const hex = (v: number) => `#${v.toString(16).padStart(6, "0")}`;
    const texture = drawing(w, tall, 160, (context, W, H) => {
      context.fillStyle = hex(me.board);
      context.fillRect(0, 0, W, H);
      context.fillStyle = "#fbf4e6";
      text(context, me.name, W / 2, H * 0.54, H * 0.62, W * 0.86, "700 {}px Georgia, 'Times New Roman', serif");
    });
    const texture2 = drawing(w, tall, 160, (context, W, H) => {
      context.fillStyle = "#000";
      context.fillRect(0, 0, W, H);
      context.shadowColor = hex(me.glow);
      context.shadowBlur = H * 0.25;
      context.fillStyle = hex(me.glow);
      text(context, me.name, W / 2, H * 0.54, H * 0.62, W * 0.86, "700 {}px Georgia, 'Times New Roman', serif");
    });
    const material = new THREE.MeshStandardMaterial({
      map: texture,
      emissive: 0xffffff,
      emissiveMap: texture2,
      emissiveIntensity: 0,
      roughness: 0.9,
    });
    neons.push(material);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.1, tall, w), new THREE.MeshStandardMaterial({ color: me.board, roughness: 0.9 }));
    mesh.add(new THREE.Mesh(new THREE.PlaneGeometry(w, tall).rotateY(Math.PI / 2).translate(0.0506, 0, 0), material));
    mesh.position.set(p[0] + Math.cos(n) * (board.out + 0.04), above, p[1] + Math.sin(n) * (board.out + 0.04));
    mesh.rotation.y = -n;
    group.add(mesh);
    lightSpots(p[0] + Math.cos(n) * 1.8, p[1] + Math.sin(n) * 1.8, 8, me.glow, 1);
    const dr: V2 = [p[0] - Math.cos(c) * (w / 2 - 0.1) + Math.cos(n) * 0.55, p[1] - Math.sin(c) * (w / 2 - 0.1) + Math.sin(n) * 0.55];
    const cross = k === "pharmacy";
    const texture3 = drawing(0.8, 0.8, 200, (context, W, H) => {
      context.fillStyle = "#08090b";
      context.fillRect(0, 0, W, H);
      context.fillStyle = context.strokeStyle = hex(me.glow);
      context.shadowColor = hex(me.glow);
      context.shadowBlur = 16;
      if (cross) {
        context.fillRect(W * 0.36, H * 0.12, W * 0.28, H * 0.76);
        context.fillRect(W * 0.12, H * 0.36, W * 0.76, H * 0.28);
      } else {
        context.lineWidth = W * 0.035;
        context.strokeRect(W * 0.09, H * 0.09, W * 0.82, H * 0.82);
        // On the small square sign, whole words, one under the other.
        const words = me.name
          .split(" ")
          .filter((w) => w.length > 2 || me.name.length < 8)
          .slice(0, 3);
        words.forEach((w, i) => {
          text(context, w, W / 2, H * (0.5 + (i - (words.length - 1) / 2) * 0.24), H * 0.2, W * 0.72);
        });
      }
    });
    const material2 = new THREE.MeshStandardMaterial({
      map: texture3,
      emissive: 0xffffff,
      emissiveMap: texture3,
      emissiveIntensity: 0.25,
      roughness: 0.4,
    });
    neons.push(material2);
    const mesh2 = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.75, 0.09), material2);
    mesh2.position.set(dr[0], Math.min(above + tall / 2 + 0.56, foot + front.high - 0.5), dr[1]);
    mesh2.rotation.y = -n;
    mesh2.castShadow = true;
    group.add(mesh2);
    // Its low edge stays above heads.
    const headroom = board.y - tall / 2 - 0.56;
    if (!awning && headroom > 1.95 && /bakery|convenience|grocer|butcher|cafe|restaurant|fast_food|florist|bar/.test(k))
      stores.push({ x: p[0], y: above - tall / 2, z: p[1], heading: n, e: Math.min(1.25, w / 3.4), tint: me.board });
  }
  if (stores.length) {
    const geometry = parts([
      [new THREE.BoxGeometry(1.25, 0.03, 3.4).rotateZ(-0.38).translate(0.62, -0.24, 0), 0xffffff],
      [box(0.03, 0.2, 3.4, 1.2, -0.56, 0), 0xffffff],
      ...[-1.36, -0.68, 0, 0.68, 1.36].map((k): [THREE.BufferGeometry, number] => [
        new THREE.BoxGeometry(1.255, 0.036, 0.34).rotateZ(-0.38).translate(0.62, -0.238, k),
        0xf2e8d5,
      ]),
    ]);
    group.add(repeat(geometry, std({ roughness: 0.9, metalness: 0, side: THREE.DoubleSide }), stores));
  }

  // Parked cars: positions, directions and heights from the LiDAR survey; model and tint drawn at random.
  const poses: V2[] = [];
  const parked = cars.flatMap(([x, zz, heading, H, small]) => {
    const p: V2 = [x, zz];
    const k = closest(p, RC);
    if (
      !inside(p) ||
      k.d < (k.r.doubled ? 3.1 : 2.2) ||
      onTram(p, 2.6) ||
      passages.some((q) => d2(q, p) < 4) ||
      (!small &&
        poses.some((q) => {
          const e = d2(q, p);
          const l = Math.abs(-(p[0] - q[0]) * Math.sin(heading) + (p[1] - q[1]) * Math.cos(heading));
          return e < 2.1 || (e < 5.0 && l < 1.25);
        })) ||
      [-1.5, 0, 1.5].some((e) => discs.some((q) => q[2] < 0.4 && d2([x + Math.cos(heading) * e, zz + Math.sin(heading) * e], [q[0], q[1]]) < 0.95))
    )
      return [];
    poses.push(p);
    const draw = H < 1.5 && !small ? random() : 1;
    const kind: Kind = small || H > 2.02 ? "van" : draw < 0.24 ? "sedan" : draw < 0.42 ? "estate" : "hatchback";
    const a = closest(p, RC);
    const s = -Math.sin(a.heading) * (x - a.q[0]) + Math.cos(a.heading) * (zz - a.q[1]) >= 0 ? 1 : -1;
    const direction = small
      ? 0
      : Math.abs(Math.cos(heading - a.heading)) > 0.8 && k.d < 7
        ? Math.cos(heading - a.heading) * s > 0
          ? 0
          : Math.PI
        : random() < 0.5
          ? 0
          : Math.PI;
    const c = heading + direction;
    const around = [-1.35, 0, 1.35].map((e): Disc => [x + Math.cos(c) * e, zz + Math.sin(c) * e, 0.95]);
    discs.push(...around);
    return [
      {
        x,
        y: ground(x, zz),
        z: zz,
        heading: c,
        slope: Math.atan2(ground(x + Math.cos(c) * 1.4, zz + Math.sin(c) * 1.4) - ground(x - Math.cos(c) * 1.4, zz - Math.sin(c) * 1.4), 2.8),
        kind,
        tint: kind === "van" && random() < 0.7 ? 0xecedea : TINTS[Math.floor(random() * TINTS.length)],
        tall: small ? 0.78 : Math.max(0.94, Math.min(1.1, H / heightOf(kind))),
        long: small ? 0.74 : 1,
        wide: small ? 0.9 : 1,
        discs: around,
      },
    ];
  });
  const rows = parkedCars(parked, mobile);
  group.add(rows.group);

  // Shared bike stations: real position and number of docks.
  let docked: THREE.InstancedMesh | null = null;
  const station: Station[] = [];
  const markers: Pose[] = [];
  const bikes: Pose[] = [];
  for (const s of zone.stations) {
    const c0 = s.p;
    if (!inside(c0)) continue;
    const ms = wall(c0);
    const onWall = ms.d < 3.5;
    const n = Math.min(26, s.places);
    const places: Place[] = [];
    station.push({ p: c0, name: s.name, places });
    const along = [closest(c0, RC).heading, closest(c0, R).heading].flatMap((h) => [h, h + Math.PI / 2]);
    const { places: docks, heading } = onWall
      ? {
          heading: ms.heading,
          places: Array.from({ length: n }, (_, i): V2 => {
            const u = (i - n / 2) * DOCK;
            const { q, n: up } = wall([c0[0] + Math.cos(ms.heading) * u, c0[1] + Math.sin(ms.heading) * u]);
            return [q[0] + up[0] * 1.35, q[1] + up[1] * 1.35];
          }).filter((p) => placing.fits(p, 0.3)),
        }
      : placing.row(c0, n, DOCK, 0.3, along, 1.4);
    for (const p of docks) {
      markers.push(pose(p, heading + Math.PI / 2));
      placing.take(p, 0.2);
      const taken = random() < 0.6;
      const pv: V2 = [p[0] - Math.sin(heading) * 0.75, p[1] + Math.cos(heading) * 0.75];
      const k = bikes.length;
      bikes.push({ ...pose(pv, heading - Math.PI / 2), e: taken ? 1 : 0.0001 });
      places.push({
        p: pv,
        heading: heading - Math.PI / 2,
        taken,
        display: (yes) => {
          const instances = docked!;
          const matrix = new THREE.Matrix4();
          instances.setMatrixAt(
            k,
            matrix.compose(
              new THREE.Vector3(pv[0], ground(...pv), pv[1]),
              new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2 - heading),
              new THREE.Vector3().setScalar(yes ? 1 : 0.0001),
            ),
          );
          instances.instanceMatrix.needsUpdate = true;
          places.find((q) => q.p === pv)!.taken = yes;
        },
      });
    }
    lightSpots(...c0, 8, 0xe8f2ff, 0.6);
  }
  if (markers.length)
    group.add(
      repeat(
        parts([
          [box(0.16, 0.78, 0.3, 0, 0.39, 0), 0x3b4144],
          [box(0.17, 0.12, 0.24, 0, 0.72, 0), 0x2f8f6b],
        ]),
        metal,
        markers,
      ),
    );
  // Furniture at OpenStreetMap positions.
  const toward = (p: V2) => {
    const k = closest(p, RC);
    return Math.atan2(k.q[1] - p[1], k.q[0] - p[0]);
  };
  const place = (l: Pose[], p: V2, heading: number, r: number, breaks?: number) => {
    l.push(pose(p, heading));
    placing.take(p, r, breaks);
  };
  for (const o of nodeList) {
    const a = o.t.amenity ?? "";
    const R0: Record<string, [Pose[], number, number, number?]> = {
      waste_basket: [M.bins, 0.3, 0.3, GIVES_WAY.bin],
      post_box: [M.letters, 0.3, 0.3, GIVES_WAY.letterBox],
      bench: [M.benches, 0.75, 0.5],
      drinking_water: [M.fountains, 0.4, 0.3],
      vending_machine: [M.machines, 0.55, 0.45],
    };
    const q =
      R0[a] ??
      (o.t.tourism === "information" ? [M.plans, 0.55, 0.45] : null) ??
      (a === "recycling" ? [closest(o.p, RC).d < 14 && !onTram(o.p, 14) ? M.glass : M.markers, 1, 0.95] : null);
    if (!q) continue;
    // The map counts every face of a panel: one plan per place is enough.
    if (q[0] === M.plans && M.plans.some((m) => d2([m.x, m.z], o.p) < ONE_PLAN)) continue;
    const p = placing.near(o.p, q[1]);
    if (p) place(q[0], p, toward(p), q[2], q[3]);
  }
  for (const o of nodeList)
    if (o.t.railway === "signal" && trams.some((line) => line.chainage(o.p).d < 6)) {
      const l = trams.map((line) => ({ t: line, k: line.chainage(o.p) })).sort((a, b) => a.k.d - b.k.d)[0];
      // Along the track, away from the street that crosses it.
      for (const shift of [0, 2, -2, 4, -4, 6, -6, 8, -8]) {
        const q = l.t.en(l.k.s + shift);
        const s = -Math.sin(q.heading) * (o.p[0] - q.x) + Math.cos(q.heading) * (o.p[1] - q.z) > 0 ? 1 : -1;
        const p: V2 = [q.x - Math.sin(q.heading) * 1.95 * s, q.z + Math.cos(q.heading) * 1.95 * s];
        if (onRoad(p) || !isFree(p, 0.15)) continue;
        M.signals.push(pose(p, q.heading + Math.PI));
        placing.take(p, 0.12, GIVES_WAY.signal);
        break;
      }
    }
  for (const o of nodeList)
    if (o.t.barrier === "lift_gate") {
      // On a path, it only keeps cars out: the player keeps this way through.
      if (zone.osm.some((w) => /^(footway|path|cycleway|pedestrian)$/.test(w.tags.highway ?? "") && w.pts.some((q) => d2(q, o.p) < 0.5))) continue;
      const k = closest(o.p, R);
      const p = placing.offRoad([k.q[0] - Math.sin(k.heading) * (k.r.l / 2 + 0.3), k.q[1] + Math.cos(k.heading) * (k.r.l / 2 + 0.3)]);
      if (onRoad(p)) continue;
      M.rails.push(pose(p, k.heading + Math.PI));
      placing.take(p, 0.3, GIVES_WAY.fence);
    }
  for (const o of nodeList)
    if (o.t.amenity === "bicycle_parking") {
      const n = Math.min(14, Math.ceil(Number(o.t.capacity ?? 6) / 2));
      const along = closest(o.p, R).heading;
      const { places: stands, heading: c } = placing.row(o.p, n, STAND, 0.35, [along, along + Math.PI / 2]);
      for (const p of stands) {
        place(M.hoops, p, c, 0.3);
        if (random() < 0.45) bikes.push(pose([p[0] + Math.cos(c) * 0.16, p[1] + Math.sin(c) * 0.16], c + Math.PI / 2));
      }
    }
  let sortBikes = (_: THREE.Vector3, __: THREE.Frustum) => {};
  if (bikes.length) {
    // up close the full bike, farther its colored silhouette, thirty times lighter; the shadow always comes from the silhouette
    const instances = repeat(shadowBike(), metal, bikes);
    docked = instances;
    instances.layers.set(1);
    const l = [parkedBike(), shadowBike(true)].map((geometry) => {
      const instances = repeat(geometry, std({ roughness: 0.4, metalness: 0.3 }), bikes, false);
      instances.frustumCulled = false;
      instances.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      return instances;
    });
    const S = new THREE.Sphere(new THREE.Vector3(), 1.1);
    group.add(instances, ...l);
    sortBikes = (here, F) => {
      const src = instances.instanceMatrix.array as Float32Array;
      const n = [0, 0];
      for (let i = 0; i < bikes.length; i++) {
        const b = i * 16;
        if (Math.abs(src[b + 5]) < 0.5) continue;
        S.center.set(src[b + 12], src[b + 13] + 0.6, src[b + 14]);
        if (!F.intersectsSphere(S)) continue;
        const k = Math.hypot(src[b + 12] - here.x, src[b + 14] - here.z) < 15 ? 0 : 1;
        (l[k].instanceMatrix.array as Float32Array).set(src.subarray(b, b + 16), n[k]++ * 16);
      }
      l.forEach((instances, k) => {
        instances.count = n[k];
        if (n[k]) {
          instances.instanceMatrix.clearUpdateRanges();
          instances.instanceMatrix.addUpdateRange(0, n[k] * 16);
          instances.instanceMatrix.needsUpdate = true;
        }
      });
    };
  }
  /** The map only says that people cross about here: what counts is the paint. */
  const zebraAt = (p: V2) => zebras.filter((zebra) => d2(zebra.p, p) < 9).sort((a, b) => d2(a.p, p) - d2(b.p, p))[0] ?? { p, half: 1.5 };
  const crossings = nodeList.filter((o) => o.t.highway === "crossing").map((o) => zebraAt(o.p));
  /** In the way of those who cross: in line with the paint, from one sidewalk to the other. */
  const inTheWay = (p: V2) =>
    crossings.some((zebra) => {
      if (d2(zebra.p, p) > 14) return false;
      const k = closest(zebra.p, RC);
      const [dx, dz] = [p[0] - zebra.p[0], p[1] - zebra.p[1]];
      const along = Math.abs(dx * Math.cos(k.heading) + dz * Math.sin(k.heading));
      const aside = Math.abs(-dx * Math.sin(k.heading) + dz * Math.cos(k.heading));
      return along < zebra.half + 0.3 && aside < k.r.l / 2 + 2.5;
    });
  // Never in the way of those who cross, nor on a street that starts there.
  for (const o of nodeList)
    if (o.t.barrier === "bollard" && placing.fits(o.p, 0.08) && !inTheWay(o.p)) {
      M.bollards.push(pose(o.p));
      placing.take(o.p, 0.07, GIVES_WAY.bollard);
    }
  // Furniture placed according to common practice, for lack of a survey: posts and barriers that keep cars off a sidewalk beside a crossing, traffic light cabinet, bins of the buildings. Only on a true sidewalk, one that runs along buildings: never on the side of a tram, on an island or in a lawn.
  const side = (k: ReturnType<typeof closest>, s: number, u: number, m: number): V2 =>
    placing.offRoad([
      k.q[0] + Math.cos(k.heading) * u - Math.sin(k.heading) * s * (k.r.l / 2 + m),
      k.q[1] + Math.sin(k.heading) * u + Math.cos(k.heading) * s * (k.r.l / 2 + m),
    ]);
  const paths = footpaths(zone);
  const guarded = new Set<object>();
  const alongBuildings = (p: V2) => F.some((f) => projected(p, f.a, f.b).d < SIDEWALK);
  for (const o of nodeList)
    if (o.t.highway === "crossing" && o.t["crossing:markings"] !== "no") {
      const zebra = zebraAt(o.p);
      if (guarded.has(zebra)) continue;
      guarded.add(zebra);
      const k = crossed(zebra.p, RC, paths);
      if (k.d > 5) continue;
      const signals = o.t.crossing === "traffic_signals";
      for (const s of [1, -1])
        for (const e of [1, -1])
          for (let i = 0; i < (signals ? 3 : 2); i++) {
            const u = e * (zebra.half + (signals ? 1.05 + i * 1.62 : 0.4 + i * 1.5));
            const p = side(k, s, u, 0.42);
            const k2 = closest(p, RC);
            if (
              k2.r !== k.r ||
              Math.abs(k2.d - k.r.l / 2 - 0.42) > 0.35 ||
              onRoad(p) ||
              onTram(p, 5.5) ||
              !alongBuildings(p) ||
              !isFree(p, signals ? 0.8 : 0.2) ||
              nodeList.some((q) => q.t.highway === "bus_stop" && d2(q.p, p) < 9)
            )
              break;
            if (!signals) {
              M.bollards.push(pose(p));
              placing.take(p, 0.07, GIVES_WAY.bollard);
              continue;
            }
            M.fences.push(pose(p, k.heading + Math.PI / 2));
            for (const w of [-0.5, 0, 0.5]) placing.take([p[0] + Math.cos(k.heading) * w, p[1] + Math.sin(k.heading) * w], 0.24, GIVES_WAY.fence);
          }
    }
  for (const [i, f] of lights.entries()) {
    if (lights.findIndex((q) => d2(q.p, f.p) < 40) !== i) continue;
    const p = placing.near(edge([f.p[0] + 2, f.p[1] + 2], 2.2).p, 0.5);
    if (p) place(M.cabinets, p, toward(p), 0.35);
  }
  for (const [x, z, heading, lid] of bins) {
    if (lid === "glass") {
      place(M.glass, [x, z], heading, 0.95);
      continue;
    }
    M.tubs.push({ ...pose([x, z], heading), tint: Number.parseInt(lid.slice(1), 16) });
    placing.take([x, z], 0.34, GIVES_WAY.bin);
  }
  for (const f of F) {
    const L = d2(f.a, f.b);
    const c = Math.atan2(f.b[1] - f.a[1], f.b[0] - f.a[0]);
    const n = c + Math.PI / 2;
    if (L < 7 || f.H < 8 || random() > 0.3) continue;
    const s0 = 1.6 + random() * (L - 5);
    const p0: V2 = [f.a[0] + Math.cos(c) * s0 + Math.cos(n) * 0.5, f.a[1] + Math.sin(c) * s0 + Math.sin(n) * 0.5];
    const k = closest(p0, RC);
    if (!k.r.name || k.d - k.r.l / 2 < 2.6 || k.d > 16 || M.tubs.some((q) => d2([q.x, q.z], p0) < 34)) continue;
    const m = 2 + Math.floor(random() * 3);
    for (let i = 0; i < m; i++) {
      const p: V2 = [p0[0] + Math.cos(c) * i * 0.72, p0[1] + Math.sin(c) * i * 0.72];
      // Nobody leaves a bin in front of a door or a shop window.
      if (!placing.fits(p, 0.36) || sills.some(([x, , z]) => d2(p, [x, z]) < 1.3)) break;
      M.tubs.push({ ...pose(p, n + (random() - 0.5) * 0.22), tint: random() < 0.45 ? 0xd9a514 : random() < 0.7 ? 0x2f6b3f : 0x5b2430 });
      placing.take(p, 0.36, GIVES_WAY.bin);
    }
  }
  group.add(erect(signs.mats, metal), placeFurniture(M, zone));

  const color = new THREE.Color();
  let lastOnes = -1;
  return {
    group,
    visibleLenses,
    watch: (here, F) => {
      rows.watch(here, F);
      sortBikes(here, F);
    },
    parked: rows,
    discs,
    lights,
    green,
    passages,
    station,
    shops,
    shelters: shelters.map((p): V2 => [p.x, p.z]),
    shelterPoses: shelters,
    badSigns: () =>
      judge(
        signs.mats,
        RC,
        placing,
        shelters.map((v): V2 => [v.x, v.z]),
      ),
    workshops: nodeList.filter((o) => /^(car_repair|tyres|motorcycle_repair)$/.test(o.t.shop ?? "")).map((o) => o.p),
    signs: signs.mats,
    seats: M.benches,
    lamps: lamps.map(({ x, y, z, heading = 0, e = 1 }): [number, number, number] => [
      x + Math.cos(heading) * LAMP.arm * e,
      y + (LAMP.high - 0.17) * e,
      z + Math.sin(heading) * LAMP.arm * e,
    ]),
    animate: (t, night) => {
      for (const row of shelterRows) row.night(night);
      lampGlass.emissiveIntensity = night > 0.1 ? 20 + night * 55 : 0;
      neons.forEach((material, i) => {
        material.emissiveIntensity =
          night > 0.1 ? 0.8 + 5 * night * (i % 7 === 3 && Math.sin(t * 23 + i) * Math.sin(t * 3.1 + i) > 0.86 ? 0.2 : 1) : i % 2 ? 0.35 : 0;
      });
      const s = Math.floor(t * 2);
      if (s === lastOnes || !lenses.length) return;
      lastOnes = s;
      pf.forEach((p, i) => {
        const v = green(lights[p.tint!], t);
        [2, 1, 0].forEach((e, k) => {
          lenses[k].setColorAt(
            i,
            e === v
              ? color.setRGB(
                  ...([
                    [0.1, 2.6, 0.9],
                    [3, 1.4, 0.1],
                    [3.2, 0.12, 0.08],
                  ][e] as [number, number, number]),
                )
              : color.set([0x04140c, 0x1a0e02, 0x1a0404][e]),
          );
        });
      });
      for (const instances of lenses) instances.instanceColor!.needsUpdate = true;
    },
  };
}
