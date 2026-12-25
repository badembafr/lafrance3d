import type { Zone } from "../data/zone.ts";
import type { V2 } from "../shared/coordinates.ts";
import { d2, projected } from "../shared/geometry.ts";
import { type Street, streets } from "../world/street/network.ts";
import type { Station } from "../world/street/street.ts";

interface Place {
  p: V2;
  name: string;
  /** Distance at which it is announced. */
  radius: number;
}
/** Beyond this, we are no longer in the street. */
const STREET_WIDTH = 14;

/** Names shown along the way, all from public data: streets, stops, bike stations. Never an address. */
export class Places {
  private readonly places: Place[];
  private readonly streets: Street[];
  private last = "";

  constructor(zone: Zone, stations: Station[]) {
    const halts = (key: string, value: string, title: string, radius: number): Place[] =>
      zone.osm.filter((o) => o.tags[key] === value && o.tags.name).map((o) => ({ p: o.pts[0], name: `${title} ${o.tags.name}`, radius }));
    this.places = [
      ...stations.map((s) => ({ p: s.p, name: `Station de vélos « ${s.name} »`, radius: 16 })),
      ...halts("railway", "tram_stop", "Arrêt de tram", 22),
      ...halts("highway", "bus_stop", "Arrêt de bus", 9),
    ];
    this.streets = streets(zone).filter((r) => r.name);
  }

  here(p: V2) {
    return this.places.find((l) => d2(l.p, p) < l.radius)?.name ?? "";
  }

  /** Street the player is in; far from any street, the last one crossed. */
  street(p: V2) {
    let distance = STREET_WIDTH;
    for (const r of this.streets) {
      for (let i = 1; i < r.pts.length; i++) {
        const { d } = projected(p, r.pts[i - 1], r.pts[i]);
        if (d >= distance) continue;
        distance = d;
        this.last = r.name!;
      }
    }
    return this.last;
  }
}
