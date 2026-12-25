// Shared runtime for the factory hooks: reading the event, refusing, finding the
// repository roots and reading `.factory/config.json`.
//
// Hook input (verified against Claude Code 2.1.235): a JSON object on stdin with
// `tool_name`, `tool_input`, `cwd`, `session_id`, `hook_event_name`, and for PostToolUse
// `tool_response`. `agent_type` is present inside a subagent (the subagent's name) and when
// the session was started with `--agent <name>`; it is absent in an ordinary main session.
// Exit 2 blocks a PreToolUse call and shows stderr to the model. Any other non-zero exit,
// a hook that fails to start, or a timeout lets the call through - so every check here
// catches its own errors and refuses (fail closed).
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { factoryWorktrees, findRepoRoot, gitLayout, normalPath, relativeTo, resolvePath, toSlash, within } from "./paths.mjs";

export const HOLDOUT_AGENTS = new Set(["holdout-writer", "holdout-verifier"]);
export const SHELL_TOOLS = new Set(["Bash", "PowerShell"]);
export const WRITE_TOOLS = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);

/** Defaults used when `.factory/config.json` is missing or unreadable (fail closed). */
export const DEFAULT_PROTECTED = [
  "MISSION.md",
  "engineering.md",
  "harness/**",
  ".factory/**",
  ".claude/**",
  ".ignore",
  "docs/spec/**",
  ".github/workflows/**",
];
export const DEFAULT_APPEND_ONLY = ["**/migrations/**"];

export class Refusal extends Error {}

/** Read all of stdin and parse it as a hook event object. Throws on anything else. */
export async function readEvent() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  const text = Buffer.concat(chunks).toString("utf8");
  const event = JSON.parse(text);
  if (event === null || typeof event !== "object" || Array.isArray(event)) throw new Error("hook input is not a JSON object");
  if (typeof event.tool_name !== "string") throw new Error("hook input has no tool_name");
  if (event.tool_input !== undefined && (event.tool_input === null || typeof event.tool_input !== "object")) {
    throw new Error("tool_input is not an object");
  }
  return event;
}

/** Print the refusal for the model and block the call. */
export function block(prefix, reason, hint) {
  process.stderr.write(`${prefix}: ${reason}.${hint ? " " + hint : ""}\n`);
  process.exit(2);
}

/** Every string inside a JSON value. */
export function strings(value) {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(strings);
  if (value && typeof value === "object") return Object.values(value).flatMap(strings);
  return [];
}

/**
 * The repository context for an event: the project root (CLAUDE_PROJECT_DIR, which is the
 * worktree in a driver session), the main checkout, the git common dir, and every root the
 * hooks guard (project, main, and the driver's worktrees under .factory/worktrees/).
 */
export function context(event) {
  const env = process.env;
  const cwdRaw = path.resolve(typeof event.cwd === "string" && event.cwd ? event.cwd : process.cwd());
  const projectRaw = env.CLAUDE_PROJECT_DIR || findRepoRoot(cwdRaw) || cwdRaw;
  const { commonDir, mainRoot } = gitLayout(projectRaw);
  const rootsRaw = [projectRaw, mainRoot, ...factoryWorktrees(mainRoot)];
  const roots = [...new Set(rootsRaw.map((r) => normalPath(r)))];
  return {
    projectRaw,
    project: normalPath(projectRaw),
    main: normalPath(mainRoot),
    mainRaw: mainRoot,
    commonDir,
    cwd: normalPath(cwdRaw),
    roots,
  };
}

/**
 * The most specific root containing `abs` and the path relative to it. Worktrees live
 * under the main checkout's `.factory/worktrees/`, so the longest root wins: a builder's
 * `src/x.ts` is not `.factory/worktrees/S-1.1/src/x.ts` of the main checkout.
 */
export function rootOf(abs, roots) {
  let best = null;
  for (const r of roots) if (within(abs, r) && (best === null || r.length > best.length)) best = r;
  return best === null ? null : { root: best, rel: relativeTo(abs, best) };
}

/** A path for a refusal message: repo-relative (in its original case) when inside a root. */
export function shown(p, ctx) {
  const raw = toSlash(String(p));
  const loc = rootOf(resolvePath(raw, ctx.cwd), ctx.roots);
  if (loc && loc.rel !== "") {
    const tail = raw.slice(-loc.rel.length);
    return tail.toLowerCase() === loc.rel.toLowerCase() ? tail : loc.rel;
  }
  return raw.length > 120 ? "..." + raw.slice(-117) : raw;
}

/** `.factory/config.json` protected and append-only globs, falling back to the defaults. */
export function loadPolicy(projectRaw) {
  try {
    const cfg = JSON.parse(readFileSync(path.join(projectRaw, ".factory", "config.json"), "utf8"));
    const ok = (a) => Array.isArray(a) && a.every((x) => typeof x === "string" && x.length > 0);
    return {
      protectedPaths: ok(cfg.protectedPaths) ? cfg.protectedPaths : DEFAULT_PROTECTED,
      appendOnlyPaths: cfg.appendOnlyPaths === undefined ? [] : ok(cfg.appendOnlyPaths) ? cfg.appendOnlyPaths : DEFAULT_APPEND_ONLY,
      source: ok(cfg.protectedPaths) ? "config" : "defaults (config.protectedPaths unreadable)",
    };
  } catch {
    return { protectedPaths: DEFAULT_PROTECTED, appendOnlyPaths: DEFAULT_APPEND_ONLY, source: "defaults (no readable .factory/config.json)" };
  }
}

/** Run git (argument array, no shell). Throws on failure or timeout. */
export function git(args, cwd, timeout = 10000) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout,
    windowsHide: true,
    maxBuffer: 32 * 1024 * 1024,
  });
}

/** The current branch of the repository at `dir`, '' when detached, null when unknown. */
export function currentBranch(dir) {
  try {
    return git(["symbolic-ref", "--short", "-q", "HEAD"], dir).trim();
  } catch (e) {
    // exit 1 with no output: detached HEAD
    if (e && typeof e === "object" && "status" in e && e.status === 1) return "";
    return null;
  }
}

/** FACTORY_HUMAN=1 in an interactive session; never honoured when the driver started it. */
export function humanSession() {
  return process.env.FACTORY_HUMAN === "1" && !process.env.FACTORY_DRIVER;
}
