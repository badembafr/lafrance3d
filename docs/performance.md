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
- **Fewer pixels, same sharpness**: the image is computed smaller and rebuilt from the previous ones. The Performance setting goes furthest: it lowers the resolution only as long as that brings frames (`resolution.ts`).
- **Compute once**: light, shadows of the sky and roofs are prepared by the tools, not in the browser.
- **Images**: WebP, sides that are powers of two or multiples of 256, 2048 pixels at most.
- **Free what you create**: geometries, textures and listeners go away with the session (`stop`, abort signal).
- **Only common features**: nothing that one of the four browsers lacks. No WebGL extension without a fallback. Every file read may fail: say what to do, never leave a blank page.

## What already protects the player

The image lowers its resolution when the machine is slow; a lost graphics card rebuilds the district with lighter settings and puts the player back in the same place, twice at most; textures are replaced while playing; only one district is in memory at a time; sound stops when the page is hidden.
