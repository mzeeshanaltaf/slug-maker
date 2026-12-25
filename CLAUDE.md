# mini-app

A tiny HTTP service with no dependencies (Node 24, `node:http`), used to exercise the
software factory. The full description is in MISSION.md.

## Commands

```
npm run lint        # lint (scripts/lint.mjs)
npm test            # unit tests (node --test)
npm run build       # build check (scripts/build.mjs)
npm start -- --port 4123   # run the server
```

## Factory rules

This repository is built by the software factory. Every session, human or agent,
follows these rules.

- **Read first:** `MISSION.md` (what the product is and is not), `engineering.md` (the
  conventions reviewers cite), `docs/factory/HANDOFF.md` (what earlier slices built)
  and `docs/factory/LESSONS.md` (what reviewers keep catching).
- **Protected paths are read-only for agents.** `MISSION.md`, `engineering.md`,
  `harness/`, `.factory/`, `.claude/` and `.ignore` (the full list is `protectedPaths` in
  `.factory/config.json`). If a slice seems to need a change there, stop and say so in
  your hand-off questions.
- **Agents never merge, push `main`, or rewrite history.** The driver merges after the
  gates, the app check and the review pass.
- **Holdout scenarios are off limits.** Do not try to read `.factory/holdout/`; the hooks
  refuse it and log the attempt.
- **Stay in the slice.** Build what the slice file asks, prove it with tests, and report
  anything else as a question or a note instead of doing it.
- **Irreversible stops** (sign-in model, data migration or deletion, payments,
  production deploy) always go to a human. See `MISSION.md`.
