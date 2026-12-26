import { HOSTS } from "../config.ts";
import { type Bounds, boundsWGS, toL93, truncate } from "../geo.ts";
import { downloadJSON } from "./cache.ts";
import { type Photo, withoutEmail } from "./panoramax.ts";

/** Photos taken just outside the square often look into it. */
const MARGIN = 80;
const BATCH = 50;
/** Street signs and plaques say nothing about the buildings. */
const USELESS = /^File:(plaque|panneau|plan|carte|logo|blason)\b/i;
/** Wikimedia Commons only accepts free licenses; anything whose name is not known here is left out. */
const FREE = /^(CC0|CC[ -]BY(-SA)?[ -]\d|Public domain|Licence Ouverte|etalab)/i;

// biome-ignore lint/suspicious/noExplicitAny: outside format, every field used is read again here
export function readCommons(page: any): Photo | null {
  const place = page.coordinates?.[0];
  const file = page.imageinfo?.[0];
  const about = file?.extmetadata ?? {};
  const licence = String(about.LicenseShortName?.value ?? "");
  if (!place || !/^image\/(jpeg|png|webp)$/.test(file?.mime) || !file.thumburl || !FREE.test(licence) || USELESS.test(page.title)) return null;
  const author = String(about.Artist?.value ?? "").replace(/<[^>]*>/g, "");
  return {
    id: `commons-${page.pageid}`,
    p: truncate(toL93(place.lon, place.lat)),
    // Commons does not say which way the photographer was looking: these photos are for the eye, they never count in the coverage.
    az: null,
    fov: 0,
    fovKnown: false,
    date: /^\d{4}-\d\d-\d\d/.exec(about.DateTimeOriginal?.value ?? "")?.[0] ?? "",
    licence,
    author: withoutEmail(author.replace(/\s+/g, " ").trim()) || "inconnu",
    page: file.descriptionurl,
    image: file.thumburl,
  };
}

/** Free photos of Wikimedia Commons in the square and just around it. */
export async function commons(e: Bounds): Promise<Photo[]> {
  const b = boundsWGS({ xmin: e.xmin - MARGIN, ymin: e.ymin - MARGIN, xmax: e.xmax + MARGIN, ymax: e.ymax + MARGIN });
  const ask = (query: string) => downloadJSON(`${HOSTS.commons}?action=query&format=json&formatversion=2&${query}`, "commons");
  const box = [b.north, b.west, b.south, b.east].map((v) => v.toFixed(6)).join("%7C");
  const found = await ask(`list=geosearch&gsnamespace=6&gslimit=500&gsbbox=${box}`);
  const ids = (found.query?.geosearch ?? []).map((g: { pageid: number }) => g.pageid);
  const photos: Photo[] = [];
  for (let i = 0; i < ids.length; i += BATCH) {
    const wanted = "prop=imageinfo%7Ccoordinates&colimit=max&iiprop=url%7Cmime%7Cextmetadata&iiurlwidth=1280";
    const filter = "iiextmetadatafilter=LicenseShortName%7CArtist%7CDateTimeOriginal";
    const details = await ask(`pageids=${ids.slice(i, i + BATCH).join("%7C")}&${wanted}&${filter}`);
    for (const page of details.query?.pages ?? []) {
      const photo = readCommons(page);
      if (photo) photos.push(photo);
    }
  }
  return photos;
}
