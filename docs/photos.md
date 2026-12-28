# Find photos of the real place

IGN measurements give the shape, height and position of the buildings. Photos give what makes people recognize their street: colors, materials, windows, railings, lamps, ground. Look for them **before** detailing, not after.

1. **Let the tool search**: `npm run photos -- --zone <id>`. It asks Panoramax and Wikimedia Commons, downloads the useful photos, credits them in `sources.csv`, and writes `cache/photos/<id>.md`: for each building, which files to open.
2. **Open the photos of the largest street fronts first**, two or three per building. Read on them: wall material and color, number of floors and windows per floor, shutters, balconies, ground floor, roof. Then the street itself: ground, curbs, lamps, poles, fences, trees.
3. **Nothing for an important building?** Search further, by the name of the street and of the building:
   - Wikimedia Commons by name, because many photos have no coordinates;
   - Mapillary (CC BY-SA 4.0) and KartaView, in a browser;
   - town, department or heritage sites, only if the page of the photo shows a license of `docs/licenses.md`.
4. **Two sources are better than one, and the most recent decides.** Check the date: a building may have been repainted, a lane painted red then gray again. `npm run years -- --at x,z` shows the ground on every flight, with its day. Check that it is the right building: compare the number of floors and the neighbors.
   **Read a photo from one side to the other**: a view along a boulevard shows ten fronts, the lines, the bins and the trees. Write down everything it proves, not only what you came for.
5. **Write the proof** in the `note` of the building: `"seen on 2020-05-26_commons-90674978.jpg"`.
6. **Still nothing?** Follow the order below, and write in `FIDELITY.md` what is assumed. `#<id>-plan`, in the game, shows where to stand to take the missing photo: anyone can take it from the street and give it to Panoramax.

**Never**: Google (Street View, Maps, Earth), a photo without a license, a screenshot of any of them. Never commit a photo. People, children and number plates on a photo are ignored: they are neither described nor rebuilt. Around a school, only what is seen from the street.

## The strategy: facts first, your knowledge last

A village lost in the countryside has no street photo, and still deserves to look like itself. So the tool gathers everything that exists **before** anyone guesses, building by building (`tools/zone/evidence.ts`), and stops at the first source that answers:

| | Source | Gives | Who does it | In the report |
|---|---|---|---|---|
| 0 | IGN laser scan, map and aerial photo | shape, height, roof color, terrain, trees, paths | the tool | always there |
| 1 | A free photo of this building | everything seen from the street | you, in `facades.json` | seen |
| 2 | OpenStreetMap colors and materials | what a mapper saw on the spot | the tool | mapped |
| 3 | IGN record of the building | wall and roof material, year, storeys, use | the tool | declared |
| 4 | The closest similar building | the same material | the tool | neighbor |
| 5 | The region: `tools/zone/regions.ts` | usual stone, plaster, brick, shutters, slates | the tool | assumed |
| 6 | What you know yourself | what the tool cannot know | you, last | assumed |

**In practice:**

1. `npm run report -- --zone <id>`: the line `walls` says how much rests on each proof, and names the longest buildings about which nothing is known.
2. `npm run photos -- --zone <id>`, then the other places listed above. Each photo found moves a wall from "assumed" to "seen": that is the number to raise.
3. For a monument or a public building, also read its free record: Wikipedia and Wikidata, then the Mérimée database of the ministry of Culture (materials, centuries, architects).
4. Only then use your own knowledge, and only on the buildings still "assumed" that people really see.

Never replace a fact with a guess because the guess looks better. When two sources disagree, the one that looked at the wall most recently wins; write both in the `note`.

**Use everything you know.** You were trained on a large part of what was written about France: its towns, monuments, architects, periods and regions. It is the last source, never the first: when photos, maps and records are all silent, a plausible wall is better than a gray one.

- **You know the place** (a basilica, a station, a famous square, a large estate): write down what you know before you build, such as the number of towers, the stone, the period, the architect, what was rebuilt. Look each fact up when you can reach the web, and note the others "known, to check".
- **You only know the kind of place** (a Breton farm, a mining street of the North, a Provençal square): think of the time, the wealth and the use of the building, then of its neighbors, and build what is usual. Note it "assumed".

Three limits:

- **It is a memory, not a proof.** Never write "seen" or "measured" for it, and say so when you are not sure. The first photo found replaces it.
- **For an ordinary building, imagine the ordinary.** Color, plaster, shutters, a wooden door: yes. A balcony, a bow window, a shop, a mural, beams: only if something proves it. People who live there notice those first.
- **A monument starts from what you know, and is published with photos.** Its silhouette can come from the laser scan and your knowledge; its front needs at least one free photo.

**Regions.** The tool gives old houses the habits of their department, and leaves towers, recent buildings and warehouses alone, because they look the same everywhere. These palettes are a starting point written from general knowledge. If you know a region, or have photos of it, correct its lines in `regions.ts`: ten lines improve every village there. Split a region in two when it hides two ways of building.
