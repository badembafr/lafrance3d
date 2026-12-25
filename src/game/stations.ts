import type { V2 } from "../shared/coordinates.ts";
import { d2 } from "../shared/geometry.ts";
import type { Place, Station } from "../world/street/street.ts";

export interface NearbyDock {
  place: Place;
  name: string;
}

/** Shared bike stations: return yours, walk, take another one. */
export class Stations {
  private readonly places: NearbyDock[];

  constructor(stations: Station[]) {
    this.places = stations.flatMap((s) => s.places.map((place) => ({ place, name: s.name })));
  }

  /** Bike to take (`taking`) or free dock, within reach; `null` if there is none. */
  nearest(here: V2, taking: boolean): NearbyDock | null {
    let best: NearbyDock | null = null;
    let distance = taking ? 2.6 : 5.5;
    for (const p of this.places) {
      const d = d2(p.place.p, here);
      if (p.place.taken !== taking || d >= distance) continue;
      distance = d;
      best = p;
    }
    return best;
  }
}
