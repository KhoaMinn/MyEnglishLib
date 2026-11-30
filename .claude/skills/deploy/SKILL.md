---
name: deploy
description: Use when shipping MyEnglishLib to production (Firebase Hosting + Firestore rules), merging to main, or answering "is it safe to deploy / how do I roll back".
---

# Deploy to production

Project `myuyen-344fb`. `npm run deploy` = `firebase deploy --project myuyen-344fb` and ships hosting **and** `firestore.rules` together. Hosting has two sites with the same config (`firebase.json` `hosting` is an array; targets in `.firebaserc`): `main` → `myuyen-344fb.web.app` and `short` → `myuyen.web.app`. Keep the two entries identical when you change one.

## Gate

Deploy, merge or push to `main` only when the user asked for it in this conversation. Unsure → ask first, stop.

## 1. Pre-flight (all green, else stop and report)

1. `npm test`, `npm run shell:check`, `npm run check:data` — the same three CI runs (`.github/workflows/`).
2. `git status` in the main checkout tells you what is *not* shipped: deploy always runs from a clean worktree of the commit (step 3), because `firebase deploy` uploads the working tree as it is, other sessions' uncommitted edits included.
3. `git branch --show-current` and `gh pr view`: PR state, CI status, merged or not. Production should match what is reviewed.
4. Read `firebase.json` and confirm each, **for both entries** of the `hosting` array:
   - `hosting.public` is `.`
   - `hosting.ignore` contains `.git/**`, `**/.*`, `**/.*/**` (files inside dot-folders like `.claude/`, `.github/`), `tests/**`, `scripts/**`, `partials/**`, `docs/**`, `*.md`, `package.json`, `firestore.rules`, `*.ps1`
   - `hosting.redirects` has 301 for `/quiz.html` → `/test.html?type=quiz`, `/fill-blank.html` → `/test.html?type=fill-blank`, `/scramble.html` → `/test.html?type=scramble`
   - `hosting.headers` sets `Cache-Control: no-cache` for `**/*.@(html|js|mjs|css|json)`
5. Any new static file the site needs (CSS, JSON) is not matched by an ignore pattern.

## 2. Rules (only if `git diff main -- firestore.rules` is non-empty)

- Read the diff line by line. There is no emulator: run every case in `docs/firestore-rules-testing.md` in the console Rules Playground (check the file exists; if not, tell the user).
- `hasOnly` rejects any field outside the list. `js/core/sync.js` writes `leaderboard/{uid}` with `{ merge: true }`, so the resulting doc keeps old extra fields and the write is rejected. Check live leaderboard docs for stray fields before deploying a narrowed list.
- Keep `buildLeaderboardPayload`, `SNAPSHOT_KEYS` (`js/core/sync/merge.js`) and the rules lists identical.

## 3. Deploy

Ship exactly the commit, from a throwaway worktree:

```sh
git worktree add --detach <scratchpad>/release HEAD
cd <scratchpad>/release && npm test && npm run deploy
cd - && git worktree remove <scratchpad>/release
```

Expect `✔ firestore: released rules firestore.rules to cloud.firestore`, `✔ hosting[myuyen-344fb]: release complete`, `✔ hosting[myuyen]: release complete`, and the hosting URLs `https://myuyen-344fb.web.app` and `https://myuyen.web.app`. Any error or login prompt → stop and report the output.

## 4. Post-deploy checks

Hard-refresh (Ctrl+Shift+R) before each browser check.

1. `https://myuyen-344fb.web.app/` and `https://myuyen.web.app/` load, theme and header render.
2. `curl -sI https://myuyen-344fb.web.app/.git/config`, `/.gitignore`, `/.github/workflows/ci.yml` and `/.claude/skills/deploy/SKILL.md` → `404`.
3. `curl -sI "https://myuyen-344fb.web.app/quiz.html?stage=3"` → `301` with `location` on `/test.html?type=quiz`. Whether `&stage=3` survives the redirect is unverified; read the `location` header and report what you see.
4. Sign in on two tabs, finish a quiz, navigate away at once, reopen: progress and score persist.
5. `/leaderboard.html` loads and lists users; a fresh sign-in writes without a permission error in the console.

## Rollback

- Hosting: Firebase console → Hosting → release history → Rollback on the previous release.
- Rules: console → Firestore → Rules → history → restore the previous version.
- Code: `git revert <merge-commit>` on a branch, then ask before pushing.
- Progress data written by users stays; rollback never reverts Firestore documents.

## Never

- Force-push, `git reset --hard`, `git clean`, or delete untracked files.
- Run `npm run deploy` in a checkout with uncommitted changes.
- Commit `.env`/credentials, skip hooks, or merge a PR on the user's behalf.
- Run deploy "to test" — use `npm start` (local, port 5173).

Unsure about any step → ask first.
