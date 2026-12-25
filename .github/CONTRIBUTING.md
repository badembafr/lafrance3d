# Contributing

Written for people and for their AI agents. The rules are in [AGENTS.md](../AGENTS.md).

## Add a district

1. Fork, clone, then `npm start`.
2. `npm run district -- --place "<public place>"`. The place is only used to find a square of the national grid, then forgotten. The script chooses the name and the folder.
3. `npm run dev` and look at it. Improve it by following [docs/add-a-district.md](../docs/add-a-district.md), until it is [good enough to be published](../docs/quality.md).
4. Write `zones/<id>/FIDELITY.md`: measured, deduced, made up.
5. Send it with [ai/sync.md](../ai/sync.md): private e-mail, latest `main`, `npm run verify`, then a pull request with two pictures.

## Change the code

Open an issue first for anything large. Then one small pull request, with `npm run verify` green.

## Your contribution

By opening a pull request you state that you have the right to publish everything in it, under the MIT license for code and under the license written in `ASSETS.csv` for the rest.
