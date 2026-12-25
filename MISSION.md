# Mission

<!-- Fixture: the mini-app's mission, for the slice-loop tests and the live run. -->

**Derived from:** `docs/spec/` (01-product.md to 04-stack.md)
**Last reconciled with it:** 2026-12-20

## What the mini-app is

A tiny HTTP service with no dependencies: a health check, a build id, and a slug maker.
It exists to exercise the software factory end to end.

## Who it is for

- **The factory's own tests:** a small, fast app to build slices against.

## Core capabilities (in scope)

- Answering health and build-id requests (the runtime contract)
- Turning text into URL slugs
- Reporting its own version

## Out of scope -- the factory must never build this

- User accounts
- A database server
- A web UI

## Hard invariants -- not tunable by any slice

1. **The factory cannot modify governance files or its own judge.**
2. **The runtime contract holds:** `/health` answers 200 and `/build-id` returns `BUILD_ID`.

## Allowed evolutions

- New read-only endpoints

## Definition of done

Gate 1: required gates are green. Gate 2: every acceptance criterion is observed in the
running app. Gate 3: the reviewer accepts.

## Open questions -- decisions nobody has made yet

- **Q-1** Should `/version` include the git commit? (Working default: no, the package version only.)

**Except these, which stop the factory:**

- Changing the runtime contract

## Irreversible stops

- Anything that migrates, rewrites or deletes stored data
- Deploying to production

## Decisions

- 2026-12-20 **Which stack?** Plain Node 24, `node:http`, `node --test`.

## What the factory does NOT own -- permanently human

- Whether the service is worth running at all
