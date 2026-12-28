# Add a district

About ten minutes of computer time, and few tokens: see `ai/spend-less.md`.

1. **Build.** `npm run district -- --place "<public place, town>" [--side 250|500|1000]`. It downloads IGN and OpenStreetMap data, Panoramax and Wikimedia Commons photos, builds the city, and chooses its name and its folder: `department/town/district`. `--name "<public name>"` replaces the name. Below, `<id>` is that folder, or just its end: `canal` is enough. Two neighboring squares touch exactly.
2. **Read.** `npm run report -- --zone <id>`: what is good, what is missing, what to improve first.
3. **Look.** `npm run look -- --zone <id>`: one picture to open, in `cache/look/`. Compare it with `docs/quality.md`.
4. **Know how far to go.** `zones/<id>/PROGRESS.md`, written by the report, gives the detail of each street in percent and the level worth reaching. An ordinary wall needs little; a school or a large colored building changes the whole street; a monument must be very detailed, or the district is refused.
5. **Look for photos.** `npm run photos -- --zone <id>` searches every free source and lists which photo to open for each building. The more you look at, the closer the street gets: `docs/photos.md`.
6. **Improve** the three most visible things, in `zones/<id>/*.json` (examples in `zones/93-seine-saint-denis/saint-denis/canal`), then apply them and look again. Three rounds at most.
   - **A facade** takes one line in `facades.json`: `"BATIMENT...": { "recipe": "cut-stone", "wall": "#d9ccb4", "note": "seen on ..." }`. The recipes (`tools/zone/recipes.ts`: cut stone, Haussmann, 1960s brick tower, concrete slab, millstone house, granite house, half-timbered...) give material, rhythm and colors at once; what you saw on the building wins. Building numbers are in `PROGRESS.md`. A new kind of building that you meet twice deserves a new recipe.
   - `npm run restyle -- --zone <id>` applies facades, fences, walls and signs in one second, without downloading anything. Only terrain and trees need `npm run district:build`.
   - **The street itself**: `npm run overhead -- --zone <id> --at x,z --side 60 --shadows --photo-only` shows lanes, islands, lawns, gates and ramps. Survey them in `structures.json`: copy an entry of the canal district, change its points.
   - `npm run plots -- --zone <id>` lists the walls, fences and gates missing between private land and the street.
   - Garage ramps, railways, tram lawns, platforms, retaining walls, wooden fences, crossings: the game deduces them. If one is wrong, repair the rule (`docs/lessons.md`), not the place.
   Then `npm run inspect -- --zone <id>`: it walks through the district and lists, with coordinates, furniture on the road, bridges that cannot be crossed, drops without a wall, cars that overlap, people on the tracks. Repair, or write in `FIDELITY.md` what remains.
7. **Tell the truth** in `zones/<id>/FIDELITY.md`: measured, deduced, made up, and known gaps. A good example: `zones/75-paris/paris/boulevard-de-la-villette`.
8. Send it by following `ai/sync.md`, with the pictures. Only the district goes in: a change of the code is another pull request.

**From a cloud session** (Claude on the web, Codespaces), allow these sites first, or the download stops at its first line. In Claude on the web: the settings of the environment, network access, custom list. The files that are not pushed are lost when the machine stops: commit and push after each step.

**They cannot be allowed?** Say so in one sentence and go on with what needs nothing: the data of the open districts is already here, so facades, streets, code and tests can all be improved. For a new district, run step 1 on a computer of the person, or ask the maintainer to download it. Never look for another way around a refusal.

```text
data.geopf.fr
overpass-api.de
api.panoramax.xyz
panoramax.openstreetmap.fr
panoramax-storage-public-fast.s3.gra.perf.cloud.ovh.net
commons.wikimedia.org
thumb.wikimedia.org
upload.wikimedia.org
velib-metropole-opendata.smovengo.cloud
```

Some places are never rebuilt: `docs/sensitive-places.md`. The download refuses them by itself.

In the game, `#<id>-plan` shows which facades are covered by free photos, and where to stand for the others. Photos stay with their authors: `sources.csv` links to them, the files are never committed.

Optional surroundings: `pip install -r tools/requirements.txt`, then `python3 -I tools/surroundings/build.py <tile>.copc.laz <id>`.
