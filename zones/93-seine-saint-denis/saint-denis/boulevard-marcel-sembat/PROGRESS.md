# Progress: Boulevard Marcel Sembat

**41% detailed, and 77% of what is worth doing.**

Computed wall by wall from the files of the district, by `npm run report -- --zone 93-seine-saint-denis/saint-denis/boulevard-marcel-sembat`. Nobody types these numbers: the checks compute them again and refuse a page that is out of date.

## What to improve, in this order

| | Where | Building | What to do | Free photo | Gain | Name in `facades.json` |
|---|---|---|---|---|---|---|
| 1 | École maternelle Les Gueldres, Place du Square Pierre de Geyter | 9 m high, 134 m of walls | true color, windows and balconies (`wall`, `compositions`) | yes | +2.4% | `BATIMENT0000000243400514` |
| 2 | Boulevard Marcel Sembat, near Rue Nicolas Leblanc | 12 m high, 58 m of walls | true wall color (`wall`, `accent`) | to take from the street | +0.9% | `BATIMENT0000000243400904` |
| 3 | Boulevard Marcel Sembat, near Rue Nicolas Leblanc | 28 m high, 53 m of walls | true wall color (`wall`, `accent`) | to take from the street | +0.8% | `BATIMENT0000000318256792` |
| 4 | Rue Désiré Lelay, near Place de la Résistance | 7 m high, 47 m of walls | true wall color (`wall`, `accent`) | to take from the street | +0.7% | `BATIMENT0000000243401198` |
| 5 | Boulevard Marcel Sembat, near Rue Nicolas Leblanc | 12 m high, 44 m of walls | true wall color (`wall`, `accent`) | to take from the street | +0.6% | `BATIMENT0000000243400949` |
| 6 | Boulevard Marcel Sembat, near Rue Nicolas Leblanc | 4 m high, 43 m of walls | true wall color (`wall`, `accent`) | to take from the street | +0.6% | `BATIMENT0000000318256795` |
| 7 | Place de la Résistance, near Rue Riant | 14 m high, 37 m of walls | true wall color (`wall`, `accent`) | to take from the street | +0.5% | `BATIMENT0000000243401233` |
| 8 | Boulevard Marcel Sembat, near Rue Nicolas Leblanc | 11 m high, 34 m of walls | true wall color (`wall`, `accent`) | to take from the street | +0.5% | `BATIMENT0000000243400903` |
| 9 | Place du Square Pierre de Geyter, near Rue Denfert-Rochereau | 9 m high, 63 m of walls | true wall color (`wall`, `accent`) | yes | +0.5% | `BATIMENT0000000002641843` |
| 10 | Boulevard Marcel Sembat, near Rue Nicolas Leblanc | 7 m high, 33 m of walls | true wall color (`wall`, `accent`) | to take from the street | +0.5% | `BATIMENT0000000243400965` |
| 11 | Place de la Résistance, near Rue Riant | 12 m high, 60 m of walls | true wall color (`wall`, `accent`) | to take from the street | +0.5% | `BATIMENT0000000243401225` |
| 12 | Boulevard Marcel Sembat, near Rue Nicolas Leblanc | 7 m high, 32 m of walls | true wall color (`wall`, `accent`) | to take from the street | +0.5% | `BATIMENT0000000243400874` |

92 smaller ones will follow once these are done.

Open the game at `#93-seine-saint-denis/saint-denis/boulevard-marcel-sembat-plan` and click on a building: its photos, its name, and where to stand for a new photo. Write what you see in `facades.json`, then `npm run district:build -- --zone 93-seine-saint-denis/saint-denis/boulevard-marcel-sembat`, `npm run look` and `npm run report`.

## Street by street

| Place | Walls | Detailed | Worth it | State |
|---|---|---|---|---|
| Boulevard Marcel Sembat | 878 m | ████░░░░░░ 44% | 60% | to improve |
| École maternelle Les Gueldres | 134 m | ████░░░░░░ 35% | 70% | to improve |
| Rue Désiré Lelay | 189 m | ████░░░░░░ 40% | 60% | to improve |
| Rue Riant | 218 m | ████░░░░░░ 38% | 45% | to improve |
| Place du Square Pierre de Geyter | 532 m | ████░░░░░░ 42% | 45% | to improve |
| Impasse Thiers | 255 m | ████░░░░░░ 40% | 45% | to improve |
| Place de la Résistance | 88 m | ███░░░░░░░ 35% | 45% | to improve |
| Rue Raspail | 72 m | ████░░░░░░ 35% | 45% | to improve |
| Rue Lorget | 67 m | ████░░░░░░ 35% | 45% | to improve |
| ECF | 65 m | ██████░░░░ 60% | 70% | to improve |
| Rue du 4 Septembre | 124 m | ████░░░░░░ 40% | 45% | to improve |
| Rue Nicolas Leblanc | 52 m | ████░░░░░░ 35% | 45% | to improve |
| Quai du Square | 43 m | ████░░░░░░ 35% | 45% | to improve |
| Rue Génin | 29 m | ████░░░░░░ 35% | 45% | to improve |
| Passerelle Thiers | 15 m | ████░░░░░░ 35% | 45% | to improve |
| Rue Denfert-Rochereau | 13 m | ████░░░░░░ 35% | 45% | to improve |
| Rue Bobby Sands | 12 m | ████░░░░░░ 35% | 45% | to improve |
| Rue Aubert | 7 m | ██████░░░░ 60% | 45% | enough |

## What the numbers mean

- 20%: true outline, height from the national map.
- 35%: true volume and roof, measured by laser. Color and windows are those usual for the period.
- 60%: true colors, seen on a photo.
- 85%: true windows, doors and balconies on this very side. A side copied from another one does not count.
- 95%: straightened free photo, with its relief.

Ground, trees, lawns and parked cars are measured by laser everywhere.

Worth it: 95% for a monument, never published under 85%; 70% for a school or a station, 60% for a shopping street, 45% elsewhere. Beyond that, nobody sees the difference. What a street must look like: `docs/quality.md`.
