# Slice template

Write each slice as `docs/plan/slices/S-<phase>.<n>.md`. The frontmatter is checked by
`factory validate` (schema: `SliceFrontmatter`). Goal, Acceptance criteria and Constraints
are required; the other sections are expected and only warned about when missing. Every
`**AC-n**` needs a `Check:` or `Check (manual):`.

The builder reads this file cold, together with `CLAUDE.md`, `engineering.md`,
`docs/factory/HANDOFF.md` and `docs/factory/LESSONS.md`. Write so that it needs nothing
else, and nothing from this conversation.

```markdown
---
id: S-2.1
phase: 2
depends_on: [S-1.1]
gate_level: full          # fast | full | deep
touches: [app/links/**, lib/links/**, links list, redirect]
files_expected:
  - app/links/page.tsx
  - app/api/links/route.ts
  - lib/links/create.ts
  - lib/links/create.test.ts
  - e2e/shorten.spec.ts
max_changed_lines: 300    # optional; at most the config's limits.maxChangedLines
ui: true
---

# S-2.1 Shorten a link and follow it

## Goal

A teammate pastes a long URL and gets a short link that redirects to it. This is the core
of the product (01-product.md "What a user can do", first line).

## Read first

- `docs/spec/03-design.md` "Contracts" (the `Link` shape and `createLink`)
- `harness/END-TO-END.md` journey 1

## Acceptance criteria

- **AC-1** WHEN a user submits a valid http(s) URL THE SYSTEM SHALL show a short link at
  the top of the list with 0 clicks. Check: e2e/shorten.spec.ts.
- **AC-2** IF the URL is not http(s) or is longer than 2,048 characters THEN THE SYSTEM
  SHALL refuse it and say why next to the field. Check: npm test -- lib/links/create.test.ts.
- **AC-3** WHEN anyone opens a short link THE SYSTEM SHALL redirect to the original URL
  with its path and query string intact. Check: e2e/shorten.spec.ts.
- **AC-4** Everything earlier slices built keeps working. Check: npm test and
  npx playwright test pass.

## Constraints

- Short codes are 7 characters from [A-Za-z0-9] (03-design.md); no custom codes yet.
- No click counting in this slice (S-2.2).

## Decided approach

Server action for the form; `createLink` in `lib/links/create.ts` validates with zod and
retries once on a code collision. Working default for Q-2 (what a duplicate URL does):
create a new short link each time.

## Out of scope

- Click counting (S-2.2), deleting links (S-2.3), custom codes (not in release 1).
```
