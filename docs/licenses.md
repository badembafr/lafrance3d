# What may be published

This page is a working rule, not legal advice.

**The code** is under PolyForm Noncommercial 1.0.0 (`LICENSE`): use it, study it, change it and share it, but not for business. The maintainer alone can allow a commercial use, in writing. Older versions stay under MIT (`LICENSE-MIT`), and nobody can take that back.

**What is not ours keeps its own license**: map data from OpenStreetMap stays under ODbL and can be reused by anyone, even for business; the same goes for each file of `ASSETS.csv`. Never write that the license of the code covers them.

**Allowed licenses, for what you add:** Own work, CC0 1.0, Public domain, MIT, Apache 2.0, OFL 1.1, CC BY 3.0, CC BY 4.0, CC BY-SA 4.0 (3D models and recorded voices only: the file and its changes keep that license), Licence Ouverte 2.0 (etalab-2.0), ODbL 1.0 (map data only). The author must be credited.

**Refused:** NC and ND licenses, "free for personal use", unknown license, screenshots of games or films, anything from Google.

**Photos.** Looking at a free photo to choose a color, a material or a number of windows is fine with any free license; `sources.csv` credits it. Putting its pixels in the game (a straightened facade, a ground texture) needs CC0, public domain, CC BY or Licence Ouverte, and a row in `ASSETS.csv`: never CC BY-SA.

**Cars and objects.** The license of a 3D model covers the work of its author, not the design or the brand of a real car, which belong to its maker. Prefer an invented car: `src/world/life/cars/` describes one with a few curves. The maintainer has accepted a free model inspired by a real sedan (`public/models/cars/sedan.json`), without logo, plate or brand name. If its maker asks, delete the file and its entry in `src/world/life/cars/garage.ts`: nothing else depends on it. Adding another one is the maintainer's decision.

**Buildings.** French law lets private individuals show buildings and sculptures seen from the street, for non-commercial use only (article L122-5, 11° of the Code de la propriété intellectuelle). So the public site carries no advertising and sells nothing. Rebuild shapes and materials, never murals, artworks or posters. The license of the project covers the code, not the architects' rights. Get legal advice before any commercial use.

**Private use.** Keep it in `local/`: it is never published.
