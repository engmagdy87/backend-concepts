# Workflow: git, releases and docs

How work is done in this repo. The frontend repo follows the same rules. Source: `.cursor/rules/*.mdc`, `CLAUDE.md`, and the user's rules from past sessions.

## Commits

- **Never commit before the user has reviewed the change.** Finish the work, leave it uncommitted, summarize what changed (files and why), then wait for "commit". Push is a separate OK. "Go" means start the step; it doesn't mean commit.
- Work one step at a time on `main`, and check each step before moving on: run the checks listed in the repo's `CLAUDE.md` (backend: `tsc --noEmit`; frontend: typecheck, lint, format check, build, browser at 360 / 768 / 1280 px), and run the app.
- Commit messages: one clear line saying what and why, e.g. `Add rate limits to login and sign-up`.

## Chapter tags and GitHub Releases

- The tags are **learning milestones**, not version numbers: `chapter-<short-name>` (e.g. `chapter-auth`, `chapter-payments`, `chapter-deploy`). Never `v1.0.0`.
- Tag **once per finished chapter** (a course section or a new era), on the commit that finishes it. Don't tag bug fixes, docs, renames or small follow-ups. If you're not sure, skip the tag and say so; the user decides.
- How:
  1. `git tag -a chapter-<name> -m "Chapter: <title>" <commit>`
  2. `git push origin chapter-<name>`
  3. `gh release create chapter-<name> --title "Chapter: <Title>" --notes-file notes.md`. Notes: a short summary, a bullet list of what was built, the key decisions, and `git checkout chapter-<name>` at the end.
  4. Reply with the Release URL.
- Never move or re-create an old tag. If you really must, keep its original date (`GIT_COMMITTER_DATE`), or GitHub lists it as the newest release.
- Keep the list of chapters in the agent rules (`.cursor/rules/chapter-releases.mdc` here), and add each new chapter to it.

## Docs, in the same commit as the feature

- `CHANGELOG.md` ([Keep a Changelog](https://keepachangelog.com/)): bullets under `[Unreleased]` → Added / Changed / Fixed / Removed / Security.
- `docs/LEARNING.md`: newest first, `## YYYY-MM-DD — Topic`, then 3–6 plain-language bullets on the concept learned. Skip it for chores.
- `README.md`: setup, scripts, and how each feature works.
- `docs/<TOPIC>-PLAN.md` per chapter: map the course lectures to steps, mark each step `✅ (date)` with a short "Done:" note on what was checked and how.

## HANDOFF.md (repo root)

- Read it first in every new session.
- Write it when the user asks for a handoff. Sections: Goal, Done (only things that were verified), In progress, Files, Decisions (with the options you rejected), Constraints (the user's rules), Blocked / open, Next (3 concrete steps). Facts, not a story.

## Style

- This is a learning project. Explain in plain language, keep fixes simple, and label advanced topics "later" instead of doing them.
- Compare the course with how the market does it, and pick a balance that suits a learning app.
- Never print secrets. `.env` is git-ignored; commit an `.env.example` with no real values.
- Frontend exception: `VITE_` values are public (built into the browser code), so the frontend commits `.env.development` / `.env.production` with public URLs only. Secrets never go in the frontend.

## Backend ↔ frontend

- API: `http://localhost:3040` locally, https://backend-concepts-production.up.railway.app live. Docs at `/docs`.
- Frontend dev server: `http://localhost:3000` (in `CORS_ORIGIN`; local `FRONTEND_URL`).
- When an endpoint changes (path, body, response, status codes), send the frontend agent a short note; the frontend regenerates its types from `/openapi.json`.
- Each agent changes only its own repo. A change needed on the other side is written as a short request for that repo's agent.
