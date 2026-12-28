import * as THREE from "three";
import type { Obstacles } from "../../game/obstacles.ts";
import type { Circle } from "../../game/riding.ts";
import { applyLighting } from "../../rendering/atmosphere.ts";
import type { V2 } from "../../shared/coordinates.ts";
import { clamp, d2, inRing, projected, wrapAngle } from "../../shared/geometry.ts";
import { box, cylinder, parts } from "../helpers3d.ts";
import { churn, foamMaterial } from "./foam.ts";
import type { Basin, Waterway } from "./waterway.ts";

/** One leaf that turns: its hinge, and where its other end is when it is closed, then open. */
export interface LockGate {
  hinge: V2;
  closed: V2;
  open: V2;
}
export interface Chamber {
  name: string;
  level: number;
  down: LockGate;
  up: LockGate;
}
export interface LockSurvey {
  /** Top of the lock walls, level of the lower reach and of the upper one. */
  trim: number;
  aval: number;
  upstream: number;
  chambers: Chamber[];
}
/** A boat as the lock keeper sees it. */
export interface Vessel {
  /** What it takes of the water. */
  circles: Circle[];
  /** Somebody holds the helm. */
  manned: boolean;
  /** Where the pilot wants to go, from the helm and the throttle; zero when the engine is idle. */
  wish: V2;
  /** Speed over the water, that a current can change. */
  velocity: V2;
}
type Side = "down" | "up";
const other = (side: Side): Side => (side === "up" ? "down" : "up");

/** Seconds for a gate to turn, and meters per second of a chamber that fills: a real one takes ten minutes. */
const PACE = { gate: 6.5, water: 0.24 };
/** How far from a gate a boat is seen coming, in meters, and how long the pilot pushes toward a gate to have it opened. */
const SEEN = 42;
const PUSH = 0.6;
/** Current that carries a boat away from a gate that needs its place, in m/s: stronger than a pilot in a hurry. */
const CURRENT = 0.9;
/** The keeper does not say the same thing twice within this time, in seconds. */
const REPEATS = 12;
/** Half width of the walkway on top of a gate, and its height over the lock wall. */
const WALKWAY = { half: 0.48, over: 0.12 };
/** What the leaf goes down to under the water of the upper reach: below, the sill is a wall. */
const SILL = 3.4;

interface Door {
  from: number;
  to: number;
  gate: LockGate;
  length: number;
  shown: THREE.Object3D;
  light: THREE.MeshBasicMaterial;
  /** From 0, closed, to 1. */
  open: number;
  /** Obstacles: the closed leaf, the open one, and what keeps walkers out of the gap when there is no walkway. */
  shut: number;
  aside: number;
  gaps: number[];
}
interface State {
  survey: Chamber;
  basin: Basin;
  /** Quad between both gates, and half of its width. */
  ring: V2[];
  half: number;
  doors: Record<Side, Door>;
  /** Side on which the keeper is opening. */
  goal: Side | null;
  /** Where the piloted boat was at the last step. */
  was: Side | "in" | "across" | null;
  pushed: number;
  /** The water is on its way. */
  flows: boolean;
  foam: { down: THREE.Mesh; up: THREE.Mesh };
}

const RED = 0xb8352b;
const WHITE = 0xe9e7df;

/** Railing of the lock keepers: red and white by turns, along +x. */
function railing(l: number, y: number, z: number): [THREE.BufferGeometry, number][] {
  const n = Math.max(1, Math.round(l / 1.05));
  const r: [THREE.BufferGeometry, number][] = [];
  for (let k = 0; k <= n; k++) r.push([cylinder(0.022, 0.022, 1.02, (l * k) / n, y, z, 6), k % 2 ? RED : WHITE]);
  for (let k = 0; k < n; k++) for (const h of [1.02, 0.55]) r.push([box(l / n, 0.045, 0.045, (l * (k + 0.5)) / n, y + h, z), k % 2 ? WHITE : RED]);
  return r;
}

/** Steel leaf hinged at x = 0, along +x: skin, girders, posts at both ends, a walkway on top. */
function leaf(l: number, h: number) {
  const steel = 0x3f4a45;
  const girder = 0x333c38;
  const p: [THREE.BufferGeometry, number][] = [
    [box(l, h, 0.12, l / 2, h / 2, 0), steel],
    [cylinder(0.22, 0.22, h + 0.05, 0, 0, 0, 14), girder],
    [box(0.3, h, 0.46, l - 0.12, h / 2, 0), girder],
    // Green with algae where the water comes and goes.
    [box(l - 0.2, h * 0.66, 0.135, l / 2, h * 0.33, 0), 0x2f3a30],
    [box(l, 0.05, WALKWAY.half * 2, l / 2, h + 0.02, 0), 0x6e7471],
    ...railing(l, h + 0.04, WALKWAY.half),
    ...railing(l, h + 0.04, -WALKWAY.half),
  ];
  for (let k = 0; k <= 5; k++) p.push([box(l, 0.14, 0.42, l / 2, 0.12 + ((h - 0.24) * k) / 5, 0), girder]);
  for (let k = 1; k < 5; k++) p.push([box(0.1, h, 0.34, (l * k) / 5, h / 2, 0), girder]);
  return parts(p);
}

/**
 * A canal lock that works by itself: the keeper sees a boat come, brings the water to its level, opens, closes behind it, and lets it out on the other side.
 * A closed gate is also a footbridge.
 */
export class Lock {
  readonly group = new THREE.Group();
  private readonly states: State[] = [];
  /** Direction of the climb, from the lower reach to the upper one. */
  private readonly flow: V2;
  private time = 0;
  private said = { text: "", at: -REPEATS };

  constructor(
    private readonly survey: LockSurvey,
    private readonly water: Waterway,
    private readonly walls: Obstacles,
  ) {
    this.group.name = "lock";
    const { chambers, trim, aval, upstream } = survey;
    const [low, high] = [chambers[0].down.hinge, chambers[0].up.hinge];
    const long = d2(low, high);
    this.flow = [(high[0] - low[0]) / long, (high[1] - low[1]) / long];
    const steel = () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.25 });
    const metal = applyLighting(steel(), { mobile: true });
    const still: [THREE.BufferGeometry, number][] = [];
    chambers.forEach((c, k) => {
      const basin = water.basins[k];
      if (!basin) return;
      const door = (gate: LockGate, bottom: number): Door => {
        const length = d2(gate.hinge, gate.closed);
        const from = Math.atan2(gate.closed[1] - gate.hinge[1], gate.closed[0] - gate.hinge[0]);
        const to = Math.atan2(gate.open[1] - gate.hinge[1], gate.open[0] - gate.hinge[0]);
        const shown = new THREE.Mesh(leaf(length, trim + WALKWAY.over - bottom), metal);
        shown.castShadow = shown.receiveShadow = true;
        shown.position.set(gate.hinge[0], bottom, gate.hinge[1]);
        shown.rotation.y = -from;
        const light = new THREE.MeshBasicMaterial({ color: 0xff2a18 });
        const u: V2 = [Math.cos(from), Math.sin(from)];
        // The light stands on the lock wall, behind the hinge.
        const foot: V2 = [gate.hinge[0] - u[0] * 1.1, gate.hinge[1] - u[1] * 1.1];
        still.push(
          [cylinder(0.045, 0.045, 2.5, foot[0], trim, foot[1], 8), 0x8d9391],
          [box(0.3, 0.42, 0.3, foot[0], trim + 2.55, foot[1]), 0x1b1e1f],
        );
        const lens = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 8), light);
        lens.scale.set(1.75, 1, 1.75);
        lens.position.set(foot[0], trim + 2.55, foot[1]);
        this.group.add(shown, lens);
        const side = (at: V2, e: number): [V2, V2] => [
          [at[0] - u[1] * 0.75 + u[0] * e, at[1] + u[0] * 0.75 + u[1] * e],
          [at[0] + u[1] * 0.75 + u[0] * e, at[1] - u[0] * 0.75 + u[1] * e],
        ];
        this.walkable(gate, u, trim - 0.25);
        return {
          from,
          to: from + wrapAngle(to - from),
          gate,
          length,
          shown,
          light,
          open: 0,
          shut: walls.addPanel(gate.hinge, gate.closed, Infinity, trim - 0.25),
          aside: walls.addPanel(gate.hinge, gate.open, Infinity, trim - 0.25),
          gaps: [walls.addPanel(...side(gate.hinge, 0.45), 0.4), walls.addPanel(...side(gate.closed, -0.75), 0.4)],
        };
      };
      const doors = { down: door(c.down, aval - 0.7), up: door(c.up, upstream - SILL) };
      // Under the upper gate, the sill holds the ground of the upper reach: one sees it when the chamber is empty.
      const { hinge, closed } = c.up;
      const l = d2(hinge, closed);
      const heading = Math.atan2(closed[1] - hinge[1], closed[0] - hinge[0]);
      const h = upstream - SILL - aval + 1.2;
      still.push([
        box(l, h, 1, l / 2, h / 2, 0)
          .rotateY(-heading)
          .translate(hinge[0], aval - 1.2, hinge[1]),
        0x8a8474,
      ]);
      const foam = (at: V2, wide: number) => {
        const mesh = new THREE.Mesh(churn(k + 3), foamMaterial());
        mesh.scale.set(wide, 1, wide);
        mesh.position.set(at[0], 0, at[1]);
        mesh.visible = false;
        this.group.add(mesh);
        return mesh;
      };
      const before = (g: LockGate, ahead: number): V2 => [
        (g.hinge[0] + g.closed[0]) / 2 + this.flow[0] * ahead,
        (g.hinge[1] + g.closed[1]) / 2 + this.flow[1] * ahead,
      ];
      for (const d of [doors.down, doors.up]) this.settle(d);
      this.states.push({
        survey: c,
        basin,
        ring: [c.down.closed, c.down.hinge, c.up.hinge, c.up.closed],
        half: Math.min(doors.down.length, doors.up.length) / 2,
        doors,
        goal: null,
        was: null,
        pushed: 0,
        flows: false,
        foam: { down: foam(before(c.down, -5), 4.4), up: foam(before(c.up, -5), 3.6) },
      });
    });
    const base = new THREE.Mesh(parts(still), applyLighting(steel()));
    base.castShadow = base.receiveShadow = true;
    this.group.add(base);
  }

  /** Cuts the quay for those who walk over a closed gate; those on the water keep it. */
  private walkable({ hinge, closed }: LockGate, u: V2, bar: number) {
    const w = 0.62;
    const at = (p: V2, along: number, side: number): V2 => [p[0] + u[0] * along - u[1] * side, p[1] + u[1] * along + u[0] * side];
    this.walls.open([at(hinge, -1.2, -w), at(closed, 1.2, -w), at(closed, 1.2, w), at(hinge, -1.2, w)], bar, [
      [at(hinge, 0.3, -w), at(closed, -0.3, -w)],
      [at(hinge, 0.3, w), at(closed, -0.3, w)],
    ]);
  }

  /** Height of the walkway of a closed gate, or not a number elsewhere. */
  deck = (x: number, z: number) => {
    for (const { doors } of this.states)
      for (const { gate, open } of [doors.down, doors.up])
        if (!open && projected([x, z], gate.hinge, gate.closed).d < WALKWAY.half + 0.12) return this.survey.trim + WALKWAY.over + 0.05;
    return Number.NaN;
  };

  /** Shows a gate where it is, and moves its obstacles: nobody goes through until it is fully open. */
  private settle(d: Door) {
    const t = d.open * d.open * (3 - 2 * d.open);
    d.shown.rotation.y = -(d.from + (d.to - d.from) * t);
    this.walls.lift(d.shut, d.open < 1);
    this.walls.lift(d.aside, d.open === 1);
    for (const g of d.gaps) this.walls.lift(g, d.open > 0);
    d.light.color.setHex(d.open === 1 ? 0x18e070 : 0xff2a18);
  }

  /** No boat where the leaf has to go. */
  private clearOf({ gate, length, from, to, open }: Door, opening: boolean, vessels: Vessel[]) {
    const now = from + (to - from) * open;
    const [a, b] = [now, opening ? to : from].sort((p, q) => p - q);
    return vessels.every(({ circles }) =>
      circles.every(([x, z, r]) => {
        const [dx, dz] = [x - gate.hinge[0], z - gate.hinge[1]];
        const d = Math.hypot(dx, dz);
        if (d > length + r + 0.15) return true;
        const margin = d > r ? Math.asin(clamp(r / d, 0, 1)) : Math.PI;
        const angle = a + wrapAngle(Math.atan2(dz, dx) - a);
        const past = angle < a ? angle + Math.PI * 2 : angle;
        return past > b + margin && past < a + Math.PI * 2 - margin;
      }),
    );
  }

  /** Where a boat is for a chamber: inside, across a gate, coming from one side, or nowhere near; and how far from its axis. */
  private place({ ring, doors, half }: State, { circles }: Vessel): { where: Side | "in" | "across" | null; aside: number; far: number } {
    const inside = circles.filter(([x, z]) => inRing([x, z], ring)).length;
    if (inside) return { where: inside === circles.length ? "in" : "across", aside: 0, far: 0 };
    for (const side of ["down", "up"] as const) {
      const { hinge, closed } = doors[side].gate;
      const m: V2 = [(hinge[0] + closed[0]) / 2, (hinge[1] + closed[1]) / 2];
      const out = side === "up" ? 1 : -1;
      for (const [x, z, r] of circles) {
        const along = ((x - m[0]) * this.flow[0] + (z - m[1]) * this.flow[1]) * out;
        const aside = Math.abs((x - m[0]) * this.flow[1] - (z - m[1]) * this.flow[0]);
        if (along > -1 && along < SEEN && aside < half + 1.5 + along * 0.4 && r < half) return { where: side, aside, far: along };
      }
    }
    return { where: null, aside: Infinity, far: Infinity };
  }

  /** The chamber that a boat in front of the lock is heading for: the straightest one, rather an empty one. */
  private facing(pilot: Vessel, vessels: Vessel[]) {
    let best: State | null = null;
    let cost = Infinity;
    for (const s of this.states) {
      const { where, aside } = this.place(s, pilot);
      if (where !== "up" && where !== "down") continue;
      const busy = vessels.some((v) => v !== pilot && ["in", "across"].includes(this.place(s, v).where ?? ""));
      const c = aside + (busy ? 30 : 0);
      if (c < cost) [best, cost] = [s, c];
    }
    return best;
  }

  /** Lets time go by. Returns what the pilot has to know, when it changes, and where water rushes. */
  advance(dt: number, vessels: Vessel[]) {
    this.time += dt;
    let notice: string | null = null;
    let rush: { at: V2; amount: number } | null = null;
    let starts: V2 | null = null;
    const pilot = vessels.find((v) => v.manned);
    const facing = pilot ? this.facing(pilot, vessels) : null;
    for (const s of this.states) {
      const { basin, doors } = s;
      const { where: place, far } = pilot ? this.place(s, pilot) : { where: null, far: Infinity };
      const now = place === "in" || place === "across" || facing === s ? place : null;
      const along = ([x, z]: V2) => x * this.flow[0] + z * this.flow[1];
      const ahead = pilot ? along(pilot.wish) : 0;
      const say = (text: string) => {
        if (!now || (text === this.said.text && this.time - this.said.at < REPEATS)) return;
        this.said = { text, at: this.time };
        notice = text;
      };
      const call = (side: Side) => {
        if (s.goal === side) return;
        s.goal = side;
        const gap = Math.abs((side === "up" ? this.survey.upstream : this.survey.aval) - basin.level);
        if (now !== "in" && gap > 0.4) say("Écluse : patiente, le sas se met à ton niveau");
        else if (gap <= 0.4 && doors[side].open < 1) say("Écluse : la porte s'ouvre");
      };
      if (now === "in") {
        // Just came in: out on the other side. Later, the pilot chooses by pushing toward a gate.
        const came: Side | null = s.was === "across" && doors.down.open !== doors.up.open ? (doors.down.open > doors.up.open ? "down" : "up") : null;
        if (came) call(other(came));
        s.pushed = Math.abs(ahead) > 0.25 ? s.pushed + dt : 0;
        if (s.pushed > PUSH) call(ahead > 0 ? "up" : "down");
      } else if (now === "up" || now === "down") {
        // Heading for the gate, or waiting right in front of it.
        const toward = now === "up" ? -1 : 1;
        const comes = along(pilot!.velocity) * toward > -0.3 && (ahead * toward > 0.05 || (far < 14 && Math.hypot(...pilot!.velocity) < 0.5));
        if (comes && !vessels.some((v) => this.place(s, v).where === "across")) call(now);
      }
      s.was = now;

      const { goal } = s;
      s.foam.down.visible = s.foam.up.visible = false;
      if (!goal) continue;
      const [out, back] = [doors[goal], doors[other(goal)]];
      const level = goal === "up" ? this.survey.upstream : this.survey.aval;
      const gap = level - basin.level;
      if (Math.abs(gap) < 0.006) s.flows = false;
      if (back.open > 0) {
        if (!this.clearOf(back, false, vessels)) {
          if (now === "in" && back.open === 1) say("Écluse : avance un peu, la porte ne peut pas se fermer");
          continue;
        }
        if (back.open === 1) starts = back.gate.hinge;
        back.open = Math.max(0, back.open - dt / PACE.gate);
        this.settle(back);
      } else if (Math.abs(gap) > 0.005) {
        if (now === "in" && !s.flows && Math.abs(gap) > 0.4)
          say(`Écluse : l'eau ${gap > 0 ? "monte" : "descend"} de ${Math.abs(gap).toFixed(1).replace(".", ",")} m`);
        s.flows = true;
        // The valves open slowly, and the flow dies as both levels meet.
        const rate = PACE.water * clamp(Math.abs(gap) * 1.6 + 0.12, 0, 1);
        this.water.fill(basin, Math.abs(gap) <= Math.max(0.006, rate * dt) ? level : basin.level + Math.sign(gap) * rate * dt);
        const patch = gap < 0 ? s.foam.down : s.foam.up;
        patch.visible = true;
        patch.position.y = (gap < 0 ? this.survey.aval : basin.level) + 0.03;
        patch.rotation.y += dt * 0.7;
        (patch.material as THREE.Material).opacity = (rate / PACE.water) * 0.75;
        rush = { at: [patch.position.x, patch.position.z], amount: rate / PACE.water };
      } else if (out.open < 1) {
        if (!this.clearOf(out, true, vessels)) {
          // Both gates turn toward the upper reach: the keeper lets a little water carry the boat back from them.
          say("Écluse : la porte a besoin de place, laisse le courant te reculer");
          for (const v of vessels)
            if (!this.clearOf(out, true, [v]))
              for (const k of [0, 1]) v.velocity[k] += (this.flow[k] * CURRENT - v.velocity[k]) * Math.min(1, dt * 3);
          continue;
        }
        if (!out.open) starts = out.gate.hinge;
        out.open = Math.min(1, out.open + dt / PACE.gate);
        this.settle(out);
        if (out.open === 1) say(now === "in" ? "Écluse : c'est ouvert, tu peux sortir" : "Écluse : c'est ouvert, entre dans le sas");
      }
    }
    return { notice: notice as string | null, rush: rush as { at: V2; amount: number } | null, starts: starts as V2 | null };
  }
}
