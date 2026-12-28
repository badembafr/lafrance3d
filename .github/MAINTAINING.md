# Accepting a contribution, quickly and safely

1. **Checks are red**: do nothing. The contributor fixes them. First contribution: read the changes, then press "Approve workflows to run".
2. **Checks are green**: read the "Files changed" tab. Look twice at `package.json`, `.github/`, `tools/checks/`, `vite.config.ts` and `ASSETS.csv`.
3. Open every new link of `ASSETS.csv`: the license must be the one written.
4. Look at the pictures. No brand, face, plate, or home address.
5. Approve, then "Create a merge commit". Before you confirm, read the line "This commit will be authored by": if it shows a real e-mail, cancel. "Squash and merge" can write the contributor's real address in the public history, even when their own commits hide it.
6. A request of Dependabot is always refused by `trusted-checks`, on purpose: it changes `package.json`. Read its diff (one version, nothing else), then merge it as an administrator. The same goes for any change of the rules or of the pipelines that you want yourself.
7. Thank them, and turn what went wrong into one line of `AGENTS.md` or of a guide.

GitHub refuses on its own, but never accepts on its own: a check cannot recognize every trick, and accepted code runs in the browser of every player.

Never run a stranger's branch on your machine before step 2.

An AI agent can prepare the review: ask it to follow `ai/review.md`.

## Start again with one clean commit

```bash
git checkout --orphan clean
git add -A && npm run checks && git commit -m "La France 3D"
git branch -M clean main
git push --force origin main
```

This is not enough after a leak: GitHub can keep old commits reachable by their address. In that case delete the repository, create it again, and push this single commit.

## Who decides

- Nobody can change `main` without your approval, rules included: a pull request is only a proposal.
- `verify` runs the version of the checks found in the contribution, which someone could have loosened. `trusted-checks` therefore runs the version of `main` on it, and refuses any change to the rules themselves.
- A clever person can still hide something. That is why the last word is yours, and why the page cannot contact another site even then.

## Repository settings, once

1. Rules > Rulesets > New ruleset > Import a ruleset: `.github/ruleset.json`. Pull request, one approval and both checks become required; administrators can bypass it.
2. General > Pull Requests: allow auto-merge. Approving is then enough: GitHub merges once the checks are green.
3. Advanced Security: CodeQL (default setup), secret scanning, push protection, Dependabot alerts, private vulnerability reporting. All free for a public repository, and run by GitHub itself.
4. Actions > General: approval for first-time contributors, read-only token.
5. Pages: source "GitHub Actions".
6. Your account > Emails: "Keep my email addresses private" and "Block command line pushes that expose my email".
