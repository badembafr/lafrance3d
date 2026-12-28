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
- The skid, the turbo valve and the voices of people have been rebuilt and never heard by an AI: only a player can judge them. A true recording of tires would be better: find a free one, `docs/licenses.md`.
- **Tried by the maintainer on an iPhone 17**: 25 to 60 images per second in low quality, less in car parks and in crowded streets. **Never checked**: the sound of the motors by ear, Firefox, the speed on a real graphics card.

## Next

**Start here, in this order.** Reported by a player on 28 December 2026. Remove a line once it is fixed and seen in the game, then test again what already worked.

0. **Before everything else: Safari closes the page again and again while the canal loads on an iPhone 17** (28 December, 20:30), most likely for lack of memory. Measured on an emulated phone, low quality, one district: about 510 MB of graphics memory at the peak, 400 of it in textures, and 200 to 270 MB of JavaScript; the same before and after the changes of that evening, so the cause is older or elsewhere. Not measured: with the second district open, and on a true iPhone. Ideas: smaller or compressed textures on phones, one district at a time there, and after a crash open the home page instead of the district, so that it cannot loop.
   Same player, same phone: loading is slow, the game freezes for long moments on arrival, and again when one leaves the car for something else or changes vehicle. Find the long tasks on a phone (arrival, each change of vehicle, opening of the next district), prepare them before they are needed, in small pieces, and set a limit in `docs/performance.md` that a check enforces. No new street before the game is smooth on a phone.
   Loading also stops and starts again from 0: either Safari closes the page and opens it again, or `outdated` in `src/main.ts` reloads it (new on 28 December). Tell which one first, and never lose what was already downloaded.
1. The middle school beside square Pierre de Geyter, an important place: today blank concrete walls. Every front, the entrance and its gray gate, from free photos; then the school Les Gueldres and the streets between the square and the canal.
2. The square itself: its true fence and gates, play areas, ball courts, sand for petanque, statue. Sources: the map, the sharp aerial photo, the photos of 17 July 2022. Its lone brick wall was a mistake of the laser and is gone: look for others like it, one by one. Dropping every isolated wall by rule was tried, and took true ones away.
3. Posts: players find too many of them on the sidewalks of boulevard Marcel Sembat. Count them again on photos, street by street, and remove every row that no photo proves.
   Along the tram, the true ones are missing: tall black columns whose upper part is a white light, seen on the free photos of the stop, and the short posts with a white head. Place them where the aerial photo shows their shadows.
   A blank white sign on a pole stands beside Villa Danre for no reason: find why, remove it, and look for others.
4. Walls that make sense: a plot is closed up to the building, with a gate where one enters. Corner of rue Denfert-Rochereau. A check in `drive` for a wall that stops a car with nothing to see.
5. Fronts of the shops near the tram stop, from photos. The supermarket is now opposite the crossing. It is still one plain bay: give it the full front of a supermarket, several bays wide, with its awning, automatic door, posters, carts, plants and pallets, from a free photo, or marked assumed. The passage to its right is open in real life: the floors go over it and a gate stands at the back. `annexes` fills it down to the ground, which is wrong: let an annex start above a height, and open the way. At the corner of boulevard Marcel Sembat and rue du 4 Septembre there is a kind of pizzeria, a player says: find its exact front on photos, give it the look of one and an invented name.
6. Zebra crossings wherever the law and the map want one. The other streets may still show two lanes where there is one, and parked cars where nobody parks.
7. Tire marks that follow the graphics setting: fewer and shorter in low quality, longer in high.
8. The slats of a wooden fence vanish from afar; a shrub hangs over the water of the quay; grass grows on sidewalks.
9. Loading: the message of the home page on a small phone.
10. Drivers with common sense: stuck behind the player for long, or when the player flashes the headlights, they back up a little; when there is room beside, they go around instead of waiting. Never onto a sidewalk with people, nor against the traffic.

Fixed that day and still to be judged by a player: the low quality, which stayed on a tiny blurred image; the brake that stopped the car for people behind a wall; the slower car on grass; the skid, the turbo valve and the voices.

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
