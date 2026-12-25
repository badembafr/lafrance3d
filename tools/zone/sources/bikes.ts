import type { BikeNetwork } from "../config.ts";
import { type Bounds, inBounds, type P, toL93, truncate } from "../geo.ts";
import { downloadJSON } from "./cache.ts";

export interface BikeStation {
  name: string;
  places: number;
  p: P;
}

/** Bike stations of the district, read from a GBFS feed. */
export async function bikeStations(network: BikeNetwork, e: Bounds): Promise<BikeStation[]> {
  const r = await downloadJSON(network.stations, "bikes");
  return (r.data.stations as { name: string; capacity: number; lon: number; lat: number }[])
    .map((s) => ({ name: s.name, places: s.capacity, p: truncate(toL93(s.lon, s.lat)) }))
    .filter((s) => inBounds(s.p, e));
}
