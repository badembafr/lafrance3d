# Good results with few tokens

**Commands before models.** A program builds the city, measures it and photographs it. A model only decides and corrects.

| Question | Command | Instead of |
|---|---|---|
| What is in this district, what is missing? | `npm run report -- --zone <id>` | opening megabytes of data |
| Where does work change the most? | `zones/<id>/PROGRESS.md`: detail of each street in percent, and the level worth reaching | polishing what nobody sees |
| How does it look, is it fast? | `npm run look -- --zone <id>`: six views on one picture, with their cost | playing and taking screenshots |
| Does something make no sense? | `npm run inspect -- --zone <id>`: a list with coordinates | walking through every street |
| What does this building really look like? | `npm run photos -- --zone <id>`: which photo to open for each building | guessing, or opening every photo |
| What should I improve now? | `npm run next -- --zone <id>`: one building, why it matters, its photos, the file to open | reading the whole district |
| Does it look like the real place? | `npm run compare -- --zone <id> --building <id>`: photo and game side by side | remembering the photo |
| Can every street be driven? | `npm run drive -- --zone <id>`: what blocks, steps, twelve views without names | driving around |
| How do I change a facade? | one line with a recipe, then `npm run restyle -- --zone <id>`: one second | building the district again |
| Is it correct? | `npm run fix`, then `npm run verify` | reading everything again |

**Read little.** Never open `public/zones/`, `public/models/` or `package-lock.json`. Search for a name, then read only that part of the file. `docs/architecture.md` tells where things are.

**One subject per conversation.** A long conversation is paid again at every message. When an improvement is done, commit and start a new one with `ai/resume.md`.

**The right model for each step.**

| Step | Size | In Claude Code | Elsewhere |
|---|---|---|---|
| run a command, fill in a list | small | agent `scout` | the smallest model |
| make one change already described | medium | agent `builder` | the usual coding model |
| judge the picture, review | large, briefly | agent `critic` | the strongest model |
| order several wishes, share the work | large, briefly | agent `lead` | the strongest model |
| make it faster; try to break it | medium to large | agents `performance`, `tester` | the usual coding model |

**Know when to stop.** Critic, builder, critic: that is one round. Three rounds at most per district, then propose it. The next person will continue.
