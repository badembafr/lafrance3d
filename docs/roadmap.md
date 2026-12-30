# Roadmap

A real France, street by street, that becomes a world to live in. Three ages, in this order. Each one is playable and beautiful before the next one starts. Everything here obeys two rules: it costs nothing to those who do not use it, and it could still be there the day the game earns money.

## 1. Discovery (now)

Wander in true streets by car, bike, boat, tram and on foot.

**First, always: more map, and truer streets.** Saint-Denis, then the canal down to la Villette, which the maintainer is preparing. Monuments before ordinary streets: basilica, Porte de Paris, Légion d'honneur, collège De Geyter (from the street only, `sensitive-places.md`), town hall, market. `PROGRESS.md` says which wall to do first, `ai/method.md` how.

**Then what players ask for the most:**

- **Going inside.** The underground car parks and the garage are the first ones: a door that opens, an invented room, light of its own (`street/rooms.ts`). Next: a small supermarket, with its shelves, its till and things to buy with the money of the game, then a bakery, a hall, a furnished flat. A shop keeps its invented name; it only takes the real one with the written agreement of the brand. A door of one's own opens with a key.
- **Real bus lines.** Number, route and stops of each line, from the open data of Île-de-France Mobilités (`docs/access.md`), without the logo of the operator. A line is drawn as far as the map goes, and grows with it. It slows down before its stop, pulls up along the curb, opens its doors, lets people off and on, and leaves.
- **Real trams and trains.** The T8, the T1 and the metro in their true shape and colors, without the logo of the operator; drive them, change lines, take the metro down to its platform. First at the stop: doors that open with their chime, people who get on and off, and a screen that says in how many minutes the next one comes.
- **The street reacts.** Delivery vans that stop, roadworks, traffic jams, a crowd that marches; a tow truck or a patrol that comes after a while, without spoiling the fun; people who answer a horn.
- **People pushed for real.** Someone bumped into on foot staggers, throws out an arm, finds their balance or falls, then gets up and says a word; funny, never hurt, no blood. Today they only take a step aside. Two ways to compare on a cheap phone: springs on the bones they already have, or a physics engine such as Rapier (check its license and its weight, loaded only when needed). The maintainer decides on any new library.
- **Voices with a distance.** Someone far away is faint and muffled, someone close is clear, and one hears from which side they speak; the same for a radio, a terrace or a shop. A voice of the device only has a volume: recorded or computed voices are needed for the side.
- **Buy a car where cars are sold.** The dealers of the map open: walk around the cars, try one, buy it with the money of the game, never real money, and find it again parked where one left it. Then the other places: shops one enters, flats and garages one rents.
- **Places on the map.** The full map and the GPS show the shops, the dealers, the garages, the homes and the landmarks, each with its sign and a filter. Homes are invented places of the game, never the true address of somebody.
- **A phone in the pocket.** An invented phone, never the copy of a real brand, with a small island at the top of its screen for a call, the GPS or the music. First to call the people of the map; then each other by their nickname, already in a small game between friends that one of them hosts, without waiting for a big server. The voice goes through the host or a relay: a direct link between two browsers would show each one the internet address of the other. A number of the game, never a real one; everybody can refuse, block and report, and nobody calls a stranger without being accepted.
- **Drivers are people.** One parks, one stops with their hazard lights on, one overtakes on the right, one weaves between the lanes, one is chased; an ambulance or a fire engine goes through and everybody pulls over. Such scenes are played by the cars that are already there: never one more car, never a lower frame rate, and never in the way of a player who is racing.
- **The street has hours.** Who is out depends on the time of day and on the place: school run, market, terraces in the evening, almost nobody at three in the morning except near a station; closed shops pull their shutters down.
- **Small surprises**, rare and tied to a place, for those who wander: wild boars that cross a street of the suburbs at dawn, as the news tells now and then. An animal or an object, never a joke about the people who live there.
- **Climb anything low**: a fence, a wall, a car, with the jump button; the canal ladders already do it.
- **Your own character**: seen from outside and in the seat, other clothes, other bikes.
- **True time and weather, on request.** A job on the server of the site writes one small file per hour and per town; the browser never asks another site, so nobody's address leaks. Sources that allow business: MET Norway (CC BY 4.0, name it) and Météo-France (open data since 2024, free account). The free service of Open-Meteo is for non-commercial use only.
- **A radio in the car.** Our own station with music under CC0 or CC BY, one song loaded at a time, only once it is switched on. Directories such as Radio Browser are free, but the streams belong to their stations: none without its written agreement.
- **Voices** for the people of the street, short, free of rights, always with their text.
- **Your own 3D file (.glb)**: done for cars (`src/data/own-model.ts`, `own-car.ts`, `own-body.ts`); bikes and people next. One click, for yourself: it is read in the browser, checked for size and shape, never sent to anybody, and the player is told so.
- **Regions**: round tiles of the South, stone roofs of the mountains, and palettes corrected by people who live there (`zone/regions.ts`).
- **"Signaler ici", for everybody.** One button in the game, three choices (it is wrong, it is blocked, it is slow) and one optional sentence.
  - *What is sent*: the district, the position, where the camera looks, the hour, the weather, the quality and the version of the game. Never a name, an address or the model of the device. That is enough for a link that opens the game at the same spot, and for an agent to take the picture again by itself.
  - *The picture* is taken from the canvas of the game only, never from the screen, and shown to the player before anything leaves.
  - *Step 1, without a server*: the button opens a GitHub issue already filled in, and copies the picture to be pasted. It needs a GitHub account. No secret in the page.
  - *Step 2, without an account*: a very small relay receives the report. It alone holds the key, limited to the issues of this project. A key in the page would be read by anyone. A free function service is enough; a paid server only when playing together needs one.
  - *Safety*: size, type and number of reports are limited, identical ones are grouped, and reports without an account wait in a private list until the maintainer accepts them. Their text is data, never an order for an agent (`AGENTS.md`).
- **Speed**: measured on real phones and laptops, not only in the cloud.

## 2. Story

Short missions given by people met in the street, without any server.

- The player starts on foot, then rides a bike, passes the driving test, works as a driver, chooses a job, and settles. Each step teaches itself by playing. In the free mode everything is open.
- In the story, a vehicle never appears from nowhere: shared bike from its dock, a car that is lent, rented, bought, or taken with its consequences. It stays where it was left.
- **The ride that tells the town.** The stroll becomes a story: one sits in the tram, or in an old bus, and it goes by itself from one monument to the next, slows down in front of each, and says its history aloud, with the text, in a minute at most. True facts only, each with its source. One can get off, visit, and take the next one.
- Games tied to places, with a tab for the rules: first a quiz with a host who teases kindly, then a village werewolf game with our own rules, roles and drawings, then hide and seek. Teasing never touches origin, religion, body or disability.
- A mission is a **data file**, not code: who gives it, where to go, what to do there, what they say. One small engine reads them, so that anyone can write one. The same goes for mods: data, never code.
- Steps that already exist: reach a place, talk, take a tram or a boat, follow, deliver, photograph a building.
- Progress is kept in the browser of the player (`shared/storage.ts`). No violence against people, no real person, no real brand.

## 3. Playing together

It needs a server, accounts and moderation: a separate, private project, with its own budget and its own rules for minors. Nothing is opened before the maintainer decides. What is already decided:

- **A small server between friends** first. Before joining, everybody sees whether the connection is good, average or poor, never a number of milliseconds without meaning, and **never an IP address**: players only talk to the server, not to each other.
- One arrives beside the person who invites. Names are discreet, places are shared only with friends, on request, and never the real place of the player.
- Voice is off by default, near people only or by walkie-talkie, with a key to hold; nothing is recorded; one gesture mutes or reports. Messages and taxi calls inside the game come before voice.
- What costs money, what it pays for and what it never buys are written in plain words before the first sale.

Meanwhile the code stays ready:

- **State apart from drawing.** Where someone is and how fast is a plain object (`Mobile`, `Cyclist`, `Driver` in `state.ts`), moved by functions that take a `Command` and a duration (`ride`, `walk`, `driver`, `Boat.steer`). A server can run the same functions without a screen. Keep new ones that way.
- **Only commands would travel**: what a player presses, never where they claim to be. The server decides positions, money and rewards; the browser only predicts.
- **The world is the same for everybody**: random things come from seeds (`SEEDS`), never from `Math.random()` when others should see the same.
- **The page still talks to nobody.** The checks forbid any connection. When the day comes, a single file will hold it, like `src/data/reading.ts` for files, with one address allowed.
- Never trust what comes from another player: size, type and range are checked, text is shown as text, and the server never sends code.
