# Pick up where we left off

1. Read `AGENTS.md`, `ai/method.md`, `docs/architecture.md`, `docs/roadmap.md`, then `git log --oneline -15`.
2. `npm ci && npm run setup && npm run verify`. If it fails, fix that first.
3. `npm run dev`, and look at the game before changing it.
4. Take the first line of "Next" that nobody is doing, unless the person asked for something else. Say in one sentence what you start.

## State

- **Open districts**: canal Saint-Denis (300 by 370 m, the example to follow: every kind of survey is used there), boulevard Marcel Sembat, joined to it without any loading, and boulevard de la Villette, Paris, added by a contributor.
- **The long road** from Saint-Denis to la Villette is open to everybody, one piece each: `npm run road`, then `road.md`. Piece 1 is done, the project builds piece 2, and pieces are taken from both ends.
- **By** car, bike, boat, barge, tram, on foot and swimming; from the sky; at four times of day. The car gets damaged and is repaired at the garage, tires burst, water splashes, the lock works, the garage and the underground car parks open. Keys can be changed.
- The square kilometer around a district is only a background: seen from the street it is far too simple, and the maintainer refused to open it. `docs/quality.md` holds the picture that passes and the one that does not.
- A third car, a sport estate with a V8, is kept by the maintainer in `local/`. Its author does not want it given to an AI: never open it, render it or look at pictures of it. `npx tsx tools/models/car.ts estate <file>` converts it, one line in `garage.ts` and in `ASSETS.csv` adds it, and only the maintainer judges how it looks.
- **Tried by the maintainer on an iPhone 17**: 25 to 60 images per second in low quality, less in car parks and in crowded streets. **Never checked**: the sound of the motors by ear, Firefox, the speed on a real graphics card.

## Next

**Reported by a player on 28 December 2026, in this order.** Remove a line once it is fixed, seen in the game, and put back to the test beside what already worked.

1. An invisible wall in front of the supermarket next to the tram stop. Then a check for every district: a wall that stops a car must have something to see.
2. North-east carriageway of boulevard Marcel Sembat: one lane and parking spaces on the right, not two lanes with a dashed line between them. Check the other streets for the same mistake.
3. Fronts of the shops near the tram stop: the supermarket stands opposite the crossing as one leaves the stop.
4. Zebra crossings wherever the law and the map want one, drawn by themselves.
5. Walls that make sense: a plot is closed up to the building, with a gate where one enters, never a lone wall beside an open gap. Corner of rue Denfert-Rochereau.
6. From afar the slats of a wooden fence vanish and only its posts remain; a shrub hangs over the water of the quay; grass grows on a sidewalk in front of a door.
7. People talk too much, always to complain, and always with the same words: a few of them only, kind or funny most of the time, never when the player comes from behind, with natural voices.
8. People step aside by themselves from far away, and whoever bumps into them is the one who is pushed: they must be pushed, and still walk where they were going. Some walk on the rails.
9. The noise of a skid is ugly: tires that really scream, according to the car, with the turbo and its valve.
10. The clipped limes of square Pierre de Geyter are perfect boxes: uneven leaves, gaps, trunks that go up into them.
11. The streets around the square, on the side of the canal, and the school Les Gueldres are still too simple: a wish of a player, right after the bugs.

**Then:**

- The next piece of the long road: `road.md`. The map comes before everything else.
- The GPS: on foot and by bike it only knows the streets, not the paths and crossings of OpenStreetMap, so that it sometimes makes a long detour. `game/navigation.ts`
- A faint purple tint on the ground, within a few meters of the side of a district.
- Yards, gates, lanes and lawns of the other streets of the canal district, seen from above as was done for boulevard Jules Guesde and boulevard Marcel Sembat: `npm run overhead -- --at x,z --shadows`.
- More places to enter, with `street/rooms.ts`: the bakery, a hall, a furnished flat.
- The true shape of the T8.
- Then new districts, monuments first: basilica, Porte de Paris, Légion d'honneur, town center, place du 8 Mai 1945, market. Not the Île-Saint-Denis side. Their data has to be downloaded where the sites of `docs/add-a-district.md` are allowed.

## Before you stop

For the maintainer's own sessions, update "State" and "Next" above, in a few lines, without any personal detail. Then follow `sync.md`.
