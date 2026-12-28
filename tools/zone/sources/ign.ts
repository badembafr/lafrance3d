import { fromArrayBuffer } from "geotiff";
import sharp from "sharp";
import { HOSTS, LIDAR_METADATA_LAYER, RASTER_LAYERS } from "../config.ts";
import { type Bounds, boundsWGS, type P } from "../geo.ts";
import { download, downloadJSON, SourceError } from "./cache.ts";

const G = HOSTS.geoplateforme;

/** Point of a place, its town and its department. The answer is not stored: an address leaves no trace. */
export async function geocode(place: string) {
  const r = await downloadJSON(`${G}/geocodage/search?q=${encodeURIComponent(place)}&limit=1`, "geocodage", undefined, true);
  const p = r.features?.[0]?.properties;
  if (!p || !(p.score > 0.6)) throw new SourceError("place not found or uncertain: add the town and the postcode");
  const department = departmentOf(String(p.citycode ?? p.postcode ?? ""));
  if (department.length > 2) throw new SourceError("overseas France is not supported yet: the Lambert-93 grid only covers mainland France");
  // "93, Seine-Saint-Denis, Île-de-France"
  const departmentName = String(p.context ?? "")
    .split(",")[1]
    ?.trim();
  if (!departmentName) throw new SourceError("the geocoder did not give the department");
  return { point: [p.x, p.y] as P, town: p.city as string, department, departmentName };
}
/** 93066 → 93, 2A004 → 2A, 97411 → 974. */
const departmentOf = (code: string) => (code.startsWith("97") || code.startsWith("98") ? code.slice(0, 3) : code.slice(0, 2));

const PAGE = 1000;
export async function wfs(layer: string, bounds: Bounds): Promise<any[]> {
  const b = boundsWGS(bounds);
  const everything = new Map<string, any>();
  for (let start = 0; ; start += PAGE) {
    const q = new URLSearchParams({
      SERVICE: "WFS",
      VERSION: "2.0.0",
      REQUEST: "GetFeature",
      TYPENAMES: layer,
      OUTPUTFORMAT: "application/json",
      STARTINDEX: String(start),
      COUNT: String(PAGE),
      BBOX: [b.south, b.west, b.north, b.east].map((v) => v.toFixed(7)).join(","),
    });
    const r = await downloadJSON(`${G}/wfs?${q}`, "wfs");
    if (!Array.isArray(r.features)) throw new SourceError(`${layer}: unexpected answer`);
    for (const f of r.features) everything.set(f.id, f);
    if (r.features.length < PAGE) return [...everything.values()];
  }
}

export async function lidarTiles(bounds: Bounds) {
  return (await wfs(LIDAR_METADATA_LAYER, bounds)).map((f) => ({
    slab: f.properties.coordonnees_nw as string,
    flight: String(f.properties.date_debut_acquisition ?? "").replace("Z", ""),
    edition: String(f.properties.date_edition ?? "").replace("Z", ""),
    points: f.properties.nombre_points as number,
    pointCloud: f.properties.url_npl as string,
  }));
}

export function mapUrl(layer: string, bounds: Bounds, l: number, h: number, format: string) {
  return `${G}/wms-r?${new URLSearchParams({
    SERVICE: "WMS",
    VERSION: "1.3.0",
    REQUEST: "GetMap",
    LAYERS: layer,
    STYLES: "",
    CRS: "EPSG:2154",
    FORMAT: format,
    BBOX: [bounds.xmin, bounds.ymin, bounds.xmax, bounds.ymax].join(","),
    WIDTH: String(l),
    HEIGHT: String(h),
    EXCEPTIONS: "text/xml",
  })}`;
}

/** Splits the bounds into squares of at most `side` meters: the service limits the image size. */
export function* roofTiles(bounds: Bounds, side: number) {
  for (let y = bounds.ymin; y < bounds.ymax; y += side)
    for (let x = bounds.xmin; x < bounds.xmax; x += side)
      yield { xmin: x, ymin: y, xmax: Math.min(x + side, bounds.xmax), ymax: Math.min(y + side, bounds.ymax) };
}

export interface Grid {
  e: Bounds;
  stride: number;
  l: number;
  h: number;
  z: Float32Array;
}

export async function altitudes(key: "dtm" | "dsm", bounds: Bounds): Promise<Grid> {
  const stride = 0.5;
  const l = (bounds.xmax - bounds.xmin) / stride;
  const h = (bounds.ymax - bounds.ymin) / stride;
  const z = new Float32Array(l * h).fill(NaN);
  for (const t of roofTiles(bounds, 1000)) {
    const tl = (t.xmax - t.xmin) / stride;
    const th = (t.ymax - t.ymin) / stride;
    const { bytes } = await download(mapUrl(RASTER_LAYERS[key], t, tl, th, "image/geotiff"), { source: key, ext: "tif", type: /tif/ });
    const img = await (await fromArrayBuffer(new Uint8Array(bytes).buffer)).getImage();
    if (img.getWidth() !== tl || img.getHeight() !== th) throw new SourceError(`${key}: unexpected size`);
    const v = (await img.readRasters({ interleave: true })) as unknown as Float32Array;
    const x0 = (t.xmin - bounds.xmin) / stride;
    const y0 = (bounds.ymax - t.ymax) / stride;
    for (let j = 0; j < th; j++)
      for (let i = 0; i < tl; i++) {
        const a = v[j * tl + i];
        if (a > -500 && a < 9000) z[(y0 + j) * l + x0 + i] = a; // -9999 = no data
      }
  }
  return { e: bounds, stride, l, h, z };
}

export const read = (grille: Grid, x: number, y: number) => {
  const i = Math.floor((x - grille.e.xmin) / grille.stride);
  const j = Math.floor((grille.e.ymax - y) / grille.stride);
  return i < 0 || j < 0 || i >= grille.l || j >= grille.h ? NaN : grille.z[j * grille.l + i];
};

export async function ortho(bounds: Bounds, output: string) {
  const stride = 0.2;
  const side = 400;
  const chunks = [];
  for (const t of roofTiles(bounds, side)) {
    const l = Math.round((t.xmax - t.xmin) / stride);
    const h = Math.round((t.ymax - t.ymin) / stride);
    const { bytes } = await download(mapUrl(RASTER_LAYERS.ortho, t, l, h, "image/jpeg"), { source: "ortho", ext: "jpg", type: /jpe?g/ });
    chunks.push({ input: bytes, left: Math.round((t.xmin - bounds.xmin) / stride), top: Math.round((bounds.ymax - t.ymax) / stride) });
  }
  const L = Math.round((bounds.xmax - bounds.xmin) / stride);
  const H = Math.round((bounds.ymax - bounds.ymin) / stride);
  await sharp({ create: { width: L, height: H, channels: 3, background: "#808080" } })
    .composite(chunks)
    .webp({ quality: 80 })
    .toFile(output);
}
