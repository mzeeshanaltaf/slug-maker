#!/usr/bin/env node
// The factory guard: agents never merge, never push main, never force-push, and never
// change the factory's governance or judge (protectedPaths in .factory/config.json).
//
//   node .claude/hooks/guard.mjs pre    (PreToolUse)
//
// Bash and PowerShell commands, always (FACTORY_HUMAN does not lift these):
//   - `gh pr merge`, the GitHub merge API (/pulls/N/merge, mergePullRequest, auto-merge)
//   - `git merge` or `git pull` into main/master, `git rebase` or `git reset --hard` on
//     main/master, moving main with `git branch -f|-D|-M`, `update-ref`, `checkout -B`
//   - `git push` to main/master (by name, HEAD:main, refs/heads/main, or a bare push from
//     main), force pushes (--force, -f, --force-with-lease, +refspec), deletes (--delete,
//     -d, :branch), and --mirror / --all / --prune
//   - starting Claude Code with permission or hook bypasses (--dangerously-skip-permissions,
//     bypassPermissions, --settings, --setting-sources, disableAllHooks)
// Writes to protectedPaths, by Edit / Write / MultiEdit / NotebookEdit or by shell
// (redirections, tee, sed -i, rm, mv, cp, Set-Content, Out-File, Remove-Item, ...):
//   - refused unless FACTORY_HUMAN=1 (an interactive human session; ignored when
//     FACTORY_DRIVER is set). `holdout-writer` may write .factory/holdout/; the
//     `holdout-verifier` may never write there, even with FACTORY_HUMAN.
// appendOnlyPaths (default **/migrations/**): new files may be created; existing ones
// may not be changed or deleted (also lifted by FACTORY_HUMAN).
//
// Fails closed: malformed input or any error is a refusal (exit 2).
import {
  SHELL_TOOLS,
  WRITE_TOOLS,
  block,
  context,
  currentBranch,
  humanSession,
  loadPolicy,
  readEvent,
  rootOf,
  shown,
} from "./lib/hook.mjs";
import { globPrefix, resolvePath, toSlash } from "./lib/paths.mjs";
import { appendOnlyHit, targetHits } from "./lib/policy.mjs";
import { gitParts, walkCommands, writeTargets } from "./lib/shell.mjs";

const PREFIX = "Blocked by the factory guard";
const MERGE_HINT = "Merging and pushing main belong to the factory driver and the owner: commit on your branch and stop.";
const PATH_HINT = "Protected files (MISSION.md, harness/, .factory/, docs/spec/, ...) change only by the owner, in an interactive session started with FACTORY_HUMAN=1.";
const MAIN = /^(refs\/heads\/)?(main|master)$/i;

const short = (s) => (s.length > 90 ? s.slice(0, 87) + "..." : s);
const refuseGit = (reason) => block(PREFIX, reason, MERGE_HINT);
const refusePath = (reason) => block(PREFIX, reason, PATH_HINT);

// ---------------------------------------------------------------------------
// git and gh

function branchAt(dir, what) {
  const b = currentBranch(dir);
  if (b === null) refuseGit(`could not tell which branch \`${short(what)}\` would change`);
  return b;
}

function checkPush(rest, dir, text) {
  const positional = [];
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a === "--force" || a.startsWith("--force-with-lease") || a === "--force-if-includes" || (/^-[46dfnquvo]+$/.test(a) && a.includes("f"))) {
      refuseGit(`\`${short(text)}\` is a force push`);
    }
    if (a === "--delete" || (/^-[46dfnquvo]+$/.test(a) && a.includes("d"))) refuseGit(`\`${short(text)}\` deletes a remote branch`);
    if (["--mirror", "--all", "--branches", "--prune"].includes(a)) refuseGit(`\`${short(text)}\` would push or prune every branch, main included`);
    if (["-o", "--push-option", "--repo", "--receive-pack", "--exec"].includes(a)) {
      i++;
      continue;
    }
    if (/^-[46dfnquv]*o$/.test(a)) {
      i++;
      continue;
    }
    if (!a.startsWith("-")) positional.push(a);
  }
  const refspecs = positional.slice(1);
  if (refspecs.length === 0) {
    const b = branchAt(dir, text);
    if (MAIN.test(b)) refuseGit(`\`${short(text)}\` pushes ${b}`);
    return;
  }
  for (const spec of refspecs) {
    if (spec.startsWith("+")) refuseGit(`\`${short(text)}\` is a force push (${spec})`);
    const colon = spec.indexOf(":");
    if (colon === 0) refuseGit(`\`${short(text)}\` deletes a remote branch (${spec})`);
    let dst = colon > 0 ? spec.slice(colon + 1) : spec;
    if (/^(HEAD|@)$/i.test(dst)) dst = branchAt(dir, text);
    if (MAIN.test(dst)) refuseGit(`\`${short(text)}\` pushes to ${dst}`);
  }
}

function checkGit(cmd) {
  const g = gitParts(cmd.args);
  const dir = g.dir ? resolvePath(g.dir, cmd.cwd) : cmd.cwd;
  const rest = g.rest;
  const text = cmd.words.join(" ");
  if (rest.includes("-h") || rest.includes("--help")) return;
  switch (g.sub) {
    case "push":
      checkPush(rest, dir, text);
      break;
    case "merge":
    case "pull":
      if (rest.some((a) => a === "--abort" || a === "--quit")) return;
      {
        const b = branchAt(dir, text);
        if (MAIN.test(b)) refuseGit(`\`${short(text)}\` would merge into ${b}`);
      }
      break;
    case "rebase":
      if (rest.some((a) => a === "--abort" || a === "--quit")) return;
      {
        const b = branchAt(dir, text);
        if (MAIN.test(b)) refuseGit(`\`${short(text)}\` would rewrite ${b}`);
        // `git rebase <upstream> main` checks out and rewrites main
        if (rest.filter((a) => !a.startsWith("-")).slice(1).some((a) => MAIN.test(a))) refuseGit(`\`${short(text)}\` would rewrite main`);
      }
      break;
    case "reset":
      if (rest.includes("--hard") || rest.includes("--keep") || rest.includes("--merge")) {
        const b = branchAt(dir, text);
        if (MAIN.test(b)) refuseGit(`\`${short(text)}\` would reset ${b}`);
      }
      break;
    case "branch":
      if (rest.some((a) => /^(-[a-zA-Z]*[fDdMmCc][a-zA-Z]*|--force|--delete|--move|--copy)$/.test(a)) && rest.some((a) => MAIN.test(a))) {
        refuseGit(`\`${short(text)}\` would move or delete main`);
      }
      break;
    case "update-ref":
      if (rest.some((a) => /^refs\/heads\/(main|master)$/i.test(a))) refuseGit(`\`${short(text)}\` would move main`);
      break;
    case "checkout":
    case "switch":
      for (let i = 0; i < rest.length - 1; i++) {
        if (["-B", "-C", "--force-create"].includes(rest[i]) && MAIN.test(rest[i + 1])) refuseGit(`\`${short(text)}\` would reset main`);
      }
      break;
    default:
      break;
  }
}

const MERGE_API = /\/pulls\/\d+\/merge\b|mergePullRequest|enablePullRequestAutoMerge|\/merges\b/i;

function checkGh(cmd) {
  const text = toSlash(cmd.words.join(" "));
  if (cmd.program === "gh" && cmd.args[0] === "pr" && cmd.args[1] === "merge") refuseGit(`\`${short(text)}\` merges a pull request`);
  if (MERGE_API.test(text) && ["gh", "curl", "wget", "invoke-webrequest", "iwr", "invoke-restmethod", "irm", "http", "node", "python", "python3"].includes(cmd.program)) {
    refuseGit(`\`${short(text)}\` calls the GitHub merge API`);
  }
}

const BYPASS = /^--dangerously-skip-permissions$|^--allow-dangerously-skip-permissions$|bypassPermissions|^--settings(=|$)|^--setting-sources(=|$)|disableAllHooks/;

function checkClaude(cmd) {
  const isClaude = cmd.program === "claude" || (["npx", "bunx", "pnpx"].includes(cmd.program) && cmd.args.some((a) => /@anthropic-ai\/claude-code/.test(a)));
  if (isClaude && cmd.args.some((a) => BYPASS.test(a))) {
    block(PREFIX, `\`${short(cmd.words.join(" "))}\` would start Claude Code without the factory's permissions or hooks`, "Run nested sessions with the project settings as they are.");
  }
  if (cmd.words.some((w) => /disableAllHooks/.test(w))) block(PREFIX, "`disableAllHooks` would switch the factory's hooks off", "");
}

// ---------------------------------------------------------------------------
// Protected paths

const HOLDOUT_DIR = ".factory/holdout";

function inHoldout(rel) {
  return rel !== null && (rel.toLowerCase() === HOLDOUT_DIR || rel.toLowerCase().startsWith(HOLDOUT_DIR + "/"));
}

/** Decide one write target. Returns a refusal reason or null. */
function judgeTarget(target, ctx, policy, agent, human) {
  const raw = String(target.path);
  const abs = resolvePath(raw, target.cwd);
  const loc = rootOf(abs, ctx.roots);
  const rel = loc ? loc.rel : null;
  if (agent === "holdout-verifier" && inHoldout(rel)) return `the holdout-verifier never changes the scenarios (${shown(raw, ctx)})`;
  if (human) return null;
  if (agent === "holdout-writer" && inHoldout(rel)) return null;
  const hit = targetHits(target, ctx.roots, policy.protectedPaths);
  if (hit) return `${shown(raw, ctx)} is protected (${hit.glob})`;
  const ao = appendOnlyHit(target, ctx.roots, policy.appendOnlyPaths);
  if (ao) return `${shown(raw, ctx)} is append-only (${ao.glob}): add a new file instead of changing or deleting this one`;
  return null;
}

const INLINE = new Set(["node", "python", "python3", "py", "perl", "ruby", "php", "deno", "bun"]);
const WRITE_WORDS = /write|append|unlink|rmSync|rmdir|rename|copy|truncate|delete|remove|open\s*\([^)]*['"][wa+]|Set-Content|Out-File|\[(System\.)?IO\.File\]/i;
const DOTNET_FILE = /\[(System\.)?IO\.(File|Directory|FileInfo|StreamWriter)\]/i;

function protectedLiteral(policy) {
  const prefixes = policy.protectedPaths.map((g) => globPrefix(g)).filter((p) => p !== "");
  if (prefixes.length === 0) return null;
  const alt = prefixes.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  return new RegExp(`(?<![\\w-])(${alt})(?![\\w-])`, "i");
}

function pre(event) {
  const ctx = context(event);
  const tool = event.tool_name;
  const input = event.tool_input ?? {};
  const agent = typeof event.agent_type === "string" ? event.agent_type : "";
  const human = humanSession();

  if (WRITE_TOOLS.has(tool)) {
    const p = input.file_path ?? input.notebook_path;
    if (typeof p !== "string" || p === "") throw new Error(`${tool} call without a path`);
    const policy = loadPolicy(ctx.projectRaw);
    // Edit and MultiEdit always change an existing file; Write and NotebookEdit may create one.
    const reason = judgeTarget({ path: p, kind: "write", cwd: ctx.cwd }, ctx, policy, agent, human);
    if (reason) refusePath(reason);
    return;
  }

  if (!SHELL_TOOLS.has(tool)) return;
  if (typeof input.command !== "string") throw new Error("shell call without a command");
  const dialect = tool === "PowerShell" ? "powershell" : "bash";
  let policy = null;
  let literal;
  // .NET file calls span parentheses the parser splits on, so check the whole text.
  const whole = toSlash(input.command);
  if (!human && DOTNET_FILE.test(whole) && WRITE_WORDS.test(whole)) {
    policy = loadPolicy(ctx.projectRaw);
    literal = protectedLiteral(policy);
    const m = literal ? literal.exec(whole) : null;
    if (m) refusePath(`\`${short(whole)}\` looks like it writes ${m[1]}`);
  }
  for (const cmd of walkCommands(input.command, dialect, ctx.cwd)) {
    if (cmd.program === "git") checkGit(cmd);
    checkGh(cmd);
    checkClaude(cmd);
    const targets = writeTargets(cmd);
    const inline = INLINE.has(cmd.program);
    if (targets.length === 0 && !inline) continue;
    policy ??= loadPolicy(ctx.projectRaw);
    for (const t of targets) {
      const reason = judgeTarget(t, ctx, policy, agent, human);
      if (reason) refusePath(reason);
    }
    if (inline && !human) {
      literal ??= protectedLiteral(policy);
      const text = toSlash(cmd.words.join(" "));
      if (literal && literal.test(text) && WRITE_WORDS.test(text)) {
        const m = literal.exec(text);
        const holdoutOk = agent === "holdout-writer" && m && /\.factory\/holdout/i.test(text) && !/MISSION|engineering|harness|docs\/spec|\.claude|workflows|config\.json/i.test(text);
        if (!holdoutOk) refusePath(`\`${short(text)}\` looks like it writes ${m ? m[1] : "a protected file"}`);
      }
    }
  }
}

async function main() {
  let event;
  try {
    event = await readEvent();
  } catch (e) {
    block(PREFIX, `the guard could not read this call (${e instanceof Error ? e.message : String(e)})`, "");
  }
  try {
    pre(event);
  } catch (e) {
    block(PREFIX, `the guard could not check this call (${e instanceof Error ? e.message : String(e)})`, "");
  }
  process.exit(0);
}

main();
