# Helpers: they prepare, you decide

`access`, `brief`, `next`, `compare`, `overhead`, `years`, `overlay`, `plots`, `walls`, `closures`, `views`, `shops`, `drive`, `moved` and `before-after` save time, above all for a small model. None is compulsory, and they are not the brain: whoever supervises, human or AI, looks at the pictures, may choose otherwise, and the maintainer has the last word on what is beautiful.

**Trust nothing, check everything.** A helper can be wrong, and so can you.

1. Open every photo of the card, several dates and several angles, before choosing a color. One photo in the shade is not a color.
2. No photo? Search further, then use what you know: the usual front of this kind of shop, the habits of this period and this town. Do not wait for the person to describe the place: most never will.
3. What you know is a guess about this very wall. Say "assumed", never "seen". A photo found later always wins.
4. Every wall has several parts: glass, pillars, ground floor, shops. One color for all of them is a mistake (an office building of beige ceramic once came out black).
5. Every shop of the card appears: same kind, same main color, same place, invented name.
6. A street is not finished with its walls. Check one by one, on photos and on the aerial view: ground material, its color and its pattern, repairs, curbs and drains, crossings and lines, parking spaces, bollards and barriers, signs and their direction, lights, bins, parked bikes and motorbikes. The map knows very few of them: what the rules of the game placed is "assumed" until a photo confirms it.
7. Everything rests on something: a block on the quay, a person on a seat, an awning above heads. After adding or moving anything by hand, run `drive`, look at the place from two sides, and compare with a photo. A mistake found by a player becomes one more detector, so that it never comes back.
8. Tell the person what is seen, what is assumed and what failed. Correct only what is really wrong.

**Which one, when**

| You want to | Command |
|---|---|
| turn a few words into a task: which place, what is known and missing there, which photos, what they mean | `brief -- "refais le garage"` |
| see a real street from above, 5 cm a pixel, shade lifted, with a grid of coordinates | `overhead -- --at x,z --side 60 --shadows --photo-only` |
| compare it with the game, same scale, and with the latest flight; in red, walls that follow nothing | `overhead -- --at x,z` |
| know what changed there, and when: every aerial photo with its date | `years -- --at x,z` |
| know which bay of a front is which, where a passage goes and how high a floor is: the walls of the game laid over a 360° photo | `overlay -- --at x,z`, then `--turn` and `--shift` until known buildings fit |
| look at a repair from several points at once, or at up to twelve places before and after | `views -- "x,z,tx,tz" "x,z,tx,tz"`, then with `--since origin/main` |
| see every shop with its sign, its door and its colors | `shops` |
| know what else your change moved | `moved` |
| know which sites are closed to you | `access` |
| find walls, gates and yards that are missing between private land and the street | `plots`, then `plots -- --write` once you have looked |
| see each wall, fence and gate as it really is: free photo of the street on the left, game on the right | `walls -- --zone <id>`, or `--near x,z` |
| see from above what closes a yard or a street for nothing | `closures` |
| judge 24 doubtful walls in one look | `plots -- --doubts` |
| see which building to do next, with its photos | `next`, `compare` |
| know if every street can be driven and every door reached, and what floats, repeats or blocks | `drive`, `inspect` |
| show a change: reality, before, after | `before-after -- --at x,z --toward x,z` |

Roofs lean on an aerial photo: judge the ground, not what stands beside a tall building. `overhead`, `years`, `plots` and `photos` need the sites of `docs/access.md`; without them, everything else still works.

**A helper is not sacred.** One that no longer helps is repaired, simplified or removed, with its row here and its line in `package.json`. One you wrote for yourself and used twice is worth sharing.

**A helper must earn its place.** Before it is kept, it goes through a trial it can fail, against the simplest method and against luck, with its settings chosen before the results are known. No clear gain: it is removed. It never changes a rule, a check or a license.

| Helper | Trial of 27 December 2026 | Result | Decision |
|---|---|---|---|
| order of recognition, used by `next` | first ten buildings, compared with those detailed by hand before it existed | 7 and 6 out of 10; longest front 3 and 5; tallest 3 and 3; luck 3 and 1 | kept |
| `drive` | twenty walls, trenches and potholes hidden in two districts | full walls 9/10, trenches 9/10, potholes 9/10, half walls 5/10 (some can be driven around), no extra alarm | kept |
| `drive`, nonsense in the scene | seats moved away and furniture raised by 0.8 m in two districts | 22 out of 26, the four missed are pieces of furniture; it also found 9 awnings too low that nobody had told. Top of a signpost: one false alarm | kept |
| `drive`, street life | four minutes of simulated life per district, the player's car across a sidewalk | found people up to 134 m away from their path; with a limit of 2.5 m none was left. Chance plays a part: run it twice | kept |
| `drive`, traffic jams and cars that vanish in plain sight | seven simulated minutes at five places, before and after the repair | before, the boulevard was blocked for good after one minute; after, 5 to 9 cars a minute pass near the player and none waits | kept. The first alarm had been taken for a false one: look before you say so |
| `drive`, road missing under the map | four places in Paris looked at from above | mostly a square rebuilt since the map | kept as a question, not as a defect |
| `compare`, picture | nine free photos | the same crossing, fronts and trees can be judged at a glance | kept |
| `compare`, score | each photo must match its own view among nine | 5 out of 9 first, luck 1; but good views only reach 30 to 50 | never shown as a mark, only warns of a wrong or old photo |
| `overlay` | one residence of 1994, first with the direction of the photo as given, then corrected on a tower and a house whose place is known | as given, off by 13 degrees and wrong by a whole bay; corrected, within 2 m at 56 m. It showed that a front read three hours before was on the wrong bay | kept, never without the correction |
| `overhead`, `plots` | one boulevard surveyed with them, then judged from the street | bus lanes, islands, lawns, ramps and gates found that no photo showed; two false crossings and three false walls removed | kept |
| dropping every laser wall that follows no property line | 101 walls of a district, twelve looked at from above | real walls among them, in the shade or on public land | refused alone; kept on 29 December with other proofs: a step of the ground, a hedge on the infrared photo |
| walls that prove themselves, `zone/proof.ts` | three districts, every wall kept or dropped looked at from above, then about twenty from the street | the walls that players had reported are gone, none of the gates and hedges seen on photos is lost | kept, with the look from the street |
| staircases read on the laser, `zone/stairs.ts` | the two of a square by the canal, laid over the photo at 5 cm a pixel | first and last steps within 0.3 m, 15 and 16 steps for about as many on the photo | kept |
| sunken doors, in `drive` | 212 doors of two districts | 0 after the repair, up to 1.7 m of earth before | kept |
| `drive`, trees, cars and shops out of place | ten trees and ten cars moved on purpose in each of two districts | 28 out of 28; it also found 5 trees on the road, 28 cars astride a curb and 4 shops without a door, all repaired | kept |
| `years`, latest flight in `overhead` | a boulevard surveyed at night on the sharpest photo alone, then again with every year | red lanes gone since, a crossing that had been removed by mistake, an island 20 m too short, 70 m of lane separators forgotten | kept: the undated photo never decides alone |
| `moved` | the canal, before and after a day of corrections | 17 views out of 24 changed, all on purpose; people and shrubs made half of the noise, people are now hidden | kept |
| `brief` | twelve requests of a few words, written before the first run | 8 places out of 9 and 7 meanings out of 12; after repair all of them, so the next trial needs new ones | kept: it saves reading, it does not replace the look |
| learning the taste of a person from pairs | sixty invented people | 0 to 6 points better after 40 choices, almost nothing before 20 | removed |

`temperature` draws the map of what rests on photos and what is a guess, and lists the visible buildings to find photos for. Warm means "drawn after a photo", not "right": the office building that came out black was warm. It says nothing of the ground, signs or bollards yet.

The sample is small: run a trial again when a helper changes, and correct this table.
