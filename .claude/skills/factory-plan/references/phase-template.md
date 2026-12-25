# Phase template

Write each phase as `docs/plan/phase-<N>-<short-name>.md`. The frontmatter is checked by
`factory validate` (schema: `PhaseFrontmatter`); `phase` must match the file name and
`slices` must list every slice file of the phase, in plan order. The body is for people:
the owner reads it at the milestone review.

```markdown
---
phase: 2
title: Links
depends_on: [1]
slices: [S-2.1, S-2.2, S-2.3]
---

# Phase 2: Links

**Goal:** a teammate can shorten a link, share it, see how often it was followed, and
delete it.
**Depends on:** Phase 1 (the tracer bullet: scaffold, runtime contract, first journey).
**Unblocks:** Phase 3 (teams and sharing).
**Milestone demo:** on the preview deploy, shorten a link, follow it from a second
browser, see the count go up, delete it and see the short link stop working.

## Scope

**In scope:** creating, following, counting and deleting links.

**Out of scope:** custom codes, teams, link expiry (later phases or not in release 1).

## Slices

| Slice | Goal | Depends on | Gate level | UI |
|---|---|---|---|---|
| S-2.1 | Shorten a link and follow it | S-1.1 | full | yes |
| S-2.2 | Count clicks | S-2.1 | full | yes |
| S-2.3 | Delete a link | S-2.1 | deep | yes |

## Exit criteria

- [ ] Every slice merged into `phase/2` with its gates, app check and review green.
- [ ] END-TO-END journeys 1 and 2 pass on the phase branch.
- [ ] All holdout scenarios pass, or each failure has a fix slice or an owner decision.

## Mutation targets

- A click is counted twice, or not at all (unit).
- A deleted link still redirects (e2e).
- The count on the list page and the detail page disagree (holdouts).

## Open questions

- **Q-2** What does shortening the same URL twice do? Working default: a new short link
  each time (S-2.1). Decides: owner, at the milestone.
```
