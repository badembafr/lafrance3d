# Fast everywhere, no crash

The game must run on a mid-range phone and on every recent browser: Chrome, Edge, Firefox, Safari (2023 or later).

## Budgets

| What | Limit | Checked by |
|---|---|---|
| Weight of a district | 12 MB, aim for 5 | `npm run checks` |
| One file | 5 MB | `npm run checks` |
| Draw calls in a view | 900 | `npm run look` |
| Triangles in a view | 6 million | `npm run look` |

Canal Saint-Denis, for reference: 4.4 MB, 420 to 760 draw calls, 2 to 3.5 million triangles.

## Rules

- **One draw call for many**: the same object several times is an instanced mesh (`repeat` in `helpers3d.ts`); different shapes with the same material are merged.
- **Detail only up close**: a heavy object has a simple version for the distance, like cars, trees and people.
- **Nothing created in the loop**: `advance` and `draw` run sixty times a second. Reuse vectors and matrices, allocate nothing.
- **Less often from afar**: distant shadows, reflections and faraway people are drawn once every few frames.
- **Follow the screen, never cut a refresh in two**: a limit counted in milliseconds halved the pace of 75, 100 and 144 Hz screens, and cost frames even at 60 Hz. The game draws every refresh, or one out of two, three (`pace.ts`); by default, all of them.
- **Sharp first, then smooth, then more**: aim for a steady 60 frames per second with a clean image. 120 is a bonus, never paid with blur. `rungs` in `resolution.ts` lists what is given up, in order: pixels the page does not have, then what nobody notices (distant shadows, reflections, light in the air), contact shadows, and real sharpness last, by 20% at most. What was given up is tried again a few seconds later, and a lighter image that brings no frame is dropped at once: something else holds the machine.
- **Judge the machine, not its kind**: some computers are weaker than a phone. The first seconds of play decide the setting, not the size of the screen.
- **Compute once**: light, shadows of the sky and roofs are prepared by the tools, not in the browser.
- **Images**: WebP, sides that are powers of two or multiples of 256, 2048 pixels at most.
- **Free what you create**: geometries, textures and listeners go away with the session (`stop`, abort signal).
- **Only common features**: nothing that one of the four browsers lacks. No WebGL extension without a fallback. Every file read may fail: say what to do, never leave a blank page.

## What already protects the player

The image gets lighter when the machine is slow, and rich again when it can; a lost graphics card rebuilds the district with lighter settings and puts the player back in the same place, twice at most; textures are replaced while playing; only one district is in memory at a time; sound stops when the page is hidden.
