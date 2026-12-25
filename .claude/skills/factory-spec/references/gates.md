# Gate templates

The four spec documents and the status file. Copy the headings; replace the guidance in
`<…>`. A section that does not apply says so in one line ("No UI: this is an API.")
rather than disappearing, so a reader can tell "not applicable" from "forgotten".

Contents: [00-status.md](#00-statusmd) · [01-product.md](#01-productmd) ·
[02-architecture.md](#02-architecturemd) · [03-design.md](#03-designmd) ·
[04-stack.md](#04-stackmd)

---

## 00-status.md

The approval record. `factory validate` checks its frontmatter, and `factory run` refuses
to start until every gate is approved. Write it at the start of gate 1 and update it at
every gate.

```markdown
---
idea: <the idea in one line, in the owner's words>
gates:
  product: { status: drafted }
  architecture: { status: not-started }
  design: { status: not-started }
  stack: { status: not-started }
  mission: { status: not-started }
  phases: { status: not-started }
  slices: { status: not-started }
holdouts: { status: not-started, count: 0, judges: 0 }
open_questions: []
---

# Spec status

## Log

- 2026-12-13 product drafted.
```

Rules:

- `status` is `not-started`, `drafted` (written, waiting for the owner), `approved` or
  `rejected`. `approved` and `rejected` need `date: YYYY-MM-DD` and `by:` (a name the
  owner gives, or `owner`; never an email address). An optional `note:` holds anything
  the owner attached to the approval.
- Gates are approved in order. `validate` rejects an approval whose earlier gate is not
  approved.
- Each approval adds a log line quoting what the owner said:
  `- 2026-12-13 architecture approved by owner ("yes, approve gate 2").`
- Re-opening an approved gate (the owner wants a change) sets it back to `drafted`, and
  sets every later approved gate to `drafted` too, because each rests on the ones before.
  Log why.
- `open_questions` lists only questions that block a gate, each naming who answers it:
  `"Q: custom domains per team? (owner)"`. Everything else becomes a working default in
  `MISSION.md`.

---

## 01-product.md

No technical content at all. If you are naming a file, a table or a framework, you are
in the wrong gate.

```markdown
# Product

## The problem
<A person's problem, in their words. Who has it, when, and what they do today instead.>

## Who it is for
<Each kind of user in one line: who they are and what they want.>

## What success looks like
<Measurable: numbers, times, counts. "A teammate shares a short link in under 10
seconds" rather than "fast and easy".>

## Announcement
<Five to eight sentences written as if release 1 shipped today: what you can now do,
for whom, and one thing it deliberately does not do.>

## What a user can do in release 1
<The capabilities as user stories or short lines, grouped by area. These become
MISSION.md's core capabilities.>

## Rules the product keeps
<Product rules a user can observe: limits, permissions, what happens on conflict. Number
them (R-1, R-2 …); holdout scenarios cite them.>

## Screens
<One line per screen with what it is for, and a link to its mockup in mockups/. Plain
HTML, no framework, no styling beyond layout. "No UI: …" if there is none.>

## What we are deliberately not doing
<The kill list. Each line says whether it is "never" (goes to MISSION.md's Out of
scope) or "not in release 1" (goes to the release plan below). This is the section that
saves the most time.>

## Release plan
<What comes after release 1, roughly in order. Not built now.>

## Open questions
<Q-n with a suggested default each. The answers become MISSION.md decisions or working
defaults.>
```

---

## 02-architecture.md

```markdown
# Architecture

## Systems and modules
<The pieces (web app, API, worker, database, storage, external services) and what each
owns. A small diagram in a code block helps.>

## Data
<Each entity, its key fields and their shapes, relations, and what is unique. Which
data is permanent and which can be rebuilt.>

## Surfaces
<Every route, endpoint, command or event, with its input and output shape and who may
call it.>

## Main flows
<The two or three most important flows end to end, step by step, naming which system
does each step.>

## External dependencies
<Each library or service that matters, why it is needed, and what happens when it is
down or slow. Mark any that is not strictly required.>

## Failure modes
<What breaks and how the product behaves: timeouts, double submits, concurrent edits,
partial failures, bad input, restarts.>

## Irreversible choices
<Decisions that are expensive to undo: the data model's identities, public URLs or IDs,
the auth model, anything stored that a migration would have to rewrite. Each one says
why it is right now.>

## The oracle
<Only when replacing or migrating an existing system: what proves the new behaviour
equals the old (characterization tests, golden files, a recorded traffic replay). If
there is no oracle yet, building one is the first phase. "Not a migration." otherwise.>

## Critic review
<The factory-critic's output verbatim, then one line per finding: accepted (and what
changed above) or not accepted (and why).>
```

---

## 03-design.md

```markdown
# Design

## File layout
<The tree of directories and key files, new and changed, with one line each.>

## Contracts
<Type signatures, function contracts, request and response shapes, events. No
implementations. These are what slices build against.>

## Main call stack
<For the main flow: which function calls which, in order.>

## Runtime contract
<How the factory starts the app with fresh state on any port:
- start command, with {port}
- how fresh state is created (an env var such as DATABASE_URL pointing at a throwaway
  database, plus a prepare command that migrates and seeds)
- health path: returns 200 when ready
- build-id path: returns the build id the factory set (BUILD_ID env var)>

## Test strategy
<What each layer proves: unit (pure logic), integration (with a real database), end to
end (the journeys, in a real browser). Name the tools. Say what is deliberately not
tested and why.>

## The three decisions we are least confident about
<Exactly three. For each: the decision, why we are unsure, what would change our mind,
and the cheapest way to find out early (often a slice in phase 1).>
```

---

## 04-stack.md

```markdown
# Stack and conventions

## Stack
| Layer | Choice | Version | Why |
|---|---|---|---|
| <framework, language, database, ORM, unit tests, E2E, package manager> | | | |

## Commands
| Purpose | Command |
|---|---|
| Install | |
| Lint | |
| Type check | |
| Unit tests | |
| Build | |
| End to end | |
| Prepare fresh state | |
| Start (with {port}) | |

## Conventions
<The rules reviewers will cite, each checkable from a diff. They become engineering.md
E-7 onwards (E-1 to E-6 are the factory's own).>

## Environment variables
| Name | Used for | Where the value lives |
|---|---|---|
| <NAME> | | <.env.local (not committed) / Coolify / CI secret> |

No values here, ever.

## Deploy
<Coolify on the VPS (the factory's deploy target). Preview at each milestone, production
after `factory approve final`. Domains if known, otherwise "to decide before the last
milestone".>

## Global rules that apply
<Pointers, not copies: for example "Next.js: the hydration-mismatch rule (engineering.md
E-n)", "Database: shared Postgres over Tailscale, see ~/.claude/CLAUDE.md and
~/.claude/docs/hostinger-vps.md".>
```
