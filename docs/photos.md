# Find photos of the real place

IGN measurements give the shape, height and position of the buildings. Photos give what makes people recognize their street: colors, materials, windows, railings, lamps, ground. Look for them **before** detailing, not after.

1. **Let the tool search**: `npm run photos -- --zone <id>`. It asks Panoramax and Wikimedia Commons, downloads the useful photos, credits them in `sources.csv`, and writes `cache/photos/<id>.md`: for each building, which files to open.
2. **Open the photos of the largest street fronts first**, two or three per building. Read on them: wall material and color, number of floors and windows per floor, shutters, balconies, ground floor, roof. Then the street itself: ground, curbs, lamps, poles, fences, trees.
3. **Nothing for an important building?** Search further, by the name of the street and of the building:
   - Wikimedia Commons by name, because many photos have no coordinates;
   - Mapillary (CC BY-SA 4.0) and KartaView, in a browser;
   - town, department or heritage sites, only if the page of the photo shows a license of `docs/licenses.md`.
4. **Two sources are better than one.** Check the date: a building may have been repainted. Check that it is the right building: compare the number of floors and the neighbors.
5. **Write the proof** in the `note` of the building: `"seen on 2020-05-26_commons-90674978.jpg"`.
6. **Still nothing?** Go down the ladder below, and write in `FIDELITY.md` what is assumed. `#<id>-plan`, in the game, shows where to stand to take the missing photo: anyone can take it from the street and give it to Panoramax.

**Never**: Google (Street View, Maps, Earth), a photo without a license, a screenshot of any of them. Never commit a photo. People, children and number plates on a photo are ignored: they are neither described nor rebuilt. Around a school, only what is seen from the street.

## Without a photo: the ladder

A village lost in the countryside has no street photo, and still deserves to look like itself. Take the first step that answers, and never skip one:

| | Source | Gives | Write |
|---|---|---|---|
| 1 | IGN laser scan, map and aerial photo | shape, height, roof color, terrain, trees, paths | measured |
| 2 | A free photo of this building | everything seen from the street | seen on `<file>` |
| 3 | IGN record of the building, OpenStreetMap | wall and roof material, year, storeys, use | declared |
| 4 | Its neighbors: same street, same year, same size | color, rhythm of windows | like `<building>` |
| 5 | The region: `tools/zone/regions.ts` | usual stone, plaster, brick, shutters, slates | assumed |
| 6 | What you know yourself | what is usual there at that time | assumed |

**You may imagine, with your whole knowledge, what is usual.** You know how a Breton farm, a mining street of the North or a Provençal square are built: use it, a plausible wall is better than a gray one. Think of the place, the time, the wealth and the use of the building, then of its neighbors. Three limits:

- **What you know is a guess, not a proof.** You remember what such houses look like, not this one. Never write "seen" or "measured" for something you imagined; the first photo found replaces it.
- **Imagine the ordinary, not the remarkable.** Color, plaster, shutters, a wooden door: yes. A balcony, a bow window, a shop, a mural, beams, a tower: only if something proves it. People who live there notice those first.
- **A monument is never imagined.** It has photos: find them. If there are none, it waits.

**Regions.** The tool gives old houses the habits of their department, and leaves towers, recent buildings and warehouses alone, because they look the same everywhere. These palettes are a starting point written from general knowledge. If you know a region, or have photos of it, correct its lines in `regions.ts`: ten lines improve every village there. Split a region in two when it hides two ways of building.
