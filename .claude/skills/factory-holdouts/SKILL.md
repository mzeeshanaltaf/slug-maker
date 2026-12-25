---
name: factory-holdouts
description: Write the app's hidden holdout scenarios - acceptance checks the factory's builders never see - by dispatching the holdout-writer agent with the approved spec and MISSION.md only, then having the owner read and tighten them in their editor. Use after /factory-spec is approved and before /factory-plan, when the owner says "/factory-holdouts", "write the holdouts", or wants more scenarios for a part of the spec. Interactive only - not inside `claude -p` or the factory driver, and not for running the scenarios (the holdout-verifier does that at app checks and milestones).
---

# Factory holdouts

Holdout scenarios test the space between slices: one rule on every surface, sequences,
what must never happen by any route, and old behaviour that has to keep working. They work
only while the builders cannot see them, so this skill moves them around by id and count,
never by content. The owner reads the text in their editor.

## 0. Check that a person is here

```
node .claude/skills/factory-spec/scripts/check-interactive.mjs
```

Exit 1: stop and print its message. Exit 3: tell the owner to restart with
`FACTORY_HUMAN=1` and stop. Exit 0: continue.

## 1. Check the spec is approved

Read `docs/spec/00-status.md`. The gates `product`, `architecture`, `design`, `stack` and
`mission` must all be `approved`. If one is not, say which and stop: scenarios written
from an unapproved spec test the wrong product. Suggest `/factory-spec`.

Ask the owner what this run is for, with "the initial set for the whole spec" as the
default when `HOLDOUT.md` has no scenarios yet. Other answers: a part of the spec about to
be built, or a defect that escaped (described as a user saw it).

## 2. Dispatch the writer

Use the Agent tool with `subagent_type: holdout-writer`. Give it only:

- the scenario file: `.factory/holdout/HOLDOUT.md` (judges in `.factory/holdout/judges/`);
- the sources: `MISSION.md`, `docs/spec/01-product.md`, `02-architecture.md`,
  `03-design.md`, `04-stack.md` and `harness/END-TO-END.md`;
- why: the answer from step 1, with today's date.

**Never** pass slice files, phase files, code, test files or run records, and do not
summarise them in the prompt: a scenario derived from a slice is passed by building to the
slice.

The writer replies with ids, the rule each protects and the judge it wrote, never scenario
text. Do not ask it for more.

## 3. Check the structure, by id

Run `factory validate --json` (if `factory` is not on PATH: `npm link` once in the
toolkit's `packages/driver`, or `node <toolkit>/packages/driver/dist/cli.js`). From the
result, use only:

- `summary.holdouts` (the scenario ids) and `summary.judges`;
- diagnostics whose code starts with `holdout-` (they name ids and line numbers only).

If there are `holdout-` errors, dispatch the writer again with the diagnostic lines and
ask it to fix them. Repeat until there are none.

**Do not open `.factory/holdout/HOLDOUT.md` or the judges yourself**, and do not search
inside `.factory/holdout/`. This session may later be asked to build or review, and the
guard hooks refuse it anyway.

## 4. The owner reads them

Show in chat only: how many scenarios were added (their ids), how many judges, and the
writer's one-line-per-scenario report. Then ask the owner to:

1. open `.factory/holdout/HOLDOUT.md` in their editor and read every new scenario;
2. tighten anything vague, add what is missing, delete anything they think is wrong (they
   may; agents may not), and change `Author:` to `owner` on scenarios they rewrote, which
   protects them from later edits by the writer;
3. say when they are done.

If the owner asks you to show or explain a scenario in chat, decline and point them at the
file: text pasted here would be in a session that may later build the code.

Rule for everyone afterwards: scenarios are added and tightened, never loosened, except by
the owner, with the reason written in `HOLDOUT.md`.

## 5. Record it

When the owner says they are done, run `factory validate --json` again and fix nothing
yourself: if there are `holdout-` errors, tell the owner the ids and lines to fix. When it
is clean, update `docs/spec/00-status.md`:

```yaml
holdouts: { status: reviewed, date: 2026-12-13, count: <number of ids>, judges: <number> }
```

and add a log line: `- 2026-12-13 holdouts reviewed by owner (H-01..H-12, 3 judges).`

If the owner stops before reviewing, record `status: drafted` with the counts, so the next
session knows the review is still owed.

## 6. Hand off

Tell the owner: the counts, that `.factory/holdout/` should be committed (offer to commit
`.factory/holdout/` and `docs/spec/00-status.md`; commit only when they say yes, with a
message naming ids and never scenario text, such as `holdouts: add H-01..H-12 for the
spec`), and that `/factory-plan` comes next.
