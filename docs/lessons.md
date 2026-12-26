# Lessons

Every bug seen by a player becomes one line here **and** something that finds it alone the next time: a rule in the code, a test, or a detector of `npm run inspect`. This is how the project gets better by itself, with fewer tokens at each district.

**The loop**: a player reports, or `npm run inspect` finds, or you see something odd in `npm run look`. Find the cause, not the place. Fix the rule for every district, never one coordinate. Add the test or the detector. Write the line below. If a lesson repeats another one, merge them.

| What was seen | Why | Rule, and where it lives |
|---|---|---|
| Traffic lights, bins, bike docks on the road | each object was placed by its own code | one class decides: no room, no object. `street/placing.ts` |
| A dock or a refuge blocked the street | what is mapped as a point has a size | size and direction are checked before placing. `street/placing.ts` |
| Bus shelters at a tram stop | one shelter for everything | tram shelters stand on the mapped platforms. `street/tram-stop.ts` |
| A garage ramp looked like a hole | the laser sees the bottom, not the walls | small hollows are filled, those a car can reach become a ramp with walls and a door. `street/relief.ts` |
| A pit in the street beside an underpass | the measured ground spills over the wall | behind a retaining wall, the ground is at its top. `holdGround` in `street/relief.ts` |
| A railway was a tarmac lot | only streets were read | tracks, ballast, wires and a fence wherever the map has rails. `life/railway.ts` |
| A footbridge nobody could cross | the parapet of the quay ran across its ends | walls open over the landings too; `inspect` walks across |
| Trees on the tram track | a crown seen by the laser hides the trunk | no trunk within 3.7 m of a track, one lawn from end to end. `scenery.ts`, `ground.ts` |
| The car sank into a platform | it was drawn, but was not ground | what can be driven on is ground: `withPlatforms`; `bump` makes it felt |
| Two buildings had each other's color, one had invented balconies | the default style was taken for a fact | nothing is invented: no survey, no balcony. A resident who describes the street is a survey, a screenshot of Street View is not. `zone/style.ts`, `zone/recipes.ts` |
| Cars inside each other | they looked at distances between centers | footprints, checked along the way ahead, and a last refusal before moving. `traffic.ts`, `shared/boxes.ts` |
| People stuck behind a parked car, or walking on the tracks | they followed a line | they step aside, turn around, and only cross where it is allowed. `life/sidestep.ts`, `life/passages.ts` |
| People inside bushes | leaves were not an obstacle | a thick bush stops people. `scenery.ts` |
| Feet that slide | legs were moved by angles | the foot is planted, the leg follows. `human.ts` |
| Pinching zoomed the page on a phone | the browser took the gesture | `touch-action` and the gestures of Safari. `controls.ts`, `base.css` |
| The game opened by itself, or died, from the home page | the graphics card failed before anyone played | prepared again behind the home page. `main.ts` |
| A real e-mail almost became public | "Squash and merge" rewrites the author | "Create a merge commit", `npm run setup`, push guard |
| A school had "no photo" although twenty free ones existed | only one source was searched | `npm run photos` asks every free source; `docs/photos.md` says where to look next |
| A village anywhere in France would have looked like a Paris suburb | one palette for the whole country | old houses follow their department. `zone/regions.ts` |
| Red or ocher plaster drawn as brick | the material was guessed from the color | the region and the survey name the material: `plaster`, `rubble`, `blocks`, `timber`. `zone/style.ts` |
| Real wall colors were downloaded and never used | OpenStreetMap tags were read for other needs | every source is gathered before a guess, and the report counts the proofs. `zone/evidence.ts` |
