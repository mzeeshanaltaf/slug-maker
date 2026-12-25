# Slicing rules

A slice is the unit the factory builds: one fresh builder session, the gates, a black-box
app check, a cold review, then a merge into the phase branch. Everything below exists so
that a builder who has never seen this conversation can build the slice, and a reviewer who
has never seen the builder can judge it.

## Phases

- **Phase 1 builds the oracle first.** Its first slice, `S-1.1`, is the tracer bullet:
  the thinnest end-to-end path that proves the factory can build, start, check and judge
  this app. Feature work starts after it.
- **Each phase ends at a milestone the owner can try.** Its goal says what the owner will
  see and do at the review ("create a short link and follow it from another browser"), not
  what was coded.
- **Order phases by dependency, then by risk.** Put the most uncertain part early (the
  three least-confident decisions in `03-design.md` are a good guide), so a wrong turn is
  cheap to undo.
- Two to six phases for a small app. A phase of more than about eight slices is two phases.
- Deployment is not a phase: the factory deploys a preview at every milestone and
  production after the last one.

## S-1.1, the tracer bullet

It always contains, and its text must say so (`factory validate` checks for "runtime
contract" and "E2E"):

- the scaffold for the approved stack, with the scripts behind every gate command in
  `.factory/config.json`, all runnable and green;
- the **runtime contract**: start on any port (`{port}`), fresh state through the
  `freshStateEnv` variable and the `prepare` command, the health path returning 200, the
  build-id path returning `BUILD_ID`, read when the request comes in (not baked into the
  build or a static page);
- the end-to-end harness (Playwright for a web app) with the **first journey** of
  `harness/END-TO-END.md` automated as an **E2E** spec, even if the product behind it is
  mostly a stub. The same specs check deployed previews, so the harness has a second mode:
  with `BASE_URL` set it tests that address, starts no server of its own and takes a
  screenshot of every test;
- nothing else.

The CI workflow already exists: `/factory-spec` wrote `.github/workflows/ci.yml`, which is
protected, so no slice writes it. S-1.1 makes it go green; its AC for that is
`Check (manual): the owner sees CI green on the phase 1 milestone pull request`.

## Every slice

- **Vertical.** It delivers one behaviour a user or the next slice can observe, through
  every layer it needs (page, endpoint, data), not "the database layer" followed later by
  "the API". Only phase 1 may hold pure foundation slices.
- **Small.** At most `limits.maxChangedLines` changed lines (400 by default; set
  `max_changed_lines` lower for a slice that should be smaller) and about eight
  `files_expected`. Reviewable in one sitting. Too big: split by user action (create, list,
  delete), by path (happy path, then error states), or by data.
- **Independently testable.** Its criteria can be checked when it and its dependencies are
  merged, without later slices.
- **Real dependencies only.** `depends_on` lists a slice only when this one calls code that
  slice adds, or its criteria observe behaviour that slice creates. Wanting an order is not
  a dependency. Prefer slices that can be built side by side; a chain deeper than three
  inside a phase usually means the slicing follows the spec's order of presentation rather
  than real needs.
- **`touches`** lists path globs (`app/links/**`, used to detect conflicts between slices)
  and the product areas in the spec's own words (`links list`, `redirect`, used to choose
  which holdout scenarios to run against the slice).
- **`files_expected`** lists the repository-relative files the builder should create or
  change. The reviewer treats a diff far outside it as out of scope.
- **`gate_level`:** `fast` for docs or config only; `full` (the default) for ordinary work;
  `deep` for anything touching sign-in, permissions, money, data deletion or migration,
  concurrency or security.
- **`ui: true`** when a user sees the change. Then at least one criterion is checked by an
  E2E spec or a screenshot.

## Acceptance criteria

Each criterion is an observable outcome, then `Check:` and how it is checked. Use the form
that fits:

- `WHEN <event> THE SYSTEM SHALL <behaviour>.`
- `IF <unwanted situation> THEN THE SYSTEM SHALL <response>.`
- `THE SYSTEM SHALL <property that always holds>.`

Checks:

- a test command naming the test: `Check: npm test -- lib/links.test.ts`;
- an E2E spec: `Check: e2e/shorten.spec.ts (npx playwright test e2e/shorten.spec.ts)`;
- `Check (manual): <who> checks <what>, <when>` only for what a run cannot do: production,
  real devices, paid services, credentials, a person's judgment. A run lists these for the
  owner and never reports them as passed.

If no test exists yet, say the slice adds it ("Check: lib/links.test.ts, added by this
slice"). Put the edge case or failure in the same criterion as the happy path it belongs
to. Limits and non-goals go in Constraints, not in criteria.

**At least one criterion covers what must keep working**, usually: "Everything earlier
slices built keeps working. Check: npm test and npx playwright test pass."

## Protected paths

Builders cannot write `MISSION.md`, `engineering.md`, `docs/spec/`, `harness/`,
`.factory/`, `.claude/` or CI workflows (the full list is `protectedPaths` in
`.factory/config.json`). A slice must not need to change them.

- Migration folders are **append-only** (`appendOnlyPaths`, default `**/migrations/**`):
  a builder may add a new migration but never edit or delete an existing one. A slice
  that changes the schema lists its new migration in `files_expected` and is marked
  `deep`. Keep schema changes in as few slices as possible. A migration that moves or
  deletes existing data is an irreversible stop in `MISSION.md`, not a slice.
- A slice that seems to need a convention changed (engineering.md) or a journey added
  (END-TO-END.md) is a question for the owner now, not a task for the builder.

## Questions while planning

Ask the owner only what changes the slicing or a criterion, each with a suggested default.
A question that is not answered gets a working default, written in the slice's **Decided
approach** and the phase file's **Open questions**, so the milestone report lists it. The
irreversible stops in `MISSION.md` (sign-in model, data migration or deletion, payments,
production deploy) are never defaulted: they are answered by the owner before the plan is
approved, or the slice waits.

## Holdouts

The planner never reads `.factory/holdout/` and never writes criteria to match scenarios.
The scenarios test the plan from outside; a plan shaped to them proves nothing.

## Mutation defects

`harness/mutations/defects.json` holds deliberate defects the mutation run plants in a
throwaway copy at each milestone, to prove the gates, the end-to-end tests and the holdouts
still catch real bugs. A defect needs an exact, unique snippet of real code as its anchor,
and before phase 1 there is no code, so the plan does not write defects. Instead, give each
phase file a **Mutation targets** section: 2 to 4 classes of bug the phase's code must not
let through, each with the rung that should catch it (a gate such as `unit` or `e2e`, or
`holdouts`). At the milestone, the manager reads it and proposes 6 to 9 defects anchored in
the code the phase built; the driver adds those whose anchor is unique (append only) and
runs them. Aim them at different rungs, at the seams rather than at syntax: an inverted
comparison, a counter that stops moving, a constant output, an error path that succeeds, a
dropped write, an off-by-one at a boundary; with a screen, also a colour that stops
tracking state, an element that stays visible, a pinned dimension. The milestone is blocked
while the set is empty, so phase 1's targets matter.
