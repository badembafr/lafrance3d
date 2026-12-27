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

By opening a pull request you state that you have the right to publish everything in it, under the [license of the project](../LICENSE) for code and under the license written in `ASSETS.csv` for the rest.

You stay the author of what you write. You also allow the maintainer to publish it under other terms, commercial ones included, so that the project can pay for itself one day without asking everyone again. If you disagree, say so before the merge.
