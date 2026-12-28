# Districts

Written by `npm run report`: do not edit it. Two versions in conflict? `npm run lists` writes it again.

A folder is always `department/town/district`. `npm run district` chooses it by itself from the official address database, and gives the district the name of its monument, its station, its square or its longest street. Nobody types a folder name.

## Paris (75)

| District | Detailed | Of what is worth doing | First thing to improve |
|---|---|---|---|
| [Boulevard de la Villette](75-paris/paris/boulevard-de-la-villette/PROGRESS.md) | 64% | 96% | Rue Henri Turot, near Avenue Mathurin Moreau |

## Saint-Denis (93)

| District | Detailed | Of what is worth doing | First thing to improve |
|---|---|---|---|
| [Boulevard Marcel Sembat](93-seine-saint-denis/saint-denis/boulevard-marcel-sembat/PROGRESS.md) | 41% | 77% | École maternelle Les Gueldres, Place du Square Pierre de Geyter |
| [Canal Saint-Denis](93-seine-saint-denis/saint-denis/canal/PROGRESS.md) | 48% | 78% | Boulevard Marcel Sembat, near Rue Denfert-Rochereau |

## Inside a district

| File | What it holds |
|---|---|
| `PROGRESS.md` | how true each wall is, and what to improve first; written by `npm run report` |
| `FIDELITY.md` | what is measured, deduced or made up |
| `facades.json` | true colors, windows and balconies, building by building |
| `photo-facades.json` | facades taken from a free photo |
| `structures.json` | what makes the place recognizable: square, quay, stairs, walls, monument |
| `surroundings.json` | what one sees around: colors of the buildings read on photos, and levels of the water |
| `sources.csv` | links to the free photos, with author and license |

The files the browser reads are in `public/zones/`, in the same folders. They are generated: never edit them.
