---
name: factory-spec
description: Turn an app idea into an approved spec through four human-approved gates (product, architecture, design, stack), then write MISSION.md, engineering.md, CLAUDE.md, the end-to-end journeys and .factory/config.json from it. Use when the owner wants to start a new app with the software factory, says "/factory-spec", "spec this app", "let's write the spec", or wants to change an approved spec or mission. Interactive only - not inside `claude -p`, the factory driver or any unattended run, and not for planning phases or slices (that is /factory-plan) or writing holdout scenarios (/factory-holdouts).
---

# Factory spec (gate 1)

The cheapest place to fix a decision is before any code encodes it. This skill interviews
the owner and writes the spec in four gates, stopping for an explicit approval at each
one, then derives the files every later factory session runs on.

## 0. Check that a person is here

Run this first, from the repository root, and obey it:

```
node .claude/skills/factory-spec/scripts/check-interactive.mjs
```

- Exit 1 (REFUSE): stop and print its message. Do not draft anything. A run that approves
  its own spec has no gates at all.
- Exit 3 (STOP): the guard hook would block the protected files this skill writes. Tell
  the owner to restart Claude Code with `FACTORY_HUMAN=1` and stop.
- Exit 0: continue.

## 1. Load the state

- Read `docs/spec/00-status.md` if it exists. Resume at the first gate that is not
  `approved`; do not redo approved gates unless the owner asks to re-open one.
- If it does not exist, create `docs/spec/` and write `00-status.md` from
  `references/gates.md` with the idea in one line.
- Read what already exists: `README.md`, `CLAUDE.md`, any existing code (to learn the
  current state, never to copy its shape into the product gate), and documents the owner
  points at. Do not ask about anything these answer.
- Today's date (YYYY-MM-DD) goes into every approval and log line.

## 2. How to interview

Ask only about choices that change what gets built or how it is judged; decide internal
details (names, file layout) yourself and say so in the gate document.

- One decision per question, each with a **suggested default**: the narrowest reasonable
  choice. Say in one sentence what the answer changes.
- Ask the questions with the biggest effect and the most uncertainty first. Use the
  question tool when there is one, so each question offers choices.
- For a vague goal, ask about scope first. When you turn a vague word into a number
  ("fast" into "under 300 ms"), ask about the number with yours as the default.
- Defaults the owner will notice (limits, formats, what happens to existing data) are
  questions, not assumptions.
- Never ask for priorities, timelines or permission to continue. After each round, list
  what still changes the build and ask again; when answers stop resolving anything, record
  the rest as open questions with working defaults.
- Record every answer as a decision naming who answered. A decision is asked once.

Interview per gate, not all at once: the product answers change which architecture
questions matter.

## 3. The four gates

Each gate is its own file in `docs/spec/`, written from the template in
`references/gates.md`. For each gate:

1. Interview for what this gate needs.
2. Write the file. Set the gate to `drafted` in `00-status.md` and log it.
3. Show the owner a short summary in chat (what it decides, the open questions, anything
   you assumed) and the path to the file. Ask them to read it and approve it.
4. **STOP and wait.** Do not start the next gate in the same message.

| Gate | File | Holds | Extra step before asking |
|---|---|---|---|
| 1 Product | `01-product.md` | The problem, who it is for, measurable success, an announcement, release-1 capabilities, product rules, screens with plain HTML mockups in `docs/spec/mockups/`, **what we are deliberately not doing**, the release plan | Check it has no technical content. If the honest answer to "should this exist?" is no, say so now. |
| 2 Architecture | `02-architecture.md` | Systems, data, surfaces, main flows, dependencies, failure modes, irreversible choices, the oracle (migrations only) | Run the `factory-critic` subagent on `01-product.md` and `02-architecture.md`. Paste its output verbatim under "Critic review" and answer each finding (accepted and changed, or not accepted and why). |
| 3 Design | `03-design.md` | File layout, contracts (signatures, no implementations), the main call stack, the runtime contract, the test strategy, **the three decisions we are least confident about** | Check the runtime contract can start the app with fresh state on any port. |
| 4 Stack | `04-stack.md` | Stack and versions, every command, conventions, env var names (never values), deploy target, which global rules apply | Read `references/stack-presets.md` and start from the matching preset. |

**What counts as approval.** The owner explicitly approves *this* gate: "approved", "yes,
approve the architecture", "go ahead with gate 3". "Looks good" while you are on gate 2 is
not approval of gate 3, and a reply that only asks a question is not approval. When it is
ambiguous, ask "Shall I record gate N as approved?".

- **Approved:** set `status: approved`, `date`, `by` (the name the owner gives, or
  `owner`; never an email address) and log the owner's words. Then start the next gate.
- **Changes requested:** revise the file, keep it `drafted`, show what changed, and ask
  again.
- **Rejected:** set `status: rejected` with a note and stop. A rejected product gate is a
  legitimate outcome: the idea was killed cheaply.
- **Re-opening an earlier gate:** set it and every later approved gate back to `drafted`,
  log why, and walk forward again. Later gates rest on earlier ones.

**Migrations and rewrites.** If the app replaces an existing system, gate 2 must name the
oracle (what proves the new behaviour equals the old) before anything else. If it cannot,
the first phase builds one: characterization tests, then the migration.

## 4. After gate 4: write the files the factory runs on

Read `references/mission-guide.md`, then write, from the four approved gates:

1. `MISSION.md`: every section; answered questions become Decisions, unanswered ones
   open questions with working defaults.
2. `engineering.md`: stack, commands, rules E-7 onwards, layout, runtime contract. For
   Next.js the hydration rule is its own E-n rule. VPS and database rules are referenced
   by path, never copied.
3. `CLAUDE.md` from `.factory/templates/CLAUDE.md.tmpl` (or add the `## Factory rules`
   section to an existing one).
4. `harness/END-TO-END.md`: 3 to 6 journeys, each with "What would make this fail".
5. `.factory/config.json` (gate commands and runtime contract) and
   `.github/workflows/ci.yml`, from the stack preset.

Then run `factory validate` and fix every error it reports in these files. (`factory` is
the toolkit's CLI. If it is not on PATH, run `npm link` once in the toolkit's
`packages/driver`, or call `node <toolkit>/packages/driver/dist/cli.js validate`.) The only
acceptable warnings at this point are about phases and slices, which do not exist yet.

## 5. The mission gate

`MISSION.md` is the constitution the factory can never change, so the owner reads it
before it binds anything. Set `mission: drafted`, list in chat the invariants, the
out-of-scope lines and the open questions with their working defaults, and ask the owner
to read `MISSION.md` and approve it. **STOP and wait.** On approval, record it like any
other gate.

## 6. Hand off

Tell the owner, in a few lines: which files were written, the open questions the factory
will build against with their defaults, and the next steps:

1. Commit the spec: `docs/spec/`, `MISSION.md`, `engineering.md`, `CLAUDE.md`,
   `harness/`, `.factory/config.json`, `.github/workflows/ci.yml`. Offer to do it; commit
   only when they say yes.
2. `/factory-holdouts` writes the hidden acceptance scenarios from this spec.
3. `/factory-plan` turns the spec into phases and slices.

## Rules for the whole skill

- Never write a secret, a password, a connection string or an email address into any
  file. Env var names and where their values live are fine.
- Never read `.factory/holdout/`. The scenarios are for the holdout agents and the owner.
- Never start building: no app code, no dependencies installed. The tracer-bullet slice
  does that.
- The spec documents are protected once approved. Changing one later goes through this
  skill again, which re-opens the gate.
