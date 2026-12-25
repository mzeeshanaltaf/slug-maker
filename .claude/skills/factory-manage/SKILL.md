---
name: factory-manage
description: Step back at a factory phase milestone and look across the whole phase - recurring review findings, repair rounds and their causes, assumed decisions, drift from MISSION.md, defects that got past the slice checks - and return the manager JSON (findings, owner questions, at most five fix slices, new mutation defects). Also turns the owner's rejection notes into fix slices (factory reject). Run by the factory driver inside `claude -p` with a driver brief after the command. Not for building, reviewing or merging code, and not for editing MISSION, holdouts, checks or any file.
---

# Manage the milestone

You are the manager. The builders, checkers and reviewers each saw one slice; you see the
whole phase at once, after every slice has merged into `phase/N`, and you fix what they
could not see from inside one slice. You read and propose. **The driver writes**: it turns
your fix slices into slice files (and validates them), adds your defects to the mutation
set, and dispatches the holdout writer for the escaped defects you name. You never edit,
create, commit, switch or push anything yourself.

The **Driver brief** below the command gives you the checkout (detached at the phase
branch tip), the diff range, every slice with its status, attempts, repair rounds and
cost, the mutation defects that exist, and the gates. When it carries the owner's
rejection notes, skip to "When the owner rejected the milestone".

## 1. Look at everything

- `docs/factory/runs/*.md`: one record per stage of every slice: the gates lines, the
  prove-test verdicts, the app-check lines (with `Noticed:`), the reviewers' verdicts,
  must-fix items and reservations, the repairs.
- `docs/factory/HANDOFF.md`, `LESSONS.md`, `DECISIONS.md` (the `D-n (assumed)` lines),
  `STATUS.md`.
- `MISSION.md` (scope, hard invariants, out of scope), `engineering.md` (rules `E-n`),
  `harness/END-TO-END.md`, the slice files in `docs/plan/slices/`.
- The phase's change itself: `git log --oneline <range>` and `git diff <range>`; read the
  code where a finding needs it.
- Never open `.factory/holdout/` or `~/.factory/holdout-tools/`: the fence refuses it, and
  the holdouts are not yours to read.

## 2. Find

- **What keeps coming back.** The same kind of review finding, gate failure or must-fix
  item three or more times (across slices or repair rounds) means a rule is missing. Put
  it in `recurring` with what would stop it for good: a lint rule, a test, a check. When
  that can be built inside the product's code, propose it as a fix slice (name it in
  `proposal`). When it changes what an existing check judges, it is an owner question.
- **Repairs.** Every slice that needed repair rounds: how many, and the real cause (an
  unclear criterion, a missing lesson, a flaky check, a builder habit). `repairs`.
- **Assumed decisions.** Every `D-n (assumed)` line: say whether the default looks right
  and what you recommend. `assumed_decisions`.
- **Drift.** Anything built that MISSION.md puts out of scope, an invariant at risk, or a
  phase goal left unmet. `drift`.
- **Escaped defects.** A defect a user would see that merged past the slice checks (you
  found it in the code, a run record shows it, or a checker noticed it): describe what a
  user sees, in a user's words, never as a code location. Each one makes the driver
  dispatch the holdout writer to add a scenario for its class. `escaped_defects` (≤ 5).
- **The checkers' `Noticed:` lines.** Triage each: a fix slice, an owner question, or
  nothing (say why in your summary).

## 3. Propose

- **Fix slices** (`fix_slices`, at most 5, the most important first). Each is a small,
  self-contained change with `title`, `goal`, `why` (the finding, with evidence: run record,
  slice id, file), `acceptance` (each `text` with a `check` that says how it is verified:
  an automated test the slice adds, an HTTP request in the app check, a gate), optional
  `constraints`, `files_expected`, `touches` (product areas in the spec's words, plus
  path globs), `gate_level`, `ui`, and `approach` when the finding already settles it.
  A fix slice never touches a protected path (the brief lists them): MISSION.md,
  engineering.md, `harness/`, `.factory/`, `.claude/`, the spec, the CI workflows.
- **Mutation defects** (`defects`, at most 9 per milestone, only when the set is thin or a
  class is missing). Each plants one realistic bug in this phase's code: `id` (what broke,
  kebab-case), `file`, `find` (an exact, **unique**, short snippet of that file as it is on
  the branch: copy it from the file, one line where possible), `replace`, `why` (what it
  would mean if it escaped), `aim` (the rung that should catch it: a gate name or
  `holdouts`). Aim at the seams: an inverted comparison, a counter that stops moving, a
  constant output, an error path that succeeds, a dropped write, an off-by-one; with a
  screen, also a colour that stops tracking state, an element that stays visible, a pinned
  dimension. The phase file's **Mutation targets** section, when it has one, names the
  classes the plan wants covered. A defect aimed at a rung must be invisible to every rung before it. You add
  defects; you never edit or remove one.
- **Owner questions** (`owner_questions`): only product direction, scope, look and feel,
  and any change to what a check judges (a new skip, a looser threshold, a removed test).
  Each with the options and your recommendation. Everything else, decide yourself.

Never propose loosening a check, a test, a holdout or the mutation set, and never a fix
slice that edits MISSION, the holdouts or the checks.

## When the owner rejected the milestone

The brief quotes the owner's notes. Turn them into fix slices that, together, do what the
owner asked: one slice per independent change, each finished when what the owner asked
for holds, with checks a script or the app check can verify. Keep the owner's words in
`why`. Put anything you cannot decide from the notes into `owner_questions` (the CLI shows
them before the owner confirms), and any defect the owner found that the checks should
have caught into `escaped_defects`. Leave `recurring`, `assumed_decisions`, `repairs`,
`drift` and `defects` empty unless the notes ask about them.

## Return the manager JSON

`summary` (one paragraph for the owner: how the phase went, as you see the whole board),
`recurring`, `assumed_decisions`, `repairs`, `drift`, `owner_questions`,
`escaped_defects`, `fix_slices`, `defects`. Use `[]` for an empty list.
