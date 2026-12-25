---
name: factory-plan
description: Turn the approved factory spec into phases and vertical slices (docs/plan/phase-N-*.md and docs/plan/slices/S-N.M.md) with checkable acceptance criteria, validate them with `factory validate`, and get the owner's approval of the phase list and then the slice list. Also finishes a plan imported with `factory import-plan` by working through docs/plan/import-gaps.md. Use when the owner says "/factory-plan", "plan the phases", "slice the spec", or wants to change an approved plan. Interactive only - not inside `claude -p` or the factory driver, and not for writing the spec (/factory-spec) or building slices (`factory run`).
---

# Factory plan (gate 2)

The plan is the builder's only input: a fresh session gets one slice file and the
project's standing documents, nothing from this conversation. So every slice must be
buildable and checkable on its own. This skill proposes phases, then slices, and stops for
the owner's approval at each list.

## 0. Check that a person is here

```
node .claude/skills/factory-spec/scripts/check-interactive.mjs
```

Exit 1: stop and print its message. Exit 3: tell the owner to restart with
`FACTORY_HUMAN=1` and stop. Exit 0: continue.

## 1. Check what exists

- Read `docs/spec/00-status.md`. The gates `product`, `architecture`, `design`, `stack`
  and `mission` must be `approved`; if not, say which and suggest `/factory-spec`.
- If `holdouts.status` is not `reviewed`, say so and recommend `/factory-holdouts` first
  (scenarios written after the plan tend to follow it). Continue if the owner prefers, and
  note it in the log.
- Read `references/slicing-rules.md`, then the spec (`docs/spec/01` to `04`),
  `MISSION.md`, `engineering.md`, `harness/END-TO-END.md` and `.factory/config.json`
  (gate commands, `limits.maxChangedLines`, `protectedPaths`).
- **Never read `.factory/holdout/`.** Criteria shaped to the scenarios make the scenarios
  worthless.
- If `docs/plan/import-gaps.md` exists, this is an **imported plan**: go to section 4.
- If phases are already approved, resume at the slices. If both are approved and the owner
  wants a change, re-open the gate (section 5).

## 2. Phases

Propose the phase list in chat, one block per phase: number and title, the goal as the
owner will see it at the milestone, `depends_on`, and one line on why it comes in this
order. Phase 1 starts with the tracer bullet `S-1.1` (see the slicing rules). Ask only the
questions that change the phase boundaries, each with a suggested default.

Set `phases: drafted` in `00-status.md` and log it. **STOP and wait for the owner to
approve the phase list.** "Looks good" on the phases is not approval of the slices.

On approval: record `phases: approved` (date, `by`, the owner's words in the log). Then
write each `docs/plan/phase-N-<short-name>.md` from `references/phase-template.md` with
`slices: []` for now.

## 3. Slices

For each phase in order:

1. Draft its slices following `references/slicing-rules.md` and
   `references/slice-template.md`. Ask the owner only what changes a slice boundary or a
   criterion, with suggested defaults; unanswered questions become working defaults in the
   slice's Decided approach and the phase file's Open questions.
2. Write `docs/plan/slices/S-N.M.md` and fill the phase file's `slices` list and Slices
   table.

Then run `factory validate` (if `factory` is not on PATH: `npm link` once in the toolkit's
`packages/driver`, or `node <toolkit>/packages/driver/dist/cli.js validate`). Fix every
error. Fix warnings too, except:

- `slice-protected-file` on a migration or other protected file: keep it, and tell the
  owner which slices need a person to write or approve that file;
- `plan-not-approved`: expected until the next step.

Run it again until it exits 0. Then show the owner, per phase, a table of slices (id,
goal, depends on, gate level, UI, number of criteria), the manual checks the owner will be
asked to do, the working defaults you chose, and the `validate` summary line.

Set `slices: drafted` and log it. **STOP and wait for the owner to approve the slice
list.** On approval: record `slices: approved`, run `factory validate` once more (the
`plan-not-approved` warning must be gone), and hand off (section 6).

## 4. Finishing an imported plan

`factory import-plan` converted the owner's existing phase files into phase frontmatter
and draft slices, and listed what it could not map in `docs/plan/import-gaps.md`. The
importer invents nothing, so the gaps are real work:

1. Read `import-gaps.md` and the draft slices. Each draft keeps the source task verbatim
   under Decided approach.
2. Work through the gaps by kind, proposing a fix for each with a suggested default and
   asking the owner where it changes the build or a check:
   - `ac-no-check`: write the `Check:` (test command, E2E spec, or `Check (manual):` with
     who and when);
   - `slice-no-ac`, `no-keep-working-ac`: write the criteria the source implied;
   - `ac-unassigned`: move the criterion to the slice it belongs to;
   - `no-files`: fill `files_expected` and `touches`;
   - `depends-assumed`, `depends-dropped`: confirm the phase order;
   - `tracer-bullet`: reshape phase 1 so `S-1.1` is the tracer bullet (often a new
     `S-1.1`, renumbering the rest of phase 1);
   - `phase-unnumbered`: number the phase and import it again, or plan it here.
   Also loosen the importer's sequential `depends_on` where slices are independent, and
   split slices that break the size rules.
3. Treat the imported phase list as the phase proposal (section 2): get it approved, then
   the slice list (section 3).
4. When `factory validate` exits 0 and the slices are approved, delete
   `docs/plan/import-gaps.md`.

## 5. Changing an approved plan

Any edit to a phase or slice file after approval sets `slices: drafted` (and `phases:
drafted` if a phase boundary changed), logged with the reason. The factory will not run
until the owner approves again. Slices that are already merged are history: change them
only by adding a new slice.

## 6. Hand off

Tell the owner, briefly: the number of phases and slices, the manual checks they will be
asked for, the working defaults, and the next steps:

1. Commit the plan: `docs/plan/` and `docs/spec/00-status.md`. Offer to do it; commit only
   when they say yes.
2. `factory run` builds the slices in dependency order and stops at the end of each phase
   for their review.

## Rules for the whole skill

- Never write a secret, a connection string or an email address into a plan file.
- Never edit `MISSION.md`, `engineering.md`, `harness/` or `.factory/config.json` from this
  skill. If the plan needs a change there, stop and suggest `/factory-spec`, which
  re-opens the right gate.
- Never start building.
