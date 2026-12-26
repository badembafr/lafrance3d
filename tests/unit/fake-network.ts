/**
 * Replaces the network with a MADE-UP street, only to test the pipeline without the Internet.
 * Nothing from here may end up in public/ or zones/: the test writes to a temporary folder.
 * North-south street, 16 m wide, three buildings on each side. Ground at 30 m, roofs 15 m above it.
 */
import { writeArrayBuffer } from "geotiff";
import sharp from "sharp";
import { type P, toWGS } from "../../tools/zone/geo.ts";

const C: P = [700125, 6600125];
const rect = (x0: number, y0: number, x1: number, y1: number) =>
  [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
    [x0, y0],
  ].map(([x, y]) => toWGS(C[0] + x, C[1] + y));
const BUILDS = [-60, -20, 20].flatMap((y, i) => [
  { id: `WEST${i}`, b: [-22, y, -8, y + 30], h: i === 1 ? null : 15 },
  { id: `EAST${i}`, b: [8, y, 22, y + 30], h: i === 2 ? 12 : 15 },
]);
const photo = (id: string, x: number, y: number, date: string, az: number, fov?: number) => ({
  id,
  geometry: { coordinates: toWGS(C[0] + x, C[1] + y) },
  providers: [{ name: "Tester" }],
  properties: {
    datetime: `${date}T10:00:00Z`,
    license: "etalab-2.0",
    "view:azimuth": az,
    "pers:interior_orientation": fov ? { field_of_view: fov } : {},
  },
  assets: { sd: { href: `https://photos.test/${id}.jpg` }, hd: { href: "" } },
});

const json = (o: unknown) => new Response(JSON.stringify(o), { headers: { "content-type": "application/json" } });
globalThis.fetch = (async (entry: any) => {
  const u = new URL(String(entry));
  const q = u.searchParams;
  if (u.pathname.includes("/geocodage/"))
    return json({
      features: [
        {
          properties: {
            label: "Made-up address",
            score: 0.98,
            type: "housenumber",
            x: C[0] - 8,
            y: C[1] - 5,
            city: "Madeuptown",
            citycode: "93999",
            context: "93, Seine-Saint-Denis, Île-de-France",
          },
        },
      ],
    });
  if (u.pathname === "/wfs") {
    const c = q.get("TYPENAMES")!;
    if (c.endsWith(":batiment"))
      return json({
        features: BUILDS.map((o) => ({
          id: o.id,
          geometry: { type: "MultiPolygon", coordinates: [[rect(...(o.b as [number, number, number, number]))]] },
          properties: {
            cleabs: o.id,
            hauteur: o.h,
            nombre_d_etages: 5,
            usage_1: "Résidentiel",
            date_d_apparition: "1910-01-01Z",
            etat_de_l_objet: "En service",
          },
        })),
      });
    if (c.endsWith("troncon_de_route"))
      return json({
        features: [
          {
            id: "r1",
            geometry: { type: "LineString", coordinates: [toWGS(C[0], C[1] - 120), toWGS(C[0], C[1] + 120)] },
            properties: { nom_voie_ban_gauche: "Made-up street", largeur_de_chaussee: 7, position_par_rapport_au_sol: "0" },
          },
        ],
      });
    if (c.endsWith(":metadata"))
      return json({ features: [{ id: "d", properties: { coordonnees_nw: "0652-6871", date_debut_acquisition: "2023-03-02Z", nombre_points: 1 } }] });
    if (c.endsWith("surface_hydrographique"))
      return new Response("<ExceptionReport>unknown layer</ExceptionReport>", { status: 400, headers: { "content-type": "text/xml" } });
    return json({ features: [] });
  }
  if (u.pathname === "/wms-r") {
    const l = Number(q.get("WIDTH"));
    const h = Number(q.get("HEIGHT"));
    const [x0, , , y1] = q.get("BBOX")!.split(",").map(Number);
    if (q.get("FORMAT") === "image/jpeg")
      return new Response(
        new Uint8Array(
          await sharp({ create: { width: l, height: h, channels: 3, background: "#9a968c" } })
            .jpeg()
            .toBuffer(),
        ),
        { headers: { "content-type": "image/jpeg" } },
      );
    const z = new Float32Array(l * h).fill(30);
    if (q.get("LAYERS")!.includes("MNS"))
      for (let j = 0; j < h; j++)
        for (let i = 0; i < l; i++) {
          const x = x0 + (i + 0.5) / 2 - C[0];
          const y = y1 - (j + 0.5) / 2 - C[1];
          if (BUILDS.some(({ b }) => x > b[0] && x < b[2] && y > b[1] && y < b[3])) z[j * l + i] = 45;
        }
    return new Response(writeArrayBuffer(z, { width: l, height: h, SampleFormat: [3], BitsPerSample: [32] } as any) as ArrayBuffer, {
      headers: { "content-type": "image/geotiff" },
    });
  }
  // Three 360° views to the south and in the middle; one standard view facing east, to the north.
  if (u.pathname.endsWith("/search"))
    return json({
      features: [
        photo("aaaaaaaa-1", 0, -45, "2026-09-29", 0, 360),
        photo("bbbbbbbb-2", 0, -5, "2026-09-29", 0, 360),
        photo("cccccccc-3", 0, -5, "2024-06-27", 0, 360),
        photo("dddddddd-4", -4, 35, "2025-04-15", 90, 60),
      ],
    });
  if (u.host === "photos.test")
    return new Response(
      new Uint8Array(
        await sharp({ create: { width: 64, height: 32, channels: 3, background: "#777" } })
          .jpeg()
          .toBuffer(),
      ),
      { headers: { "content-type": "image/jpeg" } },
    );
  if (u.host === "commons.wikimedia.org") {
    if (u.searchParams.get("list") === "geosearch") return json({ query: { geosearch: [{ pageid: 7 }] } });
    const [lon, lat] = toWGS(C[0], C[1] + 20);
    const extmetadata = {
      LicenseShortName: { value: "CC BY-SA 4.0" },
      Artist: { value: "<b>Walker</b>" },
      DateTimeOriginal: { value: "2020-05-26" },
    };
    const file = {
      mime: "image/jpeg",
      thumburl: "https://photos.test/7.jpg",
      descriptionurl: "https://commons.wikimedia.org/wiki/File:A.jpg",
      extmetadata,
    };
    return json({ query: { pages: [{ pageid: 7, title: "File:A.jpg", coordinates: [{ lat, lon }], imageinfo: [file] }] } });
  }
  if (u.host.includes("velib")) {
    const [lon, lat] = toWGS(C[0] + 5, C[1] - 70);
    return json({ data: { stations: [{ name: "Made-up station", capacity: 30, lon, lat }] } });
  }
  if (u.host.includes("overpass")) {
    const [lon, lat] = toWGS(C[0] - 6, C[1]);
    if (process.env.FAKE_OSM === "down") return new Response("too busy", { status: 400 });
    const base = { type: "relation", id: 3, tags: { landuse: "military" }, members: [{ geometry: [{ lon, lat }] }] };
    return json({
      elements: [
        ...(process.env.FAKE_OSM === "base" ? [base] : []),
        { type: "node", id: 1, lon, lat, tags: { amenity: "doctors", name: "Dr Untel", phone: "01" } },
        { type: "node", id: 2, lon, lat, tags: { natural: "tree" } },
      ],
    });
  }
  throw new Error(`unexpected URL: ${u}`);
}) as typeof fetch;
