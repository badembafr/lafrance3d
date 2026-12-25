# Save and synchronize

Start of a session: `npm run sync` (gets the latest version and its packages).

Contributors work in their own fork; nobody but the maintainer can write to the original project. During the work, on a branch:

```bash
git switch -c short-name
npm run verify
git add -A && git status   # read the list: nothing private
git commit -m "Add trees to the market square"
git push -u origin short-name
```

Then open a pull request with the template. The push guard and GitHub both run `npm run checks`; when one refuses, remove what it names. Never use `--no-verify`.

Do not push, merge, or rewrite history unless the person asks for it.
