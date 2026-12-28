# Build the long road together

Saint-Denis and la Villette, eight kilometers apart, are being joined along the canal by several people at the same time, from both ends. `zones/road.json` cuts the road in twenty pieces that share a side, on one origin, so that the two halves meet to the centimeter. A car can be driven from one end to the other on the real streets inside.

1. **Look first**: `npm run sync`, then `npm run road`, or `npm run road -- --from villette`. Done, taken or free, piece by piece, then the command of the next one from that end. Two people? One starts from each end.
2. **Never build a piece that is done or taken.** Take the next free one, or offer your help in the issue of the person who has it.
3. **Take yours**, with the yes of the person: an issue on the project, "Morceau 7 : Pont du Landy", one sentence in French. From then on nobody else starts it. No right to open an issue from here? Give the person the title and the sentence to paste. Nothing moved for two weeks? Ask in the issue before you take it over.
4. **Keep its frame**: the neighbors count on it, and the checks refuse another one. If a side cuts a street badly, change it for both pieces at once in `zones/road.json`, in a pull request of its own, before either is built.
5. **Prepare**: the sites to allow (`npm run access`), given to the person before the download. Then the command of `npm run road`, `npm run surroundings`, `npm run district:build`.
6. **Survey it fast**: `npm run unroll -- --zone <id> --along="x,z x,z"` lays a street flat, so that curbs, lanes, islands and trees are read in meters along and across, then written back with `--write`. `docs/add-a-district.md` for the rest.
7. **It is a game**: each piece keeps one shortcut for a chase and one place to hide, true or likely, such as a passage, a yard whose gate opens or a gap between two walls. What closes the street without a reason goes away; what stands there in real life goes back to its true place.
8. **Drive through the join both ways** and look at it: ground, lines, rails, light, trees, people, map.
9. **Finish with the grade** of `npm run report`, and what would raise it. A piece is sent when its streets are beautiful (`docs/quality.md`), and a monument is very detailed: the Stade de France, the Cité des Sciences and the rotunda of Stalingrad are pieces for someone patient.

One piece per pull request, title "Morceau 7 : Pont du Landy", so that `npm run road` finds it. Two pieces sent the same day never conflict: `npm run sync` writes the common lists again (`ai/sync.md`).

**Where the two halves meet**, the last one to arrive looks at the join: `npm run drive` and `npm run views` from both sides of the common edge, then one car driven across, both ways.
