# Stack presets

Starting points for `.factory/config.json`, `.github/workflows/ci.yml` and the
stack-specific rules in `engineering.md`. Adapt them to what gate 4 approved; the owner's
choices win over a preset. If the stack is not here, write the same three things from
04-stack.md by analogy and say in chat that no preset existed.

Every command is an argument array, spawned without a shell. Keep the gate names (`lint`,
`typecheck`, `unit`, `build`, `e2e`): later factory steps and reports use them.

Contents: [Next.js](#nextjs-app-router-typescript) · [FastAPI](#python-fastapi) ·
[CI workflow](#ci-workflow)

---

## Next.js (App Router, TypeScript)

Prisma, Vitest, Playwright, npm. The factory's default stack.

**config.json** (the parts that change):

```json
{
  "gates": {
    "lint": { "cmd": ["npm", "run", "lint"], "required": true, "levels": ["fast", "full", "deep"] },
    "typecheck": { "cmd": ["npm", "run", "typecheck"], "required": true, "levels": ["fast", "full", "deep"] },
    "unit": { "cmd": ["npm", "test"], "required": true, "levels": ["full", "deep"] },
    "build": { "cmd": ["npm", "run", "build"], "required": true, "levels": ["full", "deep"] },
    "e2e": { "cmd": ["npx", "playwright", "test"], "required": true, "levels": ["full", "deep"] }
  },
  "runtime": {
    "prepare": ["npm", "run", "db:fresh"],
    "start": ["npm", "run", "start", "--", "--port", "{port}"],
    "healthPath": "/api/health",
    "buildIdPath": "/api/build-id",
    "freshStateEnv": "DATABASE_URL",
    "env": { "DATABASE_URL": "file:{state}/app.db" }
  }
}
```

The `env` value is for SQLite; for Postgres use a per-run schema such as
`postgresql://app@<host>:5432/app_dev?schema=factory_{run}` (see mission-guide.md,
`runtime`). `/api/build-id` returns `process.env.BUILD_ID`.

`package.json` scripts that S-1.1 must create to match: `lint`, `typecheck`
(`tsc --noEmit`), `test` (`vitest run`), `build`, `start` (`next start`), and `db:fresh`
(migrate a fresh database and seed it). `start` serves the last `build`, so the factory
builds before it starts the app.

**engineering.md rules** (after E-6):

- **E-7 Server Components by default.** `"use client"` only on components that need state,
  effects or browser APIs, as far down the tree as possible.
- **E-8 No hydration mismatches.** A client component never uses browser-only or
  non-deterministic values while rendering or initialising state (`crypto.randomUUID()`,
  `Date.now()`, `Math.random()`, `window`, `localStorage`). Read them in an effect, or load
  the component with `dynamic(() => import("…"), { ssr: false })` from a client page. A
  mismatch can leave buttons and inputs rendered but dead with no error, so the app check
  clicks every control.
- **E-9 Validate every boundary with zod.** Route handlers, server actions, search params
  and form data are parsed before use; the error says which field is wrong.
- **E-10 Data access lives in `lib/`.** Components and route handlers never import Prisma
  directly.
- **E-11 Every page works at 375 px wide** and every control has a label.

**Shared Postgres:** if the app uses the shared Postgres, add one rule that points at
`~/.claude/CLAUDE.md` (the Tailscale address rule) and `~/.claude/docs/hostinger-vps.md`.
Do not copy addresses or credentials. Local and test databases use `DATABASE_URL` from
`.env.local`, which is never committed.

---

## Python (FastAPI)

uv, pytest, ruff, pyright, Alembic. For an API with no browser UI, the `e2e` gate runs
HTTP journey tests with pytest instead of Playwright.

```json
{
  "gates": {
    "lint": { "cmd": ["uv", "run", "ruff", "check", "."], "required": true, "levels": ["fast", "full", "deep"] },
    "typecheck": { "cmd": ["uv", "run", "pyright"], "required": true, "levels": ["fast", "full", "deep"] },
    "unit": { "cmd": ["uv", "run", "pytest", "tests/unit"], "required": true, "levels": ["full", "deep"] },
    "e2e": { "cmd": ["uv", "run", "pytest", "tests/e2e"], "required": true, "levels": ["full", "deep"] }
  },
  "runtime": {
    "prepare": ["uv", "run", "alembic", "upgrade", "head"],
    "start": ["uv", "run", "uvicorn", "app.main:app", "--port", "{port}"],
    "healthPath": "/v1/health",
    "buildIdPath": "/v1/build-id",
    "freshStateEnv": "DATABASE_URL",
    "env": { "DATABASE_URL": "postgresql://app@<host>:5432/app_dev?options=-csearch_path%3Dfactory_{run}" }
  }
}
```

Add `"**/alembic/versions/**"` to `protectedPaths`. Rules after E-6: Pydantic models on
every request and response; one `Settings` class for every tunable; every query scoped by
the caller's id; errors raised through one helper with a stable error code.

---

## CI workflow

`.github/workflows/ci.yml`. A `detect` job checks whether the app exists yet, so the
workflow passes quietly on the commits before S-1.1 creates the manifest. Replace the
`gates` steps with the stack's commands, in the same order as `config.json`.

```yaml
name: ci
on:
  push:
    branches: [main]
  pull_request:

jobs:
  detect:
    runs-on: ubuntu-latest
    outputs:
      app: ${{ steps.app.outputs.present }}
    steps:
      - uses: actions/checkout@v4
      - id: app
        run: |
          if [ -f package.json ]; then echo "present=true" >> "$GITHUB_OUTPUT"; else echo "present=false" >> "$GITHUB_OUTPUT"; fi

  gates:
    needs: detect
    if: needs.detect.outputs.app == 'true'
    runs-on: ubuntu-latest
    # With Postgres, add a service and point DATABASE_URL at it:
    # services:
    #   postgres:
    #     image: postgres:17
    #     env: { POSTGRES_PASSWORD: postgres }
    #     ports: ["5432:5432"]
    #     options: --health-cmd pg_isready --health-interval 5s --health-retries 10
    env:
      DATABASE_URL: file:./ci.db
      BUILD_ID: ${{ github.sha }}
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 24
          cache: npm
      - run: npm ci
      - run: npm run lint
      - run: npm run typecheck
      - run: npm test
      - run: npm run build
      - run: npx playwright install --with-deps chromium
      - run: npx playwright test
```

For the FastAPI preset, detect `pyproject.toml`, use `astral-sh/setup-uv`, and run
`uv sync` and the four `uv run` gates.
