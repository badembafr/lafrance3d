# The method

How the best streets of this game were made, step by step, so that any model can do as well. It is slow to read once and saves hours. Each step says what to look at, and when to go on.

**The idea behind all of it**: a program measures, you look and decide. You are the eyes and the judgment; never skip the looking, never trust a tool or yourself without a picture or a number.

## For a place

1. **See the real place from above.** `npm run overhead -- --zone <id> --at x,z --side 60 --shadows --photo-only`, then `--side 30` where it matters. The photo shows 5 cm: enough to read curbs, lanes and their color, lines, arrows, crossings, islands, trees, walls, gates, ramps, lawns, bins, terraces. Say aloud what is there, from one side of the street to the other. `--shadows` makes the shaded half readable.
2. **See it from the street.** `npm run photos`, then open every photo that faces it, several dates. No photo: what is usual there, noted "assumed".
3. **See the game at the same place**: the same `overhead` without `--photo-only`, then `npm run before-after` or `npm run look`.
4. **List the differences**, and treat them in this order: what is in the game and not in the street (a crossing, a wall, a post in the way); wrong place or size; wrong color or material; what is missing; finer detail. A false thing hurts more than a missing one.
5. **Find the cause of each one.** Same mistake possible elsewhere: repair the rule in the code, for every district. Only here: survey it in `zones/<id>/structures.json` or `facades.json`, with a `name` that says how you know it.
6. **Measure, do not guess.** The yellow grid gives the coordinates: read two points on the photo, compute the rest. Lanes, islands and walls are polygons of a few points, read in one pass from north to south.
7. **Apply and look again**: `npm run restyle -- --zone <id>` takes one second. Then one picture from above and one or two from the street, from both sides, by day; once at night if there are lights.
8. **Go through it**: `npm run drive` and `npm run inspect`. Walk where people walk, drive where cars drive, enter where a gate opens.
9. **Stop** when a resident would recognize the street at first glance and nothing shocks. Then the next street: ten good ones are worth more than a perfect one.

## What to look for on every picture

A door is 2.1 m high, a car 1.5 m, a step 17 cm, a lane 3 m, a parking space 5 m by 2.4. Then: something floating or sunk; two surfaces that flicker or cut each other; stripes of shadow on a plain surface; the same thing repeated in a row; a wall, a tree or a post where a car or a person must pass; a sign seen from its back; a window behind a post; colors that are all the same gray. Ask yourself: what would somebody who lives there notice first?

## For a bug

1. **See it yourself.** Open the game from a script (`openGame` in `tools/game-page.ts`), put the player at the place, take the picture or print the numbers. A bug you have not seen is not repaired.
2. **Measure it** with a number that will have to change: height under the wheels, seconds to stop, meters from the path, draw calls.
3. **Find the cause, not the place.** Read the few lines that decide. Ask which other places obey the same lines.
4. **Repair, then measure again** with the same script. Then look at what stands beside it: a repair often moves the problem.
5. **Leave something behind**: a test or a detector that fails without the repair, and one line in `docs/lessons.md`.

## For something to play with

Decide how it must feel in numbers before writing it (100 km/h in 4 seconds, 34 m to stop, a door that opens in 1.1 s), write the smallest version, play it from a script, then adjust. It must work with a keyboard and with a thumb, be learned without reading, and cost nothing when it is far: drawn only near the player, never created at each frame.

## Working fast

- One subject at a time, one commit per step that works. Write what comes next in `ai/resume.md` before a long pause or a usage limit.
- Look at one picture that answers four questions rather than at four pictures: put the views side by side. `npm run plots -- --doubts` does it for walls.
- Cut the output of every command, never open a generated file, search before you read.
- Two commands that do not wait for each other start together, but only one browser at a time on a small machine.
- When a patch fails, nothing after it must run: chain with `&&`.
- After three tries on the same detail, change the method or leave it, and say so.

## Being honest

Say what is measured, what is seen, what is assumed. Never write that something was checked when it was not. If a tool says "all good" and the picture says otherwise, the picture is right, and the tool has a bug.
