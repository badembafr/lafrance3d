# Progress: Boulevard de la Villette

**58% detailed, and 92% of what is worth doing.**

Computed wall by wall from the files of the district, by `npm run report -- --zone 75-paris/paris/boulevard-de-la-villette`. Nobody types these numbers: the checks compute them again and refuse a page that is out of date.

## What to improve, in this order

| | Where | Building | What to do | Free photo | Gain | Name in `facades.json` |
|---|---|---|---|---|---|---|
| 1 | Rue de la Grange aux Belles, near Rue Charles Robin | 28 m high, 72 m of walls | true wall color (`wall`, `accent`) | yes | +1.0% | `BATIMENT0000000240766671` |
| 2 | Rue Albert Camus, near Place du Colonel Fabien | 28 m high, 88 m of walls | true wall color (`wall`, `accent`) | yes | +0.9% | `BATIMENT0000000240767023` |
| 3 | Rue Henri Turot, near Avenue Mathurin Moreau | 23 m high, 65 m of walls | true wall color (`wall`, `accent`) | to take from the street | +0.6% | `BATIMENT0000000240766749` |
| 4 | Rue des Chaufourniers, near Rue de Meaux | 9 m high, 32 m of walls | true wall color (`wall`, `accent`) | to take from the street | +0.6% | `BATIMENT0000000240766807` |
| 5 | Rue des Chaufourniers, near Rue de Meaux | 11 m high, 30 m of walls | true wall color (`wall`, `accent`) | to take from the street | +0.6% | `BATIMENT0000000240766809` |
| 6 | Rue de la Grange aux Belles, near Rue Charles Robin | 28 m high, 30 m of walls | true wall color (`wall`, `accent`) | yes | +0.6% | `BATIMENT0000000240766979` |
| 7 | Rue des Chaufourniers, near Avenue Mathurin Moreau | 22 m high, 29 m of walls | true wall color (`wall`, `accent`) | yes | +0.5% | `BATIMENT0000000240766823` |
| 8 | Rue Henri Turot, near Boulevard de la Villette | 22 m high, 39 m of walls | true wall color (`wall`, `accent`) | to take from the street | +0.4% | `BATIMENT0000000240766744` |
| 9 | Rue des Chaufourniers, near Rue de Meaux | 22 m high, 20 m of walls | true wall color (`wall`, `accent`) | to take from the street | +0.4% | `BATIMENT0000000240766964` |
| 10 | Rue de Meaux, near Boulevard de la Villette | 15 m high, 17 m of walls | true wall color (`wall`, `accent`) | to take from the street | +0.3% | `BATIMENT0000000240766652` |
| 11 | Rue Charles Robin, near Avenue Claude Vellefaux | 13 m high, 14 m of walls | true wall color (`wall`, `accent`) | yes | +0.3% | `BATIMENT0000000240767024` |
| 12 | Rue des Chaufourniers, near Rue de Meaux | 17 m high, 13 m of walls | true wall color (`wall`, `accent`) | to take from the street | +0.2% | `BATIMENT0000000240766814` |

12 smaller ones will follow once these are done.

Open the game at `#75-paris/paris/boulevard-de-la-villette-plan` and click on a building: its photos, its name, and where to stand for a new photo. Write what you see in `facades.json`, then `npm run district:build -- --zone 75-paris/paris/boulevard-de-la-villette`, `npm run look` and `npm run report`.

## Street by street

| Place | Walls | Detailed | Worth it | State |
|---|---|---|---|---|
| Rue des Chaufourniers | 367 m | █████░░░░░ 52% | 60% | to improve |
| Rue de la Grange aux Belles | 178 m | ██████░░░░ 55% | 60% | to improve |
| Place du Colonel Fabien | 89 m | ████░░░░░░ 37% | 45% | to improve |
| Rue Charles Robin | 140 m | ██████░░░░ 58% | 60% | to improve |
| Rue Albert Camus | 18 m | ████░░░░░░ 35% | 45% | to improve |
| Avenue Mathurin Moreau | 614 m | ██████░░░░ 62% | 60% | enough |
| Rue Henri Turot | 275 m | █████░░░░░ 48% | 45% | enough |
| Boulevard de la Villette | 224 m | ███████░░░ 69% | 60% | enough |
| Rue de Meaux | 93 m | ██████░░░░ 60% | 60% | enough |
| Rue Louis Blanc | 79 m | ██████░░░░ 58% | 45% | enough |
| Bibliothèque François Villon | 61 m | ████████░░ 78% | 70% | enough |
| Avenue Claude Vellefaux | 50 m | ███████░░░ 70% | 45% | enough |
| Auto-école ASR | 50 m | ████████░░ 84% | 70% | enough |

## What the numbers mean

- 20%: true outline, height from the national map.
- 35%: true volume and roof, measured by laser. Color and windows are those usual for the period.
- 60%: true colors, seen on a photo.
- 85%: true windows, doors and balconies on this very side. A side copied from another one does not count.
- 95%: straightened free photo, with its relief.

Ground, trees, lawns and parked cars are measured by laser everywhere.

Worth it: 95% for a monument, never published under 85%; 70% for a school or a station, 60% for a shopping street, 45% elsewhere. Beyond that, nobody sees the difference. What a street must look like: `docs/quality.md`.
