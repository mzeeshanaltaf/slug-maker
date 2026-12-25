# Holdout scenarios

Acceptance checks the agents building the code never see. They are written from the spec,
not from the slices or the code, and they test the space between slices: one rule on every
surface, sequences, what must never happen by any route, and old behaviour that has to
keep working.

This file is committed so the team shares it. People read and edit it freely. Agents
cannot: a fail-closed hook refuses every agent except the `holdout-writer` and
`holdout-verifier` subagents, and `.ignore` keeps the folder out of searches. The app
check and the manager run these through the verifier, which reports only a verdict and
what a user sees.

Add scenarios with `/factory-holdouts`, or by hand in this form:

```
## H-01 A short title in the user's words
Protects: the product rule it guards (spec section or invariant number)
Touches: the product areas it exercises, so a change is checked only against scenarios it can affect
Setup: the state to start from
Steps: what a user does, through the app's public surface
Expect: what a user sees, exactly where the spec fixes it
Judge: judges/H-01.mjs (optional, for a numeric rule)
Author: owner | writer, YYYY-MM-DD, why it was added
```

Scenarios are added and tightened, never loosened, except by the owner with a reason
recorded here.

Judge scripts for scenarios with a numeric rule live in `judges/` beside this file. Each
takes one argument, the path of a JSON file recording what the run saw (the shape is
documented at the top of the script), and prints `PASS`, `FAIL` or `INCONCLUSIVE` with a
reason (exit code 0, 1 or 2).
