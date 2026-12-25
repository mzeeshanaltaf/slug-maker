---
name: factory-status
description: Summarise where the software factory is - which phase and slices are merged, building, waiting or stopped, why a slice needs a human (with the builder's questions), today's spend and any pause - from `factory status` and the hand-off files. Read-only. Use when the owner asks "/factory-status", "where is the factory", "what is it doing", or "why did S-1.2 stop". Not for starting, retrying, pausing or stopping a run (those are `factory run`, `retry`, `pause`, `resume`, `stop` and `abort`, which the owner runs), and not for editing state.
---

# Factory status

A read-only summary for the owner. You never change the factory's state, its branches or
its files, and you never start, retry, pause, resume or stop a run yourself: you say which command the
owner can run.

## 1. Get the state

Run `factory status` in the repo root. When `factory` is not on PATH, run
`node <toolkit>/packages/driver/dist/cli.js status` (the toolkit is the Software Factory
checkout; `npm link` in its `packages/driver` puts `factory` on PATH). Add `--json` when
you need exact fields.

It shows whether a run is in progress (and its PID), whether the factory is paused and
why, today's spend against the daily budget, the consecutive-failure count, and every
slice of the current phase with its status, attempts, repair rounds, cost and merge
commit, plus the reason and the builder's questions for each stopped slice. A slice being
worked on shows its current step; `ready (continues)` means it was stopped part-way and the
next run picks it up. `factory status --html` writes the same as a page that follows the run.

## 2. Read the hand-off, if asked for detail

The driver commits these onto the phase branch (`phase/N`), so read them from there with
`git show phase/N:<path>`:

- `docs/factory/STATUS.md`: the same summary, as of the last slice that ended.
- `docs/factory/HANDOFF.md`: what each merged slice built.
- `docs/factory/LESSONS.md`: what reviewers keep catching.
- `docs/factory/DECISIONS.md`: working defaults builders assumed.
- `docs/factory/runs/`: one record per stage (`<ts>-<slice>-<stage>.md`) with the session
  id, model, cost, verbatim gates line and verdict.

Raw logs and evidence are in `.factory/state/runs/<slice>/` and
`.factory/state/evidence/<slice>/` in the main checkout. Never open `.factory/holdout/`.

## 3. Tell the owner

Lead with what needs them: each `needs-human` or `failed` slice, its reason and its
questions, and the command that answers it (`factory retry S-N.M --note "<guidance>"`).
When the factory is paused or the kill switch is on, say why and that `factory resume`
continues (with `--add-budget <usd>` when the day's budget is used up).
Then the phase's progress (merged of total), whether a run is going, spend and pauses.
When every slice of the phase is merged, say where its milestone is (`factory status`
prints the stage, the PR, the report path and any blockers). A `ready` milestone waits for
the owner: point them at the report (`docs/factory/milestones/phase-N.md` on `phase/N`, or
the PR) and the two answers, `factory approve N` or `factory reject N "<notes>"`. A
`blocked` one lists its blockers; once they are dealt with, `factory milestone N` checks
it again. Give the preview's URL when there is one.
When every phase is done, production waits for `factory approve final`. A failed production
deploy was not rolled back: point the owner at `docs/factory/milestones/final.md`.
Keep it short; quote reasons and gates lines verbatim rather than paraphrasing them.
