# Architecture

| Folder | Role |
|---|---|
| `src/home` | title screen: a picture of the game at the chosen time of day, the menu, the map of France to choose a district |
| `src/game` | one session: controls, camera, bike, car, traffic, sounds, settings |
| `src/world` | what is drawn: buildings, street, nature, life (people, tram, cars) |
| `src/rendering` | light, sky, times of day, image pipeline, adaptive resolution |
| `src/ui` | buttons, maps, settings, photo mode, control plan (`#<id>-plan`) |
| `src/data`, `src/shared` | reading files, geometry, storage, HTML |
| `tools/zone` | downloads public data, names the district (`naming.ts`), builds `public/zones/<id>`, measures how true it is (`progress.ts`); `recipes.ts` holds usual facades, `restyle.ts` applies surveys at once |
| `tools/look.ts`, `inspect.ts` | pictures and cost of a district; what makes no sense in it |
| `tools/surroundings` | what one sees around the districts, one square kilometer at a time: `public/surroundings/<west>-<north>`, in kilometers of the national grid |
| `tools/materials`, `models`, `sky`, `facades` | optional programs that made the shared files |
| `tools/checks` | security, privacy, licenses, districts |
| `tools/helpers` | what to improve next, photo against game, faults of the street: `docs/helpers.md` |
| `zones/<id>` | hand surveys, `FIDELITY.md` (what is true) and `PROGRESS.md` (how true each wall is, what to improve first); the list is in `zones/README.md` |

Coordinates: Lambert-93. In the scene, x = east - origin.x and z = origin.y - north, in meters. `main.ts` opens a district, `prepareSession` loads it, `Session` runs it (also available as `window.lafrance3d` to test it).

Cars: `garage.ts` lists the ones the player can drive. Each shape is a file of `public/models/cars/`, written from a free 3D model by `tools/models/car.ts` and drawn by `player-car.ts`; the screen is in `instruments.ts`, the physics in `src/game/car-driving.ts`. To add a car: check its license, convert it, add it to the garage. For the traffic, `design.ts` describes a car with a few curves, `assembly.ts` builds its mesh and `paint.ts` draws paint, windows and lamps.

What the player's car suffers: `cars/dents.ts` (bodywork, lamps, mirrors; a trunk digs a notch), `clouds.ts` and `shards.ts` (smoke, dust, glass, bark, leaves: one draw call each, none when nothing happens), tires and handling in `car-driving.ts`, puddles in `street/puddles.ts`. Keys are actions, never letters: `game/keys.ts`.

On foot, the player is `player-on-foot.ts`, a person of `human.ts` like all the others. People and their movements come from the free Microsoft Rocketbox library: `tools/models/characters.ts` writes one file per person, with three levels of detail and clothes that can be dyed, and `tools/models/motions.ts` writes the movements, mixed by `life/motions.ts`. `wardrobe.ts` gives each person five outfits; `frozen.ts` draws those who sit or stand far away without moving them. Whoever is knocked down falls for real, without a physics library: `ragdoll.ts` moves fifteen joints, `falls.ts` hands the body over to it, then to the movement that gets up.

Large pictures are `.ktx2` files, written by `tools/materials/compress.ts` and read by `data/compressed.ts`: they stay compressed in the graphics card, eight times lighter than a webp there. Use them for anything larger than 512 pixels.

Life in the street: `traffic.ts` drives cars along real streets, from where one enters the district to where one leaves it (`itinerary.ts`), then brings them back where nobody looks and where they soon pass near the player; a district with a bus stop has buses (`cars/bus.ts`): each keeps to one street with a stop, in the bus lane where a survey drew one, halts, and comes back the other way; one truck per district empties the bins (`cars/refuse.ts`): it halts all along its way, and the player can throw off whoever rides behind and take their place; bikes turn inside the district; footprints (`shared/boxes.ts`) are checked ahead; `crowd.ts` walks people on the sidewalks found by `sidewalks.ts`, from one to the next through `passages.ts` (corners and pedestrian crossings), around each other with `sidestep.ts`; `encounters.ts` is what the player does with all of them on foot: talk (`dialogue.ts`), take the tram. `rides.ts` gets the player in and out of any car, theirs, parked or taken from its driver: `boarding.ts` plays the gestures, `cars/door.ts` cuts the driver's door out of the body for the time it takes, and the car goes back in one piece. `brawl.ts` is about fists and feet: who hits back, who runs, who falls. Missions will start from there. `navigation.ts` is the GPS.

The canal: `nature/waterway.ts` knows the level of each basin, `nature/lock.ts` works the gates by itself, `game/canal.ts` lets the player steer a boat or a barge (`boat.ts`), dive, swim (`swimming.ts`) and climb the ladders.

Gates and doors that open are in `street/gates.ts`. Rooms one can enter are described by `street/rooms.ts` (walls, light, what one bumps into) and furnished by `car-parks.ts`, behind each ramp, or `workshops.ts`; they are drawn only near the player. Two floors at the same place: `terrain.ground` and `Obstacles.cellar` answer according to the height of the player; `scenery.ground` is always the street.

Staircases and footbridges are `flights`: `street/flights.ts` says how one climbs them, `street/stairs.ts` draws them. `tools/zone/stairs.ts` reads those of the map on the laser; a footbridge is surveyed by hand. Who is lower than a deck passes under it: `city.carried` answers for the player, `city.street` for those who never go up. Walls prove themselves in `tools/zone/proof.ts`, those that hold the ground come from the terrain, `ledges.ts`, and the bands of crossings from the sharpest photo, `crossings.ts`.

A shop of the map gets its door and its windows from `street/shopfronts.ts`, drawn by `buildings.ts`, and its sign above them in `shop-signs.ts`: letters, board, blade and awning drawn from its name, so that no two are alike. Floors that pass above a street are an annex with `from`, in the `structures.json` of the district. Ground floors follow the street in `buildings/climb.ts`. Where cars park, `street/parking.ts` puts the curb behind them and the trees on islands.

What a hand survey can say about a street, in `zones/<id>/structures.json`: `surfaces`, `carriageways`, `islands`, `aplats` (colored ground), `lines`, `passages`, `texts`, `unpainted`, `walls`, `doors`, `carParks` (a ramp, its gate, the slab above it), `lots` (a car park in a yard: outline and rows of bays), `workshops`, `slopes`, `flights` (steps, landings and decks of a footbridge, with their heights), `retainingWalls` (`pit` around an underpass, `low` when the national map ignores what the wall holds), `entries` (where the curb goes down), `flowerBeds`, `trees`, `bins`, `shops` (name, colors, painted band), `notWalls`, `parking` (cars between islands planted with trees), `separators` (concrete bars of a bus lane), `graffiti` (a large painting seen on a photo: its place, its size and which of the eight in `street/graffiti.ts` it looks like, never the real words; small signatures come by themselves on walls that face a street)... In `facades.json`, a `composition` draws one side of a building, and may give that side its own `wall` and `materialMap`, such as the bare stone of a gable. The canal district uses all of them: copy an entry from there. `restyle` applies them in one second.

**From one district to the next.** Districts of a chain touch, share one origin and carry the same `chain` in `zone.json`. `game/journey.ts` opens the next one long before the player gets there, a few milliseconds per image, and closes those left behind; a car that would arrive too early is eased off, never stopped. `world/country.ts` makes one place of all the open ones: ground, walls, water, traffic lights, trams (`life/tram.ts`). Whatever takes more than a few milliseconds is a generator that yields (`shared/pacing.ts`). Each district keeps its own light (`PlaceLight` in `rendering/lighting.ts`); what moves takes the light of the one it is in.

Around them, `surroundings/surroundings.ts` shows one square kilometer after another, simplified from the LiDAR by `tools/surroundings`: relief, water, bridges, buildings, trees, parked cars. They come and go with the player, the haze hides what is missing, and an open district takes out what it rebuilds in detail. Nobody walks there: to give a street the full detail, make it a district.
