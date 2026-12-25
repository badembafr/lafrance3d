# Pick up where we left off

1. Read `AGENTS.md`, `docs/architecture.md`, `docs/roadmap.md`, then `git log --oneline -15`.
2. `npm ci && npm run setup && npm run verify`. If it fails, fix that first.
3. `npm run dev`, and look at the game before changing it.
4. Ask which public place to work on next, unless the person already said it.

## State

- One district is open: canal Saint-Denis, 300 by 370 m, about 4 km of streets. The square kilometer around it is only a background: seen from the street, its facades, sidewalks, trees and parked cars are far too simple, and the maintainer refused it. `docs/quality.md` holds the picture that passes and the one that does not.
- By car (sport sedan or electric coupe, from the seat or from outside), by bike, on foot (walk, sprint) and from the sky, at four times of day.
- Street life since December 26: people step aside, cross where it is allowed and talk; the tram takes passengers; a boat waits on the canal; ten kinds of vehicles; GPS; Performance setting. `docs/lessons.md` tells why each rule exists.
- **First things to improve**: the ground of the surroundings, still a blurred photo; then the cockpit of the sedan, which borrows the cabin of the coupe (round wheel, leather with seams, vents, console, wider screen).
- Then a third car, a sport estate with a V8, which the maintainer keeps in `local/`. Its author does not want it given to an AI: never open it, render it or look at pictures of it. `npx tsx tools/models/car.ts estate <file>` converts it, one line in `garage.ts` and in `ASSETS.csv` adds it, and only the maintainer judges how it looks.
- Then new districts, monuments first: basilica, Porte de Paris, Légion d'honneur, town center, place du 8 Mai 1945, market, Carrefour. "Cité Fourk" has to be confirmed with the maintainer. Not the Île-Saint-Denis side. Their data has to be downloaded from the maintainer's computer: `npm run district -- --place "basilique, Saint-Denis"`.
- Never checked: the sound of the motors by ear, the game on a real phone, in Firefox and in Safari, the speed on a real graphics card.

## Before you stop

For the maintainer's own sessions, update "State" above, in a few lines, without any personal detail. Then follow `sync.md`.
