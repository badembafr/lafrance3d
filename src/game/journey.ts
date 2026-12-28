import { readEarly } from "../data/reading.ts";
import { type Entry, frameOfEntry, zoneFiles } from "../data/zone.ts";
import type { Frame, V2 } from "../shared/coordinates.ts";
import type { Pace } from "../shared/pacing.ts";
import type { Country } from "../world/country.ts";
import type { Scenery } from "../world/scenery.ts";
import type { Mobile } from "./state.ts";

/** A district this close to the player is opened; one left this far behind is closed; in meters. A phone keeps fewer of them. */
const REACH = { computer: { open: 260, close: 520 }, phone: { open: 200, close: 300 } };
/** The files of a district this close are asked for in advance, in meters. */
const EARLY = 900;
/** Farther than so many meters, so many milliseconds. */
const PACES = [
  [140, 4],
  [80, 7],
  [40, 14],
] as const;
/** After a failure, seconds before trying again. */
const AGAIN = 15;
/** Time a district takes to open, before its own work tells better, in seconds. */
const USUAL = 6;
/** A car that would arrive too early is never slowed down below this, in m/s, nor when it only passes by. */
const SLOWEST = 5;
const AHEAD = 0.35;

const away = ([x, z]: V2, f: Frame) => Math.hypot(Math.max(f.x0 - x, 0, x - f.x1), Math.max(f.z0 - z, 0, z - f.z1));

interface Work {
  /** Builds a district out of sight, then opens it. `progress`: how much of it is done, from 0 to 1. */
  open: (entry: Entry, progress: (part: number) => void) => Promise<void>;
  close: (district: Scenery) => void;
  /** The player has just crossed the side of a district. */
  enter: (district: Scenery) => void;
}

/** Opens the districts the player is about to enter, and closes those they have left behind: the map grows, the game never does. */
export class Journey {
  /** The district being built: where it is, how far from the player, how much is done, and since when, in seconds. */
  private goal: { frame: Frame; distance: number; part: number; since: number } | null = null;
  private rest = 0;
  private time = 0;
  private readonly asked = new Set<string>();
  private readonly reach: (typeof REACH)["phone"];

  constructor(
    private readonly country: Country,
    /** The districts of the same chain. */
    private readonly links: Entry[],
    private readonly work: Work,
    mobile: boolean,
  ) {
    this.reach = mobile ? REACH.phone : REACH.computer;
  }

  /** A district is being built. */
  get busy() {
    return this.goal !== null;
  }

  /** Time taken from each image to build a district, in milliseconds: a little while it is far, much more when the player is about to reach it. */
  readonly pace: Pace = () => PACES.find(([d]) => (this.goal?.distance ?? Infinity) > d)?.[1] ?? 40;

  /** Fastest speed of a car, in m/s: heading for a district that is not ready, it arrives just when it opens, and nobody notices. */
  most({ x, z, heading }: Mobile): number {
    if (!this.goal) return Infinity;
    const { frame, part, since } = this.goal;
    const [dx, dz] = [Math.max(frame.x0 - x, 0) - Math.max(x - frame.x1, 0), Math.max(frame.z0 - z, 0) - Math.max(z - frame.z1, 0)];
    const d = Math.hypot(dx, dz);
    if (!d || (dx * Math.cos(heading) + dz * Math.sin(heading)) / d < AHEAD) return Infinity;
    const spent = this.time - since;
    const left = part > 0.1 ? (spent * (1 - part)) / part : Math.max(1, USUAL - spent);
    return Math.max(SLOWEST, d / Math.max(0.1, left));
  }

  /** Call it a few times per second. `time`: seconds since the start. */
  watch(p: V2, time: number) {
    const { country, work, reach } = this;
    this.time = time;
    const there = country.at(...p);
    if (there && there !== country.here) work.enter(there);
    if (this.goal) {
      this.goal.distance = away(p, this.goal.frame);
      return;
    }
    const left = country.districts.find((d) => d !== country.here && away(p, d.zone.frame) > reach.close);
    if (left) return work.close(left);
    const next = this.next(p);
    if (!next) return;
    if (next.d > reach.open) {
      if (!this.asked.has(next.entry.id)) void readEarly(zoneFiles(next.entry.id));
      this.asked.add(next.entry.id);
      return;
    }
    if (time < this.rest) return;
    const goal = { frame: next.frame, distance: next.d, part: 0, since: time };
    this.goal = goal;
    work
      .open(next.entry, (part) => {
        goal.part = part;
      })
      .catch((e) => {
        console.warn("a district could not be opened", e);
        this.rest = this.time + AGAIN;
      })
      .finally(() => {
        this.goal = null;
      });
  }

  /** The closest district of the chain that is not open yet. */
  private next(p: V2) {
    const { districts } = this.country;
    let best: { entry: Entry; frame: Frame; d: number } | null = null;
    for (const entry of this.links) {
      const frame = frameOfEntry(entry);
      if (!frame || districts.some((d) => d.zone.id === entry.id)) continue;
      const d = away(p, frame);
      if (d < EARLY && d < (best?.d ?? Infinity)) best = { entry, frame, d };
    }
    return best;
  }
}
