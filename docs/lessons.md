# Lessons

Every bug seen by a player becomes one line here **and** something that finds it alone the next time: a rule in the code, a test, or a detector of `npm run inspect`. This is how the project gets better by itself, with fewer tokens at each district.

**The loop**: a player reports, or `npm run inspect` finds, or you see something odd in `npm run look`. Find the cause, not the place. Fix the rule for every district, never one coordinate. Add the test or the detector. Write the line below. If a lesson repeats another one, merge them.

| What was seen | Why | Rule, and where it lives |
|---|---|---|
| Traffic lights, bins, bike docks on the road | each object was placed by its own code | one class decides: no room, no object. `street/placing.ts` |
| A dock or a refuge blocked the street | what is mapped as a point has a size | size and direction are checked before placing. `street/placing.ts` |
| Bus shelters at a tram stop | one shelter for everything | tram shelters stand on the mapped platforms. `street/tram-stop.ts` |
| A garage ramp looked like a hole, then a door that never opened | the laser sees the bottom, not the walls | small hollows are filled, those a car can reach become a ramp with walls, a door that opens and a car park behind it. `street/relief.ts`, `street/rooms.ts` |
| A pit in the street beside an underpass | the measured ground spills over the wall | behind the wall of such a `pit`, the ground is at its top. `holdGround` in `street/relief.ts` |
| A railway was a tarmac lot | only streets were read | tracks, ballast, wires and a fence wherever the map has rails. `life/railway.ts` |
| A footbridge nobody could cross | the parapet of the quay ran across its ends | walls open over the landings too; `inspect` walks across |
| Trees on the tram track | a crown seen by the laser hides the trunk | no trunk within 3.7 m of a track, one lawn from end to end. `scenery.ts`, `ground.ts` |
| The car sank into a platform | it was drawn, but was not ground | what can be driven on is ground: `withPlatforms`; `bump` makes it felt |
| Two buildings had each other's color, one had invented balconies | the default style was taken for a fact | nothing is invented: no survey, no balcony. A resident who describes the street is a survey, a screenshot of Street View is not. `zone/style.ts`, `zone/recipes.ts` |
| Cars inside each other | they looked at distances between centers | footprints, checked along the way ahead, and a last refusal before moving. `traffic.ts`, `shared/boxes.ts` |
| A boulevard jammed for good, cars that vanished at a crossroads | their way ended in the middle of the district, one car waited there and the others behind it; the tool said so, and was not believed | cars leave by real streets and come back out of sight; whoever is ahead goes first. `itinerary.ts`, `traffic.ts` |
| A boulevard that became a lawn at the edge of the district | seen from the sky, trees hide the road | the streets that go on are drawn again outside. `surroundings/square.ts`, `pave` |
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
| Doors and shops buried in a street that climbs | the whole building stood on its lowest corner | each bay starts at the street in front of it; `drive` measures every door. `buildings.ts`, `risesAlong` |
| A crossing, a hatched area, a dead end with a zebra that do not exist | paint read by the computer on a photo in the shade | a survey replaces it, `unpainted` erases it; compare with `overhead --shadows` |
| Stop signs seen from their back, three signs on one post | signs were placed at a point, without a side | a sign stands on the right, faces who arrives, and its reason is beside it. `street/road-signs.ts` |
| A fence nobody had ever seen, too high, of the wrong kind | it was invented because "there must be one" | no fence, wall or gate without the land registry and a photo; a plain one when only its line is known. `helpers/plots.ts` |
| A wall in front of a garage | the laser took an awning for a wall | `plots --doubts` shows such walls on one sheet; `notWalls` drops them |
| Walls that follow nothing, one across the window of a shop, seen four times by the same player | the laser draws a line wherever something long and low stands: a terrace, vans, a hedge. They were judged from above only | a wall proves itself, by a property line, a step of the ground or a photo, or it is not built: `zone/proof.ts`. One less than 4 m in front of a shop refuses the district: `checks/zones.ts`. Then `npm run walls` puts the photo of the street beside the game, wall by wall: that look decides |
| Dunes of sand and cones along a quay | the terrain only knows heights, so a wall is a steep slope for it; at a corner of the wall, the ground went to the wrong side | a step of the terrain becomes a straight retaining wall, `zone/ledges.ts`; at a corner, both stretches decide the side, `besideLine` |
| Not one staircase in the whole game, a footbridge without its steps | the map calls them `steps`, and nothing read them | their ends, height and width are read on the laser, `zone/stairs.ts`; people, bikes and cars go up and down, and every wall opens for them, `street/stairs.ts` |
| Crossings laid askew | the map only gives a point, their direction was deduced | each white band is read on the sharpest photo, and laid where it is. `zone/crossings.ts` |
| A gate taken away to leave a way through | a closed gate looked like a wall | a gate stays where a photo shows it, and opens for whoever comes near |
| Textures that work here and would have stayed black online | the security policy of the site refuses a worker made in memory; the development server has no such policy | a worker is a file of the site, `data/texture-worker.ts`; tools open the built site with its policy, `tools/game-page.ts` |
| Bumps at the entry of a car park | bushes and parked cars were taken for ground | `slopes` lays the ground between known corners |
| A curb across every gate for cars | the sidewalk was the same everywhere | it goes down in front of a gate wide enough for a car. `ground.ts`, `driveways` |
| Yards in the shade drawn as tarmac | grass was read by its green, and shade is blue | a surveyed lawn is green whatever the photo says |
| Cars parked in the bus lane | they were driving when the laser passed | nobody parks in a surveyed lane. `zone/restyle.ts` |
| Trees on the road, cars on the road and on the sidewalk at once | the width of the street came from the map, the cars and the trunks from the laser | the curb runs behind a row of parked cars, each tree has its island between two cars, no car keeps two wheels on a curb. `street/parking.ts`; `drive` counts them |
| A red bus lane, an island too short, a crossing removed by mistake | they were measured on the sharpest photo, years old and without a date | the most recent source decides, then you check. `npm run years` |
| The sign of a garage beside its door, others on a blank wall | the sign was hung at the point of the map, nobody looked under it | each shop gets its own door and windows, the sign goes above them. `street/shopfronts.ts`; `drive` names a shop without a door, `shops` shows them all |
| Shops 1.8 m under the sidewalk, and no alarm | surveyed fronts were counted from the lowest corner, and declared no door | their ground floor goes up with the street, and their doors are measured too. `buildings/climb.ts` |
| Four fronts of the wrong color, although a free photo of them was already in the folder | the photo had only been used for one sign | take every photo of a place out again before touching it |
| Hedges in front of shops | the laser took a terrace for a bush | nothing grows at the door of a shop. `atItsDoor` |
| A café whose name, a familiar word for a black coffee, read like a remark about people | the name was chosen without being read alone on a wall | read every invented name as a stranger would. `street/trades.ts` |
| Three cafés of the same name | short lists of names, dealt by position | a district never uses a name twice while others remain. `street/trades.ts` |
| Two people alike side by side | faces were dealt in turn | never the same person within 9 m. `crowd.ts` |
| The same couple twice in the same street | pairs were dealt in rounds of the same length as the list | the list is shifted at each round. `crowd.ts` |
| Posts on the lawn of a tram, seen three times by the same player | bollards were placed on both sides of a crossing, whatever was there | they protect a sidewalk that runs along buildings, never a lawn, an island or a tram. Taking them all away was wrong too: the player wants them where they belong. `street/street.ts` |
| A low wooden fence as high as a car | a tall enclosure of the same kind raised every fence | one drawing per kind and per height. `street/fences.ts` |
| A scrap of lawn left beyond a crossing | grass is read every 12 m along the track | a lawn that would end just after a crossing stops at it. `tramLawns` |
| The button that mattered was hidden on a phone | rare actions are folded behind three dots | what the player needs now is one large button in the middle. `dashboard.spot`, `urgent` |
| A person all black | their picture had not arrived, or never did | a plain color meanwhile, and the file is asked for again. `picture` in `data/mesh.ts` |
| The player landed in a closed yard | far from a street, they went exactly where they clicked | always the nearest street or path. `goTo` |
| The home page moved while one scrolled, and its drawing stuttered | a sentence changed height, and a canvas was drawn by the busy page | fixed heights, and only `transform` and `opacity` move. `home/sketch.ts` |
| Every shop sold books | one window for all | bread at the baker's, packets, clothes. `buildings/walls.ts` |
| The game was slower on a screen of 100 Hz than on one of 60 | a limit in milliseconds | follow the refresh of the screen. `rendering/pace.ts` |
| A moving thing that is transparent disappeared | the image pipeline uses its alpha to know what moves | `mobile` materials are never transparent |
| A boat that shook and could not leave the lock | it was pushed out of a wall at each frame | bodies slide along walls and lose speed, they are never thrown back. `game/boat.ts` |
| The player rose through the floor | the ground had one height per place | a place may have two levels: the height of the player decides. `Obstacles.cellar`, `terrain.ground` |
| Stripes of shadow on a flat floor | a thin sheet shaded itself | sheets receive shadows, only solid things cast them |
| Ten seconds lost on each command | the whole output was read | cut every output, and stop at the first error of the page. `tools/game-page.ts` |
| The game said "check your connection" for ever, until the page was closed | one file lost in a tunnel stops a whole district, and a page kept by a phone asks for files that a newer version has replaced | each file is asked again, `src/data/reading.ts`; `enter` in `src/main.ts` tries again by itself and takes the page again when it is too old |
| A zebra crossing painted along the street instead of across | several streets meet at its point, and the closest one was a lane | the path that people walk through it decides, `crossed` in `src/world/street/network.ts` |
| A light between the rails, solid as a wall, and a bed of shrubs too | an object without a breaking speed holds for ever | what is thin leans, then falls, `GIVES_WAY` in `breakables.ts`; leaves only slow down |
| Everybody in the street talks, complains, and says the same ten things | a sentence was drawn by the number of the person, without silence nor memory | one person in three, one voice at a time, never to someone who comes from behind; `Bag` in `src/ui/words.ts` says everything before it repeats itself |
| The player bounced off a passer-by, who did not move | people were walls for a player on foot | `shove` in `crowd.ts`: whoever is touched steps aside, and only somebody with no room holds |
| Voices of robots | the device also lists voices made for old screen readers, and the pitch was changed too much | `src/game/voice.ts` keeps the natural ones, close to their own pitch |
| Low quality showed squares as large as a hand | the game prepares its images on a tiny one, and the size remembered afterwards said that nothing had changed | `fit` in `src/rendering/resolution.ts` asks the image for its true size |
| One lane and its parking looked like two lanes | the survey only described the parking of the first fifty meters | lay the street flat with `npm run unroll` and describe it from end to end: lane, bike lane, bays, sidewalk |
| A gap between two buildings, and a car stopped by nothing in it | the map leaves out the floors above a covered passage | an annex that reaches the ground closed a true shortcut, and was taken away: never close a way through, `docs/quality.md` |
| The car braked by itself near people, and nobody could be hit | a safety net that the player had not asked for | off by default, `gentle` in `settings.ts`; people notice late, leap, or fall and get up. `falls.ts` |
| A tree hit at 40 km/h left no mark on the car | every blow was spread like a blow against a wall | `narrow` in `obstacles.ts`: a trunk or a post digs in, `dents.ts` |
| The ground of a private car park was a beige yard with cars in every direction | the map only says that it is a car park | draw it in `lots`: its outline and its rows of bays, read on the aerial photo at 5 cm; its cars go back between the lines. `street/lots.ts` |
| The ramp of a car park was a plain gray sheet, without any slope at its top | one flat color, one straight line | poured concrete with grooves and a bend at each end; the slab above it is a `lid`, its slope and its height come from the laser. `street/ramps.ts` |
| Paint, people and cars climbed the foot of a wall | the ground is known every meter, and joins the two sides of the wall | `besideWalls` in `street/relief.ts` gives the exact height of each side, `levelBeside` stops a hand-made slope at the wall |
| A garden as high as a person was flat | the national map of the ground leaves out what a wall holds | read the raw laser too, then `retainingWalls` with `low` |
| The inspection stopped at once, and nobody knew | a name had changed in the code it reads | run it after each change of a district: it is part of the work, not an option |
| Fences looked open on phones, and nobody could walk through the hole | a wire thinner than a pixel is thrown away when the image does not accumulate | `calm` in `grilleMaterial`: thin bars keep two thirds of a pixel and patterns grow with the distance. Look at every fence in the light quality too |
| Walls stopped in the middle of nothing | the laser sees a piece of a wall, never why it stops | `finishEnds` in `tools/zone/closures.ts`: each end is held, stops on a pier, or fell down and leaves a way through |
| A phone closed the page when the player took a screenshot | every shape and picture lived twice, in the page and in the graphics card | `giveBack` in `rendering/give-back.ts`, smaller pictures on phones; measure it, never guess |
| One could not scroll the page while the game was loading | a gesture was refused on the whole page, for the sake of the game alone | listen on `.scene` only, `controls.ts` |
| Posts stood beside the crossing instead of framing it | they were counted from the middle written on the map | measure them from the paint really drawn, `zebrasOf` in `markings.ts` |
| Overhead wires of the tram passed beside their masts | wires and masts were drawn one without the other | `wireSupports` in `tracks.ts`: a wire goes straight from arm to arm; masts are read one by one on the aerial photo |
| Seventeen buildings in brick had the same color | a hash that gave the same number for similar names | spread the hash, and count: `npm run compare`. Few walls declared in brick show it, `BARE_BRICK` in `zone/style.ts` |
| Leaves and shutters turned white as snow near a large shop window | the room drawn behind a pane had a ceiling lower than the pane: rays went backward, their light had no end, and the captured street spread it | the ceiling follows the window, `part` in `walls.ts`; a light without end shows in the captured cube first |
| Cars were toys on phones: wheels with nine sides, windows without anybody | the light version was used even at arm's length | the detailed one within 14 m, `CLOSE` in `traffic-cars.ts`; look at things from where a player on foot stands |
| Flat roofs looked like corrugated iron, above all on phones | under a low sun, a flat surface that casts a shadow shades itself in stripes | large flat surfaces look for their shadow a little in front of them, `flat` in `applyLighting` |
| A row of clean fronts was dark and striped from the other side of the square | far away, a plain sheet casts the shadow of each wall, and for surveyed fronts it stood 10 cm in front of them | it stands behind, `BEHIND` in `buildings.ts`; look at a front from afar too, by day |
| A passage was open to the sky, and its floors were painted on the wrong part of the front | the map only draws what touches the ground; the front had been read on a photo taken from the side | the laser says how far the floors go, `annexes` with `from` builds them above the passage; lay the walls of the game over a 360° photo, after correcting its direction on two buildings that are known |
| Every shop had the same sign in other colors | one drawing for all | letters, board, line of text, blade and awning drawn from the name: `shop-signs.ts` |
| Three neighbors were gray, and one of them is ocher | they had been described from a photo taken against the light | look for a sunny photo, at another hour or of another year, before writing a color; then put the camera back on the map to place each window |
| Gables stood in three slices, one behind the other | half a meter of roof hangs over a wall, and the laser hesitates row after row | the line that most rows agree on wins, `straighten` in `tools/zone/roofs.ts`; three times fewer triangles too |
| Fences stopped one meter before the house | the rule that closes slits compared walls in game coordinates with buildings in map coordinates: it never saw one, and said nothing | same coordinates, `restyle.ts`; when a rule finds nothing at all in a whole district, doubt the rule |
| A wall ended in the middle of a front door | doors are placed by chance along a front | `touching` in `buildings.ts`: the door opens further |
| A row of dwarf trees grew along a yard | seen by the laser, the top of a tall hedge is a row of small trees | survey the hedge: `build.ts` then drops what is lower than 4.5 m in it |
| The metal shields of a metro entrance stood two meters high | walls are measured from the ground, and that ground is the pit | `bottom` gives the altitude of the foot of a wall that stands at the edge of a pit |
| Shops were dark empty rooms, some with the curtains of a flat | a shop borrowed the room of any window | one room per trade, `shop-interior.ts`, cut along the street so that all its windows show the same one |
| The name of the street was stuck on a shop window | plates were hung at the corner of a front, whatever was there | `glazed` in `street.ts`: the closest piece of wall without a window |
| Cars queued for ever at the last meter of the map | they left it only once nobody looked | they drive on and dissolve (`going`, `rendering/vanish.ts`), then come back elsewhere |
| The player got off a bus and was thrown 95 m away | the bus drives further than people may walk | the line ends inside `limits`: `carry` in `traffic.ts` |
| A tall wall stood alone on a sidewalk, two meters in front of the windows | the laser sees the front of a terrace, not its short sides | `besideHouse` in `closures.ts`: it comes back to the house at both ends |
| A roof floated above its wall, and one saw the sky through its ridge | walls and steps were computed from the slopes, the roof was drawn from its triangles | `roofs.ts`: they are read on the roof as it is drawn, and slivers between two slopes are given to one of them |
| Balconies seen on a photo were missing | they were only laid on a front made of one panel | `fronts` in `zone/style.ts` |
| A street of red brick looked like blood, and everything in the shade was nearly black | the color of the texture was added to the color of the survey; light bounced on fronts as if they had no windows; contrast drained the weak channels; the eye stopped opening too soon | the texture only gives the variations (`walls.ts`), `OTHERS` in `zone/lighting.ts`, `vivid` in `image-pipeline.ts`, `gain` in `times-of-day.ts` |
| Sidewalks tilted toward the houses, with humps and holes at their foot | under a building the terrain model invents a slope down to its cellars, and the smoothing spread it to the street | `zone/build.ts`: the ground of the street goes on under buildings, and what leans in the last two meters is ignored |
| People stepped aside, then walked back in front of the car, again and again | their path called them back as soon as they had moved | `wary` in `crowd.ts`: they stay aside while the car rolls close to them |
| A car hit a bus and a moped the same way | everything that moves was a wall | `met` in `riding.ts`, `shoving.ts`: two bodies share a blow according to their weight |
| Somebody who got up beside a tram was knocked down again | the tram left at the same moment | `SHIELD` in `session.ts` |
| A test that moves the car elsewhere loses all its speed | the change of height is taken for a curb | set `wheelHeights` to `null` when a script places the car |
| On a phone, the district one had left never came back, and then no other opened | the page had given its lists back to save memory, and a district that opens wrote in one of them; the first district was missing from the list of those to open again | `volumes.ts` writes a new list; `linked` in `zone.ts` holds every district of the chain. Tests `give-back`, `journey` |
| Loading stopped for ever after the network was lost | a request that gets no answer never fails by itself | `reading.ts` gives up after 12 seconds of silence and asks again |
| Changing the time of day closed the page on a phone | four skies of 64 MB each stayed in memory | small skies on phones, one at a time: `keepOnly` in `atmosphere.ts` |
| A phone short of memory opens the page again from the sky | nothing was written down | `bookmark.ts`: the player goes on from the same place |
| Memory grew by 120 MB each time one left a district and came back | only its shapes were given back, never its pictures | `free.ts` gives back those that nothing else shows, before the light of the district goes; leaves and furniture are read once |
| The screen went black for a second on a phone | the size of the image changed after drawing, which empties the screen, and the next image was slow to prepare | the size only changes right before drawing: `loop` in `session.ts` |
| Loading seemed stuck at 75% or 93%, 27 seconds on a good computer | the graphics card prepared the whole city before letting the player in | `drawByParts`: what shows first, then the player enters and `rehearseOne` does the rest. Nothing is waited for without a limit |
| Pale blocks lying on the road at random, reported twice | real refuges of a cycle track, surveyed as `walls` 13 cm high: no curb, no asphalt, nothing that says what they are | an `islands` entry has its curb; what is too short for one is left out. The test `slabs` refuses the others |
