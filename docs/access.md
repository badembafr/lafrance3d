# Sites to allow first

A district built without photos, or without the map, is worse, and nothing on the picture says why. So the first command of any work is:

```sh
npm run access
```

It says which sites this machine can reach, what is lost without each one, and prints a message ready for the person. A computer at home reaches them all. A cloud session (Claude on the web, Codespaces) usually does not.

| Site | Gives | Without it |
|---|---|---|
| `data.geopf.fr` | relief, buildings, plots, aerial photos of every year (IGN) | no district at all |
| `overpass-api.de`, or `overpass.private.coffee` which gives the same data | shops, trees, crossings, lamps, benches (OpenStreetMap) | empty streets, no shop, and no way to know about sensitive places: no new district |
| `api.panoramax.xyz`, `panoramax.openstreetmap.fr`, `panoramax.ign.fr`, `panoramax-storage-public-fast.s3.gra.perf.cloud.ovh.net` | free photos taken from the street | wrong colors, guessed windows and shops |
| `commons.wikimedia.org`, `upload.wikimedia.org`, `thumb.wikimedia.org` | free photos of monuments and streets | monuments drawn from memory |
| `opendata.paris.fr` | Paris: parking spaces, trees, lamps, works | parking spaces and trees guessed |
| `data.iledefrance-mobilites.fr` | bus lines and stops around Paris | stops from the map only |
| `velib-metropole-opendata.smovengo.cloud` | shared bikes of Paris | no bike station |
| `api.github.com` | which pieces of the long road are taken | look at the open issues by hand |
| `<owner>.github.io` | the published game | nobody looks at it once it is online |

**Something is blocked? Tell the person at once**, in their language, before you start: which sites, what will be missing, and where to allow them. In a chat of Claude on the web: Settings, Capabilities, allowed domains. In a cloud session of Claude Code: the settings of its environment, "Network access: Limited", then one site per line in "Allowed domains". Elsewhere: the network settings of the tool. On the computer of the person, nothing is blocked. Say it once, not at each step.

**Then go on with what is open.** The data of the published districts is already here: facades, streets, code and tests can all be improved. Write in `FIDELITY.md` what is assumed because a site was closed. For a new district, run step 1 of `docs/add-a-district.md` on a computer of the person, or ask the maintainer to download it. Never look for another way around a refusal.

**"silent" is not "blocked"**: the site is allowed and does not answer now. Try again later, and never report it as forbidden.

**To send the work**, the AI also needs the right to write to the repository of the person: they connect GitHub to their tool and allow this repository only. Until then, give them the commands of `ai/sync.md`.
