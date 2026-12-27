# Roadmap

A real France, street by street, that becomes a world to live in. Three ages, in this order. Each one is playable and beautiful before the next one starts.

## 1. Discovery (now)

Wander in true streets by car, bike, boat, tram and on foot.

**Repair first.** Found by players, with their cause:

- People step aside without any limit, up to 134 m, and end on the tracks or in a pile: hold them near their path (`crowd.ts`, `dodge`).
- The car brakes by itself in front of someone who has no room to move, so both wait; in reverse it drives through people (`car-driving.ts`, `emergencyBraking`).
- Leaving the tram from its last cars puts the player on the opposite platform or on the tracks (`encounters.ts`, `getOff`).
- The image loses sharpness at each slowdown and stops coming back after three drops; the Performance setting chases 120 frames per second (`resolution.ts`).
- Shops and doors of sloping streets are sunk or have an awning at knee height: the foot of a front must follow its own sidewalk (`tools/zone/roofs.ts`).
- Blocks of the lock stand in the water, 3 m from their place. Thick bushes stop a car like a post.

**Then, what players ask for the most:**

- A small map like clear glass that opens in large: go to another district, or set the GPS, without the home page.
- True walk, run and jump; an animation to get in and out of a car or a tram; doors that open; one object lit at a time near the player.
- Things that react: cars that push each other, posts that break, damage that builds up, all adjustable.
- Headlights that can be switched off to hide, and sounds that come from the right side.

- **More map**: Saint-Denis first. Monuments before ordinary streets: basilica, Porte de Paris, Légion d'honneur, collège De Geyter (from the street only, `sensitive-places.md`), town hall, market.
- **Truer facades**: colors and materials from free photos; `PROGRESS.md` says which wall to do first.
- **Regions**: round tiles of the South, stone roofs of the mountains, and palettes corrected by people who live there (`zone/regions.ts`).
- **Transport**: a bus on its real line, then a shared ride: someone waits at the curb, the player takes them where they go. Both reuse `encounters.ts` and the GPS (`navigation.ts`).
- **Realistic cabin** for the sedan; distant ground as good as the near one; leaves up close.
- **Speed**: measured on real phones and laptops, not only in the cloud.

## 2. Story

Short missions given by people met in the street, without any server.

- The player starts on foot, then rides a bike, passes the driving test, works as a driver, chooses a job, and settles. Each step teaches itself by playing. In the free mode everything is open.
- In the story, a vehicle never appears from nowhere: shared bike from its dock, a car that is lent, rented, bought, or taken with its consequences. It stays where it was left.
- Games tied to places, with a tab for the rules: first a quiz with a host who teases kindly, then a village werewolf game, then hide and seek. Teasing never touches origin, religion, body or disability.

- A mission is a **data file**, not code: who gives it, where to go, what to do there, what they say. One small engine reads them, so that anyone can write one.
- Steps that already exist: reach a place, talk, take a tram or a boat, follow, deliver, photograph a building.
- Progress is kept in the browser of the player (`shared/storage.ts`). No violence against people, no real person, no real brand.

## 3. Playing together (RP)

It needs a server, accounts and moderation: a separate project, with its own budget and its own rules for minors. Nothing is opened before the maintainer decides. Meanwhile the code stays ready:

- **State apart from drawing.** Where someone is and how fast is a plain object (`Mobile`, `Cyclist`, `Driver` in `state.ts`), moved by functions that take a `Command` and a duration (`ride`, `walk`, `driver`, `Boat.steer`). A server can run the same functions without a screen. Keep new ones that way.
- **Only commands would travel**: what a player presses, never where they claim to be. The server decides positions, money and rewards; the browser only predicts.
- **The world is the same for everybody**: random things come from seeds (`SEEDS`), never from `Math.random()` when others should see the same.
- **The page still talks to nobody.** The checks forbid any connection. When the day comes, a single file will hold it, like `src/data/reading.ts` for files, with one address allowed.
- Never trust what comes from another player: size, type and range are checked, and text is shown as text.
