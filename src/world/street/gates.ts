import * as THREE from "three";
import type { Obstacles } from "../../game/obstacles.ts";
import { applyLighting } from "../../rendering/atmosphere.ts";
import type { V2 } from "../../shared/coordinates.ts";
import { d2, inPolygon, projected } from "../../shared/geometry.ts";
import { Heap } from "../buildings/buildings.ts";
import { grilleMaterial } from "../buildings/walls.ts";
import { box, parts } from "../helpers3d.ts";

/** A gate of the city: it opens by itself when the player comes near, as with a remote control, and closes behind them. */
export interface Door {
  a: V2;
  b: V2;
  /** Height of the solid panel, then of the ironwork above it or instead of it, in meters. */
  h: number;
  iron: number;
  tint: number;
  /** Two leaves or one that turn, a panel that slides along the fence, a door that rolls up under a ceiling. */
  move: "swing" | "slide" | "lift";
  /** Height of its foot; the ground when it is not given. */
  y?: number;
  /** Convex quad where one must be to open it; without it, anybody who comes near does. */
  approach?: V2[];
  /** Side toward which its leaves always turn; without it, away from whoever comes. */
  turns?: 1 | -1;
}

/** How far somebody is noticed, in meters: a car needs time to stop. */
const REACH = { foot: 2.6, wheels: 8 };
/** Time to open, in seconds, slow enough to be seen moving; for somebody in a hurry, at this speed in m/s, a gate starts sooner and goes twice as fast. */
const TIME = { swing: 2, slide: 3.2, lift: 3.4 };
const HURRY = 14;
/** How long it stays open once nobody is there. */
const WAITS = 2.5;
/** One gets through once it is this open, from 0 to 1. */
const PASSABLE = 0.45;
/** A gate wider than this has two leaves. */
const TWO = 1.9;

interface Leaf {
  shown: THREE.Object3D;
  /** Closed place, and side toward which it turns. */
  rest: THREE.Vector3;
  heading: number;
  turns: 1 | -1;
}
interface State extends Door {
  center: V2;
  wide: number;
  wall: number;
  leaves: Leaf[];
  open: number;
  /** Time since somebody was near. */
  alone: number;
  /** Side of the last person who came: leaves turn away from them. */
  away: 1 | -1;
}

/** One leaf, hinged at x = 0, along +x: frame, panel and bars. */
function drawLeaf(l: number, { h, iron, tint, move }: Door, metal: THREE.Material, bars: THREE.Material) {
  const leaf = new THREE.Group();
  const top = h + iron;
  const pieces: [THREE.BufferGeometry, number][] = [
    [box(0.05, top, 0.05, 0.025, top / 2, 0), tint],
    [box(0.05, top, 0.05, l - 0.025, top / 2, 0), tint],
    [box(l, 0.05, 0.05, l / 2, top - 0.025, 0), tint],
    [box(l, 0.05, 0.05, l / 2, 0.09, 0), tint],
    [box(0.14, 0.025, 0.1, l - 0.16, Math.min(1.02, top - 0.12), 0), 0x20211f],
  ];
  if (h > 0.05) pieces.push([box(l - 0.06, h - 0.1, 0.03, l / 2, h / 2 + 0.04, 0), tint]);
  // The slats of a door that rolls up.
  if (move === "lift") for (let y = 0.3; y < h - 0.1; y += 0.3) pieces.push([box(l - 0.08, 0.025, 0.036, l / 2, y, 0), 0x3c4146]);
  const frame = new THREE.Mesh(parts(pieces), metal);
  frame.castShadow = frame.receiveShadow = true;
  leaf.add(frame);
  if (iron > 0.05) {
    const heap = new Heap(4, 4);
    heap.quad(
      [
        [0, h, 0],
        [l, h, 0],
        [l, top, 0],
        [0, top, 0],
      ],
      [0, 0, 1],
      [
        [0, 0, l, iron],
        [l, 0, l, iron],
        [l, iron, l, iron],
        [0, iron, l, iron],
      ],
      [(tint >> 16) & 255, (tint >> 8) & 255, tint & 255, 25],
    );
    const ironwork = new THREE.Mesh(heap.geo([["what", 4]], [["tint", 4]]), bars);
    ironwork.receiveShadow = true;
    leaf.add(ironwork);
  }
  return leaf;
}

export class Gates {
  readonly group = new THREE.Group();
  private readonly states: State[] = [];

  constructor(
    doors: Door[],
    private readonly walls: Obstacles,
    ground: (x: number, z: number) => number,
  ) {
    this.group.name = "gates";
    if (!doors.length) return;
    const metal = applyLighting(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.35 }));
    const bars = grilleMaterial();
    for (const door of doors) {
      const { a, b, move } = door;
      const wide = d2(a, b);
      if (wide < 0.6) continue;
      const heading = Math.atan2(b[1] - a[1], b[0] - a[0]);
      const y = door.y ?? Math.max(ground(...a), ground(...b));
      const leaves: Leaf[] = [];
      const hang = (l: number, at: V2, angle: number, turns: 1 | -1) => {
        const shown = drawLeaf(l, door, metal, bars);
        shown.position.set(at[0], y, at[1]);
        shown.rotation.y = -angle;
        this.group.add(shown);
        leaves.push({ shown, rest: shown.position.clone(), heading: angle, turns });
      };
      if (move === "swing" && wide > TWO) {
        hang(wide / 2 - 0.01, a, heading, 1);
        hang(wide / 2 - 0.01, b, heading + Math.PI, -1);
      } else hang(wide, a, heading, 1);
      this.states.push({
        ...door,
        center: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
        wide,
        wall: walls.addPanel(a, b, door.h + door.iron),
        leaves,
        open: 0,
        alone: 99,
        away: 1,
      });
    }
  }

  /** `wheels`: the player drives or rides. Returns the gate that starts to move, for its sound. */
  animate(dt: number, player: { x: number; z: number; v: number }, wheels: boolean): V2 | null {
    let starts: V2 | null = null;
    const pace = 1 + Math.min(1, Math.abs(player.v) / HURRY);
    for (const s of this.states) {
      const far = Math.hypot(s.center[0] - player.x, s.center[1] - player.z);
      if (far > 45 && !s.open) continue;
      const near = projected([player.x, player.z], s.a, s.b).d;
      const time = TIME[s.move] / pace;
      const reach = wheels && s.wide > TWO ? REACH.wheels + Math.abs(player.v) * time * PASSABLE : REACH.foot;
      if (near < reach && (!s.approach || inPolygon([player.x, player.z], [s.approach]))) {
        if (s.alone > WAITS && !s.open) {
          starts = s.center;
          const across = -(s.b[1] - s.a[1]) * (player.x - s.a[0]) + (s.b[0] - s.a[0]) * (player.z - s.a[1]);
          s.away = s.turns ?? (across > 0 ? -1 : 1);
        }
        s.alone = 0;
      } else s.alone += dt;
      const before = s.open;
      const wanted = s.alone < WAITS ? 1 : 0;
      s.open = wanted > s.open ? Math.min(1, s.open + dt / time) : Math.max(0, s.open - dt / TIME[s.move]);
      if (s.open === before) continue;
      if (before < PASSABLE !== s.open < PASSABLE) this.walls.lift(s.wall, s.open < PASSABLE);
      this.pose(s);
    }
    return starts;
  }

  private pose({ leaves, open, move, away, wide, h, iron }: State) {
    const t = open * open * (3 - 2 * open);
    for (const { shown, rest, heading, turns } of leaves) {
      if (move === "swing") shown.rotation.y = -heading - t * 1.45 * turns * away;
      else if (move === "slide")
        shown.position.set(rest.x - Math.cos(heading) * wide * 0.96 * t, rest.y, rest.z - Math.sin(heading) * wide * 0.96 * t);
      else {
        // Rolls up on its drum.
        shown.scale.y = 1 - 0.96 * t;
        shown.position.y = rest.y + (h + iron) * 0.96 * t;
      }
    }
  }
}
