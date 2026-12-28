# Pick up where we left off

1. Read `AGENTS.md`, `ai/method.md`, `docs/architecture.md`, `docs/roadmap.md`, then `git log --oneline -15`.
2. `npm ci && npm run setup && npm run verify`. If it fails, fix that first.
3. `npm run dev`, and look at the game before changing it.
4. Take the first line of "Next" that nobody is doing, unless the person asked for something else. Say in one sentence what you start.

## State

- **Open districts**: canal Saint-Denis (300 by 370 m, the example to follow: every kind of survey is used there) and boulevard de la Villette, Paris, added by a contributor.
- **By** car, bike, boat, barge, tram, on foot and swimming; from the sky; at four times of day. The car gets damaged and is repaired at the garage, tires burst, water splashes, the lock works, the garage and the underground car parks open. Keys can be changed.
- The square kilometer around a district is only a background: seen from the street it is far too simple, and the maintainer refused to open it. `docs/quality.md` holds the picture that passes and the one that does not.
- A third car, a sport estate with a V8, is kept by the maintainer in `local/`. Its author does not want it given to an AI: never open it, render it or look at pictures of it. `npx tsx tools/models/car.ts estate <file>` converts it, one line in `garage.ts` and in `ASSETS.csv` adds it, and only the maintainer judges how it looks.
- **Never checked**: the sound of the motors by ear, the game on a real phone, in Firefox and in Safari, the speed on a real graphics card.

## Next

- Yards, gates, lanes and lawns of the other streets of the canal district, seen from above as was done for boulevard Jules Guesde and boulevard Marcel Sembat: `npm run overhead -- --at x,z --shadows`.
- More places to enter, with `street/rooms.ts`: the bakery, a hall, a furnished flat.
- The true shape of the T8.
- Joining Saint-Denis and la Villette along the canal: **the maintainer starts it**, do not begin alone.
- Then new districts, monuments first: basilica, Porte de Paris, Légion d'honneur, town center, place du 8 Mai 1945, market. Not the Île-Saint-Denis side. Their data has to be downloaded where the sites of `docs/add-a-district.md` are allowed.

## Before you stop

For the maintainer's own sessions, update "State" and "Next" above, in a few lines, without any personal detail. Then follow `sync.md`.
