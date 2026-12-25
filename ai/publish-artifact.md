# Publish the game as a Claude artifact

For Claude, on claude.ai or in the app. Other tools: the site is published by GitHub Pages at each merge.

1. `npm run verify`, then `npm run artifact`. The page is written in `artifact/`, about 24 MB and 85 files.
2. Look for an existing "La France 3D" artifact of the person. If there is one, update it so that the link stays the same; otherwise create it. It starts private.
3. Publish every file of `artifact/` under the same path, with `index.html` at the top. Replace the previous files: names in `assets/` change at each build.
4. Say if the page is public before you update it. Never make it public yourself.
5. Old versions stay in the history of an artifact. After a leak, publish a new one and ask the person to delete the old one.
