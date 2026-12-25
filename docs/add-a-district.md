# Add a district

About ten minutes of computer time, and few tokens: see `ai/spend-less.md`.

1. **Build.** `npm run district -- --place "<public place, town>" [--side 250|500|1000]`. It downloads IGN, OpenStreetMap and Panoramax data, builds the city, and chooses its name and its folder: `department/town/district`. `--name "<public name>"` replaces the name. Below, `<id>` is that folder, or just its end: `canal` is enough. Two neighboring squares touch exactly.
2. **Read.** `npm run report -- --zone <id>`: what is good, what is missing, what to improve first.
3. **Look.** `npm run look -- --zone <id>`: one picture to open, in `cache/look/`. Compare it with `docs/quality.md`.
4. **Know how far to go.** `zones/<id>/PROGRESS.md`, written by the report, gives the detail of each street in percent and the level worth reaching. An ordinary wall needs little; a school or a large colored building changes the whole street; a monument must be very detailed, or the district is refused.
5. **Improve** the three most visible things, in `zones/<id>/*.json` (examples in `zones/93-seine-saint-denis/saint-denis/canal`), then `npm run district:build -- --zone <id>` and look again. Three rounds at most.
   Then stand on the main crossings and look for what the game places by itself: traffic lights, bike docks, parked cars and traffic must not be on the wrong lane. Move what a survey file can move; write the rest in `FIDELITY.md`.
6. **Tell the truth** in `zones/<id>/FIDELITY.md`: measured, deduced, made up, and known gaps. A good example: `zones/75-paris/paris/boulevard-de-la-villette`.
7. Send it by following `ai/sync.md`, with the pictures. Only the district goes in: a change of the code is another pull request.

**From a cloud session**, allow these sites first, or the download stops at its first line. The files that are not pushed are lost when the machine stops: commit and push after each step.

```text
data.geopf.fr
overpass-api.de
api.panoramax.xyz
panoramax.openstreetmap.fr
panoramax-storage-public-fast.s3.gra.perf.cloud.ovh.net
velib-metropole-opendata.smovengo.cloud
```

Some places are never rebuilt: `docs/sensitive-places.md`. The download refuses them by itself.

In the game, `#<id>-plan` shows which facades are covered by free photos, and where to stand for the others. Photos stay with their authors: `sources.csv` links to them, the files are never committed.

Optional surroundings: `pip install -r tools/requirements.txt`, then `python3 -I tools/surroundings/build.py <tile>.copc.laz <id>`.
