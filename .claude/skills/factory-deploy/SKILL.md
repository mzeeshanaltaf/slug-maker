---
name: factory-deploy
description: One-off setup of where the factory deploys this app - a preview app and a production app on the owner's Coolify, with their domains, databases and env vars - confirmed step by step by the owner and written into .factory/config.json by `factory deploy setup`. Use when the owner says "/factory-deploy", "set up the deploy", "connect Coolify", or a milestone report says the preview is not set up. Interactive only - not inside `claude -p` or the factory driver, and not for deploying (the driver deploys the preview at each milestone, and production after `factory approve final`).
---

# Set up the deploy

The factory deploys to two Coolify apps: one **preview**, reused for every phase, and one
**production**. You set them up once with the owner. Everything here touches a live
server that hosts other apps, so **nothing is created or changed without the owner's yes
to that exact thing**.

## 0. Check that a person is here

```
node .claude/skills/factory-spec/scripts/check-interactive.mjs
```

Exit 1: stop and print its message. Exit 3: tell the owner to restart with
`FACTORY_HUMAN=1` and stop. Exit 0: continue.

## 1. Check what is needed

- The repo has a GitHub `origin`, and `main` is pushed.
- The app keeps the runtime contract (`runtime` in `.factory/config.json`): the build-id
  path returns the `BUILD_ID` env var **read when the request comes in**, not a value
  baked in at build time or cached by a static route.
- The app listens on `0.0.0.0` and the `PORT` it is given: one that listens on
  `127.0.0.1` builds fine and never becomes healthy in a container.
- The journeys can run against a deployed app: with `BASE_URL` set, the Playwright config
  uses it as `baseURL`, starts no `webServer`, and takes screenshots (`screenshot: "on"`).
- `COOLIFY_API_URL` and `COOLIFY_API_TOKEN` are set in this session's environment. Check
  without printing them:

  ```
  node -e "for (const k of ['COOLIFY_API_URL','COOLIFY_API_TOKEN']) console.log(k, process.env[k] ? 'set' : 'missing')"
  ```

  If one is missing, stop. The owner creates a token in Coolify (Keys & Tokens, with
  `read`, `write` and `deploy`), sets both variables in their own environment, and starts
  the session again. They need the same two wherever `factory run` runs. **Never ask for
  the token in the chat, and never print it or write it to a file.**

If the app itself falls short, stop and say what is missing: it is a fix slice, not
something to patch here.

## 2. Agree the plan with the owner

Read `docs/spec/04-stack.md` (env var names, deploy section). If the machine has an
`add-app-to-coolify` skill, load it for how this server works (project and server ids,
how an app reaches the database, domains and certificates) and follow the owner's own
notes on the server. Take two things differently from it:

- **No deploy on push**: skip its GitHub Actions step. A push to `main` must never reach
  production without `factory approve final`.
- **Create and link the apps with `factory deploy setup`** (step 3), not with your own API
  calls. Coolify's answers can contain env values, and the command never shows them.

Show the owner one table and wait for their yes:

| | Preview | Production |
|---|---|---|
| App name | `<repo>-preview` | `<repo>` |
| Domain | | |
| Database | its own, never production's | |
| Env vars (names only) | | |

The preview's database is separate because every milestone's journeys write to it. Reach
a database over the server's internal network; never publish or open a database port.

## 3. Create or link each app

For each target, after the owner's yes to it:

```
factory deploy setup preview --domain <domain> --project <uuid> --server <uuid> [--build-pack dockerfile] [--port 3000] [--github-app <uuid>] --yes
factory deploy setup prod    --domain <domain> --app <uuid of an existing app> --yes
```

`--app` links an app that exists already; without it the app is created. `--github-app` is
for a private repository. The command checks that the app builds this repository, turns its
deploy-on-push off, and writes the `deploy` block of `.factory/config.json`. It deploys
nothing. Leave out `--yes` only when the owner runs it in their own terminal.

## 4. Domains and env vars

- **DNS** for each domain points at the server. A new subdomain is a new record. Changing
  a record that serves something today is a separate question to the owner.
- **Env vars** go into Coolify by the owner's hand: give them the names, which app each is
  for, and which must also be there at build time (`NEXT_PUBLIC_*`, and whatever the build
  reads). Do not take values through the chat. The factory sets `BUILD_ID` and
  `FACTORY_RUNTIME_CANDIDATE` itself at every deploy.
- **The smoke command** is `deploy.smoke`, by default all the Playwright journeys. They run
  against production too. If some of them write data that must not be there, agree a
  `deploy.prodSmoke` with the owner (for example
  `["npx", "playwright", "test", "--grep", "@prod", "--output", "{evidence}"]`).

## 5. Try the preview

Ask the owner whether to deploy the preview now. If yes, and a phase is in progress:
`factory deploy preview --phase <n>`. It pushes `phase/<n>`, deploys it, and checks the
commit, health, the build id and the journeys. Otherwise the next milestone is the first
try. Never run `factory deploy prod` or `factory approve final`: those are the owner's.

Finish with what now exists (names, domains), what the owner still has to do (DNS, env
vars), and a reminder to commit `.factory/config.json`.
