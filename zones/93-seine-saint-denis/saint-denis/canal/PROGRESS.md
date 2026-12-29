# Progress: Canal Saint-Denis

**49% detailed, and 79% of what is worth doing.**

Computed wall by wall from the files of the district, by `npm run report -- --zone 93-seine-saint-denis/saint-denis/canal`. Nobody types these numbers: the checks compute them again and refuse a page that is out of date.

## What to improve, in this order

| | Where | Building | What to do | Free photo | Gain | Name in `facades.json` |
|---|---|---|---|---|---|---|
| 1 | Boulevard Marcel Sembat, near Rue Denfert-Rochereau | 19 m high, 120 m of walls | true wall color (`wall`, `accent`) | to take from the street | +1.6% | `BATIMENT0000000318256791` |
| 2 | Boulevard Marcel Sembat, near Boulevard Jules Guesde | 15 m high, 87 m of walls | true wall color (`wall`, `accent`) | to take from the street | +1.5% | `BATIMENT0000000243401112` |
| 3 | Boulevard Marcel Sembat, near Boulevard Jules Guesde | 8 m high, 85 m of walls | true wall color (`wall`, `accent`) | to take from the street | +1.5% | `BATIMENT0000000243402150` |
| 4 | Boulevard Marcel Sembat, near Villa Danré | 20 m high, 61 m of walls | true wall color (`wall`, `accent`) | to take from the street | +1.1% | `BATIMENT0000000243400859` |
| 5 | Boulevard Jules Guesde, near Rue Moreau | 13 m high, 50 m of walls | true wall color (`wall`, `accent`) | to take from the street | +0.9% | `BATIMENT0000000243400828` |
| 6 | Boulevard Jules Guesde, near Rue Moreau | 11 m high, 43 m of walls | true wall color (`wall`, `accent`) | to take from the street | +0.7% | `BATIMENT0000000243400807` |
| 7 | Boulevard Marcel Sembat, near Rue Denfert-Rochereau | 5 m high, 46 m of walls | true wall color (`wall`, `accent`) | to take from the street | +0.7% | `BATIMENT0000000243400966` |
| 8 | Boulevard Marcel Sembat, near Boulevard Jules Guesde | 30 m high, 42 m of walls | true wall color (`wall`, `accent`) | to take from the street | +0.7% | `BATIMENT0000000243401113` |
| 9 | Rue Ambroise Croizat, near Quai du Port | 6 m high, 75 m of walls | true wall color (`wall`, `accent`) | to take from the street | +0.7% | `BATIMENT0000000243400990` |
| 10 | Impasse de Châteaudun, near Boulevard Marcel Sembat | 16 m high, 71 m of walls | true wall color (`wall`, `accent`) | to take from the street | +0.7% | `BATIMENT0000000243400512` |
| 11 | Boulevard Marcel Sembat, near Quai du Port | 7 m high, 29 m of walls | true wall color (`wall`, `accent`) | to take from the street | +0.5% | `BATIMENT0000000243402149` |
| 12 | Boulevard Marcel Sembat, near Boulevard Jules Guesde | 19 m high, 27 m of walls | true wall color (`wall`, `accent`) | to take from the street | +0.5% | `BATIMENT0000000243400808` |

55 smaller ones will follow once these are done.

Open the game at `#93-seine-saint-denis/saint-denis/canal-plan` and click on a building: its photos, its name, and where to stand for a new photo. Write what you see in `facades.json`, then `npm run district:build -- --zone 93-seine-saint-denis/saint-denis/canal`, `npm run look` and `npm run report`.

## Street by street

| Place | Walls | Detailed | Worth it | State |
|---|---|---|---|---|
| Boulevard Marcel Sembat | 854 m | █████░░░░░ 50% | 60% | to improve |
| Boulevard Jules Guesde | 430 m | ████░░░░░░ 44% | 60% | to improve |
| Rue Denfert-Rochereau | 177 m | ████░░░░░░ 37% | 45% | to improve |
| Impasse de Châteaudun | 347 m | ████░░░░░░ 41% | 45% | to improve |
| Villa Danré | 135 m | ████░░░░░░ 44% | 45% | to improve |
| Rue Ambroise Croizat | 281 m | ██████░░░░ 55% | 45% | enough |
| Quai du Port | 198 m | ████████░░ 79% | 45% | enough |

## What the numbers mean

- 20%: true outline, height from the national map.
- 35%: true volume and roof, measured by laser. Color and windows are those usual for the period.
- 60%: true colors, seen on a photo.
- 85%: true windows, doors and balconies on this very side. A side copied from another one does not count.
- 95%: straightened free photo, with its relief.

Ground, trees, lawns and parked cars are measured by laser everywhere.

Worth it: 95% for a monument, never published under 85%; 70% for a school or a station, 60% for a shopping street, 45% elsewhere. Beyond that, nobody sees the difference. What a street must look like: `docs/quality.md`.
