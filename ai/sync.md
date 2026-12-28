# Save and synchronize

Start of a session, before the first change: `npm run sync`. It gets the latest version of the project, even from somebody's own copy on GitHub, which does not follow the project by itself, then the packages. Do it again before sending: most conflicts come from an old copy.

The lists that every new district changes (`public/zones/index.json`, `public/surroundings/`, `zones/README.md`) are never solved by hand: `npm run sync` writes them again from the folders, and `npm run lists` does it alone.

**Small commits**: one idea each, that works alone, with a short imperative title. Ten small ones are easier to review and to undo than a big one. When two people touched the same lines, keep both intentions and run `npm run verify`; never erase the work of the other to get through.

**Before the first commit**, `npm run setup` hides the e-mail for this project. Check who signs: `git config user.name && git config user.email`. It should be the person's GitHub name and their private address, `<number>+<name>@users.noreply.github.com`, shown on GitHub in Settings > Emails once "Keep my email addresses private" is on. That box also hides the address when the pull request is merged. Ask the person to tick it; never sign as an AI.

Contributors work in their own fork; nobody but the maintainer can write to the original project. During the work, on a branch:

```bash
git switch -c short-name
git add -A && git status   # read the list: nothing private
git commit -m "Add trees to the market square"
npm run sync         # the project may have moved since you started
npm run verify
git push -u origin short-name
```

Did the person have to repeat something? The row is in `docs/requests.md` before the pull request leaves.

Then open a pull request: clear title, template filled in, pictures. The push guard and GitHub both run `npm run checks`; when one refuses, remove what it names. Never use `--no-verify`.

Do not push, merge, or rewrite history unless the person asks for it.
