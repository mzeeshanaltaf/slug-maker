# Engineering conventions

## Stack

Node 24, ES modules (`.mjs`), `node:http` for the server, `node:test` and
`node:assert/strict` for tests. No npm dependencies.

## Commands

| Purpose | Command |
|---|---|
| Lint | `npm run lint` |
| Unit tests | `npm test` |
| Build | `node scripts/build.mjs` |
| Start (runtime contract) | `node server.mjs --port {port}` |

These match the `gates` and `runtime` blocks in `.factory/config.json`.

## Rules

- **E-1 Tests prove the change.** Every behaviour change comes with a test that fails
  without it.
- **E-2 Existing tests are not loosened.** Never delete or weaken an assertion.
- **E-3 One slice, one purpose.** No drive-by refactors, renames or new dependencies.
- **E-4 Logic lives in `src/`.** `server.mjs` only routes: each route calls a function from
  a module in `src/`, and the tests in `test/` import those modules directly.
- **E-5 JSON responses** set `content-type: application/json` and send `JSON.stringify` of
  an object.

## Project layout

- `server.mjs`: the routes.
- `src/*.mjs`: the logic, one module per concern.
- `test/*.test.mjs`: `node:test` files, found by `node --test`.
- `scripts/`: lint, build and prepare stand-ins.

## Runtime contract

The app can be started on any port, with fresh state, and reports its health and build:

- Start: `node server.mjs --port {port}`
- Health: `GET /health` returns 200 when ready
- Build identity: `GET /build-id` returns the `BUILD_ID` the factory set
- Fresh state: `MINI_DB` points at a fresh file written by `npm run db:fresh`
