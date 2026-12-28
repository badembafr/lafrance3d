import { type Entry, frameOfEntry } from "../data/zone.ts";
import type { Frame, V2 } from "../shared/coordinates.ts";
import type { Country } from "../world/country.ts";
import type { Scenery } from "../world/scenery.ts";

/** A district this close to the player is opened; one left this far behind is closed; in meters. A phone keeps fewer of them. */
const REACH = { computer: { open: 260, close: 520 }, phone: { open: 130, close: 260 } };
/** After a failure, seconds before trying again. */
const AGAIN = 15;

const away = ([x, z]: V2, f: Frame) => Math.hypot(Math.max(f.x0 - x, 0, x - f.x1), Math.max(f.z0 - z, 0, z - f.z1));

interface Work {
  /** Builds a district out of sight, then opens it. */
  open: (entry: Entry) => Promise<void>;
  close: (district: Scenery) => void;
  /** The player has just crossed the side of a district. */
  enter: (district: Scenery) => void;
}

/** Opens the districts the player is about to enter, and closes those they have left behind: the map grows, the game never does. */
export class Journey {
  /** A district is being built. */
  busy = false;
  private rest = 0;

  constructor(
    private readonly country: Country,
    /** The districts of the same chain. */
    private readonly links: Entry[],
    private readonly work: Work,
    mobile: boolean,
  ) {
    this.reach = mobile ? REACH.phone : REACH.computer;
  }
  private readonly reach: (typeof REACH)["phone"];

  /** Call it a few times per second. `time`: seconds since the start. */
  watch(p: V2, time: number) {
    const { country, work, reach } = this;
    const there = country.at(...p);
    if (there && there !== country.here) work.enter(there);
    if (this.busy) return;
    const left = country.districts.find((d) => d !== country.here && away(p, d.zone.frame) > reach.close);
    if (left) return work.close(left);
    const next = this.next(p);
    if (!next || time < this.rest) return;
    this.busy = true;
    work
      .open(next)
      .catch((e) => {
        console.warn("a district could not be opened", e);
        this.rest = time + AGAIN;
      })
      .finally(() => {
        this.busy = false;
      });
  }

  /** The closest district that touches an open one and is not open yet. */
  private next(p: V2) {
    const { districts } = this.country;
    let best: { entry: Entry; d: number } | null = null;
    for (const entry of this.links) {
      const frame = frameOfEntry(entry);
      if (!frame || districts.some((d) => d.zone.id === entry.id)) continue;
      const d = away(p, frame);
      if (d < this.reach.open && d < (best?.d ?? Infinity)) best = { entry, d };
    }
    return best?.entry ?? null;
  }
}
