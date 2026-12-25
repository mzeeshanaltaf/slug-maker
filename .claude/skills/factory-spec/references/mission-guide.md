# Writing the files the factory runs on

After gate 4 is approved, `/factory-spec` writes five files from the spec. Every builder,
checker and reviewer reads them, so each line costs attention on every slice: be exact
and brief. None of them may contradict the spec; where the spec is silent, ask rather
than invent.

Contents: [MISSION.md](#missionmd) · [engineering.md](#engineeringmd) ·
[CLAUDE.md](#claudemd) · [harness/END-TO-END.md](#harnessend-to-endmd) ·
[.factory/config.json and CI](#factoryconfigjson-and-ci)

---

## MISSION.md

The constitution. The factory reads it before every step and can never edit it. Fill the
template that `factory init` installed: keep every `##` heading (the driver finds
sections by them) and replace every `[TODO: …]`. `factory validate` warns while a
placeholder remains and errors on a missing section or an open question without a
working default.

| Section | Comes from | How to write it |
|---|---|---|
| Derived from / Last reconciled | | `docs/spec/` and today's date |
| What it is | 01 problem + announcement | Two or three sentences a stranger understands, then the assumptions that bound release 1 (one tenant? accounts? one deployment?). |
| Who it is for | 01 users | One line each. |
| Core capabilities | 01 "what a user can do" | Grouped areas, one line each. The factory may build only inside these. |
| Out of scope | 01 "not doing", the **never** lines | Rejected forever. Aim for five or more. "Not in release 1" items do **not** go here; they stay in the spec's release plan. |
| Hard invariants | 01 rules, 02 irreversible choices | Keep invariant 1 (governance and judge) as written. Add the product properties no slice may break ("The server decides every price"). Each must be testable by someone outside the code. |
| Allowed evolutions | 02, 04 | Changes that are welcome so reviewers do not reject them as drift. |
| Definition of done | 03 test strategy | Gate 1 stays as written. Gate 2 says what "a first-time user can use it" means here (phone width, labelled controls, refusals explained). Gate 3 points at harness/END-TO-END.md. |
| Open questions | every unanswered Q-n | `- **Q-1** Question? (Working default: answer.)` The factory builds against the default and lists it in the milestone report; nothing stops for it. |
| Irreversible stops | template | Keep the four lines. Add any app-specific one the owner names. |
| Decisions | every answered question, plus the stack | `- 2026-12-13 **Question?** Answer, and why.` A decision is asked once. |
| Permanently human | 01, owner | Feel, look, understandable, plus this product's judgment calls. |

Answers given during the interview become **Decisions** with today's date. A question the
owner chose not to answer becomes an **Open question** with the default you suggested.

---

## engineering.md

The conventions reviewers cite by id when they reject a change. Fill the installed
template:

- **Stack** and **Commands** from 04, matching `.factory/config.json` exactly.
- **Rules:** keep E-1 to E-6. Add E-7 onwards from 04's conventions and the stack preset
  in `stack-presets.md`. Every rule must be checkable by reading a diff; "write clean
  code" is not a rule.
- **Project layout** from 03's file layout.
- **Runtime contract** from 03.
- **Global rules:** reference them, do not copy them. For Next.js, add the hydration rule
  as its own E-n (the preset has the text). For a shared Postgres or the VPS, add one line
  pointing at `~/.claude/CLAUDE.md` and `~/.claude/docs/hostinger-vps.md`; never write a
  host, port, user or password into this file.

---

## CLAUDE.md

Every session in the app repo loads it. Start from `.factory/templates/CLAUDE.md.tmpl`:

- If `CLAUDE.md` is still the seeded template (it has `[TODO: …]` lines), fill in the
  project name, the one-paragraph description and the real commands from 04.
- If the app already had its own `CLAUDE.md`, leave its content alone and add the
  template's `## Factory rules` section if it is missing (`factory init` warns about
  this).
- Keep `## Factory rules` exactly as the template has it: the hooks and reviewers assume
  that wording.
- Keep it short. Conventions go in engineering.md, product in MISSION.md.

---

## harness/END-TO-END.md

Three to six journeys a real user takes, written from the spec, not from any code:

```markdown
## A teammate shortens a link and a colleague follows it

1. Open the home page on a fresh install. The page shows an empty list and a field for a
   long URL.
2. Paste https://example.com/a/very/long/path and press Shorten. A short link appears at
   the top of the list with 0 clicks.
3. Open the short link in a new browser. It lands on https://example.com/a/very/long/path.
4. Reload the home page. The link shows 1 click.
5. Restart the app and reload. The link and its count are still there.

**What would make this fail:** the redirect losing the path or query string; clicks not
counted, or counted twice on a reload; links lost on restart.
```

- Steps go through the public surface only (pages, forms, the documented API), each with
  exactly what the user sees.
- Include a restart or reload wherever persistence matters.
- "What would make this fail" names the regressions the journey exists to catch. If you
  cannot name one, the journey checks nothing; drop it.
- The first journey is the one slice S-1.1 automates with Playwright, so make it the
  shortest path through the core of the product.

---

## .factory/config.json and CI

Start from the installed file and change only what the stack needs (see
`stack-presets.md`):

- `gates`: one entry per command in 04, as argument arrays (`["npm", "run", "lint"]`,
  never a shell string). `required: true` for every gate a slice must pass; `levels`
  says at which gate levels it runs (`fast` for lint and typecheck, `full` and `deep`
  for everything).
- `runtime`: `start` with `{port}`, `prepare` for fresh state, `healthPath`,
  `buildIdPath`, `freshStateEnv` from 03's runtime contract. Give `freshStateEnv` a value
  in `runtime.env` built from the placeholders the factory fills per start: `{state}` (a
  fresh temp folder) or `{run}` (a unique id such as `r3f9a0c12be47`, safe in a database
  or schema name). SQLite: `"DATABASE_URL": "file:{state}/app.db"`. Postgres: a throwaway
  schema or database on the dev server, e.g.
  `"DATABASE_URL": "postgresql://app@localhost:5432/app_dev?schema=factory_{run}"`, with
  the real host from 04 (no password in the config: it comes from `PGPASSWORD` in the
  owner's env or from `.pgpass`).
  Without a `runtime.env` value the variable is set to the bare folder path. The build-id
  route returns `process.env.BUILD_ID`, which the factory sets.
- `testGlobs`: keep the defaults unless the stack keeps tests elsewhere; `factory prove`
  treats every changed file outside them as the fix.
- `protectedPaths`: keep every default.
- `appendOnlyPaths`: builders may add files here but never change existing ones. Add the
  stack's migration folder if it is not already matched by `**/migrations/**` (Alembic
  uses `**/alembic/versions/**`).
- Leave `models` and `limits` at their defaults unless the owner asks.
- `deploy`: leave it as installed. `/factory-deploy` adds the apps and domains, any time
  before the milestone whose preview the owner wants to see.

Also write `.github/workflows/ci.yml` from the preset. It runs the same gates on every
push and pull request, and skips itself until the app's manifest exists (S-1.1 creates
it), so the first commits are not red. CI workflows are protected, so a builder can
never write or change them: this is the only time the factory writes it.
