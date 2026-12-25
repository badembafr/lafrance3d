# Progress: Boulevard de la Villette

**35% detailed, and 62% of what is worth doing.**

Computed wall by wall from the files of the district, by `npm run report -- --zone 75-paris/paris/boulevard-de-la-villette`. Nobody types these numbers: the checks compute them again and refuse a page that is out of date.

## What to improve, in this order

| | Where | Building | What to do | Free photo | Gain | Name in `facades.json` |
|---|---|---|---|---|---|---|
| 1 | Avenue Mathurin Moreau, near Rue des Chaufourniers | 24 m high, 195 m of walls | true wall color (`wall`, `accent`) | yes | +3.6% | `BATIMENT0000000240766742` |
| 2 | Rue des Chaufourniers, near Avenue Mathurin Moreau | 29 m high, 116 m of walls | true wall color (`wall`, `accent`) | yes | +2.2% | `BATIMENT0000000240766819` |
| 3 | Avenue Mathurin Moreau, near Rue des Chaufourniers | 23 m high, 105 m of walls | true wall color (`wall`, `accent`) | yes | +2.0% | `BATIMENT0000000240766862` |
| 4 | Avenue Mathurin Moreau, near Rue des Chaufourniers | 24 m high, 94 m of walls | true wall color (`wall`, `accent`) | yes | +1.7% | `BATIMENT0000000253250460` |
| 5 | Rue des Chaufourniers, near Avenue Mathurin Moreau | 31 m high, 81 m of walls | true wall color (`wall`, `accent`) | to take from the street | +1.5% | `BATIMENT0000000240766854` |
| 6 | Bibliothèque François Villon, Rue Charles Robin | 17 m high, 61 m of walls | true color, windows and balconies (`wall`, `compositions`) | yes | +1.4% | `BATIMENT0000000240766686` |
| 7 | Rue des Chaufourniers, near Avenue Mathurin Moreau | 23 m high, 68 m of walls | true wall color (`wall`, `accent`) | yes | +1.2% | `BATIMENT0000000240766861` |
| 8 | Rue Charles Robin, near Avenue Claude Vellefaux | 26 m high, 74 m of walls | true wall color (`wall`, `accent`) | yes | +1.2% | `BATIMENT0000000240766768` |
| 9 | Auto-école ASR, Rue Charles Robin | 25 m high, 50 m of walls | true color, windows and balconies (`wall`, `compositions`) | yes | +1.1% | `BATIMENT0000000240766689` |
| 10 | Boulevard de la Villette, near Place du Colonel Fabien | 9 m high, 55 m of walls | true wall color (`wall`, `accent`) | yes | +1.0% | `BATIMENT0000000240766735` |
| 11 | Rue de la Grange aux Belles, near Rue Charles Robin | 28 m high, 72 m of walls | true wall color (`wall`, `accent`) | yes | +1.0% | `BATIMENT0000000240766671` |
| 12 | Boulevard de la Villette, near Rue Louis Blanc | 5 m high, 68 m of walls | true wall color (`wall`, `accent`) | yes | +1.0% | `BATIMENT0000000000155117` |

54 smaller ones will follow once these are done.

Open the game at `#75-paris/paris/boulevard-de-la-villette-plan` and click on a building: its photos, its name, and where to stand for a new photo. Write what you see in `facades.json`, then `npm run district:build -- --zone 75-paris/paris/boulevard-de-la-villette`, `npm run look` and `npm run report`.

## Street by street

| Place | Walls | Detailed | Worth it | State |
|---|---|---|---|---|
| Avenue Mathurin Moreau | 614 m | ███░░░░░░░ 35% | 60% | to improve |
| Rue des Chaufourniers | 367 m | ███░░░░░░░ 35% | 60% | to improve |
| Boulevard de la Villette | 224 m | ████░░░░░░ 35% | 60% | to improve |
| Rue de la Grange aux Belles | 178 m | ████░░░░░░ 35% | 60% | to improve |
| Rue Charles Robin | 140 m | ████░░░░░░ 35% | 60% | to improve |
| Rue Henri Turot | 275 m | ████░░░░░░ 35% | 45% | to improve |
| Rue de Meaux | 93 m | ████░░░░░░ 35% | 60% | to improve |
| Bibliothèque François Villon | 61 m | ████░░░░░░ 35% | 70% | to improve |
| Auto-école ASR | 50 m | ████░░░░░░ 35% | 70% | to improve |
| Place du Colonel Fabien | 89 m | ████░░░░░░ 35% | 45% | to improve |
| Rue Louis Blanc | 79 m | ████░░░░░░ 35% | 45% | to improve |
| Avenue Claude Vellefaux | 50 m | ████░░░░░░ 35% | 45% | to improve |
| Rue Albert Camus | 18 m | ████░░░░░░ 35% | 45% | to improve |

## What the numbers mean

- 20%: true outline, height from the national map.
- 35%: true volume and roof, measured by laser. Color and windows are those usual for the period.
- 60%: true colors, seen on a photo.
- 85%: true windows, doors and balconies on this very side. A side copied from another one does not count.
- 95%: straightened free photo, with its relief.

Ground, trees, lawns and parked cars are measured by laser everywhere.

Worth it: 95% for a monument, never published under 85%; 70% for a school or a station, 60% for a shopping street, 45% elsewhere. Beyond that, nobody sees the difference. What a street must look like: `docs/quality.md`.
