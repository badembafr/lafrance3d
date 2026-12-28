import { HOSTS } from "../config.ts";
import { type Bounds, boundsWGS, type P, toL93, truncate } from "../geo.ts";
import { download, downloadJSON } from "./cache.ts";

/** Free street photo. Panoramax blurs faces and plates before publication. */
export interface Photo {
  id: string;
  p: P;
  az: number | null;
  fov: number;
  fovKnown: boolean;
  date: string;
  licence: string;
  author: string;
  page: string;
  /** Address of the file, kept only while downloading. */
  image: string;
}
/** The service never returns more photos per request. */
const CAP = 1000;
/** Without a declared field of view this angle is assumed; the coverage report says so. */
const ASSUMED_FOV = 60;

/** Some authors sign with their e-mail. Only the part after the @ is kept: it credits their town or their company, and nobody gets their address. */
export const withoutEmail = (name: string) => name.replace(/[\w.+-]+@(?=[\w-]+\.)/g, "");

// biome-ignore lint/suspicious/noExplicitAny: outside STAC format, every field used is read again here
function read(f: any): Photo | null {
  const position = f.geometry?.coordinates;
  const q = f.properties ?? {};
  if (!position) return null;
  const fov = q["pers:interior_orientation"]?.field_of_view;
  const names = (f.providers ?? []).map((x: { name?: string }) => x.name).filter(Boolean);
  return {
    id: f.id,
    p: truncate(toL93(position[0], position[1])),
    az: typeof q["view:azimuth"] === "number" ? q["view:azimuth"] : null,
    fov: fov ?? ASSUMED_FOV,
    fovKnown: fov != null,
    date: String(q.datetime ?? "").slice(0, 10),
    licence: q.license ?? "inconnue",
    author: withoutEmail(names.join(", ") || q["geovisio:producer"] || "inconnu"),
    page: `https://api.panoramax.xyz/#focus=pic&pic=${f.id}`,
    image: f.assets?.sd?.href ?? "",
  };
}

export async function panoramax(e: Bounds): Promise<Photo[]> {
  const views = new Map<string, Photo>();
  const explore = async (m: Bounds): Promise<void> => {
    const b = boundsWGS(m);
    const frame = [b.west, b.south, b.east, b.north].map((v) => v.toFixed(6)).join(",");
    const r = await downloadJSON(`${HOSTS.panoramax}/search?bbox=${frame}&limit=${CAP}`, "panoramax");
    if (r.features.length >= CAP && m.xmax - m.xmin > 20) {
      const mx = (m.xmin + m.xmax) / 2;
      const my = (m.ymin + m.ymax) / 2;
      await explore({ ...m, xmax: mx, ymax: my });
      await explore({ ...m, xmin: mx, ymax: my });
      await explore({ ...m, xmax: mx, ymin: my });
      await explore({ ...m, xmin: mx, ymin: my });
      return;
    }
    for (const f of r.features) {
      const photo = read(f);
      if (photo) views.set(photo.id, photo);
    }
  };
  await explore(e);
  return [...views.values()];
}

export const photoImage = async (p: Photo) => (await download(p.image, { source: "photos", ext: "jpg", type: /image|octet/, attempts: 2 })).bytes;
