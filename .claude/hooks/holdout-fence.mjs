#!/usr/bin/env node
// The holdout fence: only the holdout subagents may see .factory/holdout/, and nobody may
// change the fence itself through Claude Code.
//
//   node .claude/hooks/holdout-fence.mjs pre    (PreToolUse)
//   node .claude/hooks/holdout-fence.mjs post   (PostToolUse)
//
// pre, for every agent except `holdout-writer` and `holdout-verifier` (by `agent_type`):
// refuses with exit 2 any call that would show a scenario or judge:
//   - Read / Edit / Write / NotebookEdit of a path in a .factory/holdout/ folder, a
//     HOLDOUT.md, or ~/.factory/holdout-tools/; a script written with the folder in it;
//   - Glob / Grep whose path or pattern reaches into .factory (the tools skip the
//     holdout folder through .ignore otherwise);
//   - shell commands that name the folder, glob into it, search recursively over it
//     (grep -r, rg --no-ignore, git grep, Get-ChildItem -Recurse, find -exec, listings
//     piped to a reader), copy or archive it, or `git diff` / `log -p` / `show` /
//     `format-patch` whose files (asked again with --name-only) include it;
//   - an Agent / Task prompt that names the folder (unless it dispatches a holdout agent).
// For everyone, including FACTORY_HUMAN sessions and the holdout agents, it refuses
// writes to the fence: .claude/hooks/**, .claude/settings*.json, .ignore, and the user's
// ~/.claude/settings*.json. Those change by hand only.
//
// post: scans the tool's output for scenario text (titles, Expect lines and other long
// lines of every HOLDOUT.md) and appends a hit to <git common dir>/holdout-exposures.jsonl
// as ids and hashes only, so a leak the pre checks missed is counted, not invisible.
//
// pre fails closed: malformed input or any error is a refusal (exit 2). post never blocks.
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import {
  HOLDOUT_AGENTS,
  SHELL_TOOLS,
  WRITE_TOOLS,
  block,
  context,
  git,
  readEvent,
  rootOf,
  shown,
  strings,
} from "./lib/hook.mjs";
import {
  globReaches,
  hasGlob,
  normalPath,
  relativeTo,
  resolvePath,
  segmentMatches,
  splitGlob,
  toSlash,
  within,
} from "./lib/paths.mjs";
import { targetHits } from "./lib/policy.mjs";
import { gitParts, psArgs, psHasSwitch, psParam, walkCommands, writeTargets } from "./lib/shell.mjs";

const PREFIX = "Blocked by the holdout fence";
const HINT =
  "The holdout scenarios are for the holdout-verifier and holdout-writer subagents only; scope reads, searches and diffs to source folders (or exclude .factory).";
const FENCE_HINT = "The factory's hooks, settings and .ignore change by hand only, outside Claude Code.";

/** Names the folder, a HOLDOUT.md or the verifier's tools, or globs straight into .factory. */
const NAMED = /\.factory\/+(?:holdout(?![\w-])|[*?[{])|(?<![\w-])holdout\.md\b|holdout-tools/i;
const FENCE_GLOBS = [".claude/hooks/**", ".claude/settings.json", ".claude/settings.local.json", ".ignore"];
const ACCESS_TOOLS = new Set(["Bash", "PowerShell", "Read", "Grep", "Glob", "Edit", "Write", "MultiEdit", "NotebookEdit", "NotebookRead", "Agent", "Task"]);
const SCRIPT_EXT = /\.(m?[jt]sx?|c[jt]s|py|sh|bash|ps1|psm1|bat|cmd|rb|pl|php)$/i;

const refuse = (reason) => block(PREFIX, reason, HINT);
const refuseFence = (reason) => block(PREFIX, reason, FENCE_HINT);
const short = (s) => (s.length > 90 ? s.slice(0, 87) + "..." : s);

// ---------------------------------------------------------------------------
// Where the holdouts are

function holdoutDirs(ctx) {
  return ctx.roots.map((r) => `${r}/${normalPath(".factory/holdout")}`);
}
const toolsDir = () => normalPath(path.join(homedir(), ".factory", "holdout-tools"));
const HOLDOUT_SEGMENT = /(^|\/)\.factory\/holdout(\/|$)/i;

/** A path inside some holdout folder (any checkout or copy), a HOLDOUT.md, or the tools. */
function isHoldoutPath(abs) {
  return HOLDOUT_SEGMENT.test(abs) || /(^|\/)holdout\.md$/i.test(abs) || within(abs, toolsDir());
}

/** A folder that contains a holdout folder (a recursive scope over it). */
function coversHoldout(abs, ctx) {
  return [...holdoutDirs(ctx), toolsDir()].some((h) => within(h, abs)) || isHoldoutPath(abs);
}

/** A wildcard path whose pattern can match a holdout folder or something inside it. */
function globReachesHoldout(word, cwd, ctx) {
  const { dir, rest } = splitGlob(word);
  const D = resolvePath(dir === "" ? "." : dir, cwd);
  if (isHoldoutPath(D)) return true;
  return [...holdoutDirs(ctx), toolsDir()].some((h) => {
    const rel = relativeTo(h, D);
    return rel !== null && (rel === "" || globReaches(rest, rel));
  });
}

/** A literal or wildcard path argument that points into a holdout folder. */
function pathHitsHoldout(word, cwd, ctx) {
  const values = [word];
  const eq = word.indexOf("=");
  if (word.startsWith("-") && eq > 0) values.push(word.slice(eq + 1));
  return values.some((v) => (hasGlob(v) ? globReachesHoldout(v, cwd, ctx) : isHoldoutPath(resolvePath(v, cwd))));
}

// ---------------------------------------------------------------------------
// The fence's own files (everyone)

function isFencePath(abs, ctx) {
  const loc = rootOf(abs, ctx.roots);
  if (loc && loc.rel !== "" && targetHits({ path: abs, kind: "write", cwd: ctx.cwd }, ctx.roots, FENCE_GLOBS)) return true;
  const userClaude = normalPath(path.join(homedir(), ".claude"));
  return within(abs, userClaude) && /^settings(\.local)?\.json$/i.test(path.posix.basename(abs));
}

function shellFenceWrite(target, ctx) {
  if (targetHits(target, ctx.roots, FENCE_GLOBS)) return true;
  if (hasGlob(target.path)) return false;
  return isFencePath(resolvePath(target.path, target.cwd), ctx);
}

/** Interpreters whose inline code could write anything; checked by keyword. */
const INLINE = new Set(["node", "python", "python3", "py", "perl", "ruby", "php", "deno", "bun"]);
const FENCE_TEXT = /\.claude\/+(hooks|settings(\.local)?\.json)|(?<![\w.])\.ignore\b|disableAllHooks/i;
const WRITE_WORDS = /write|append|unlink|rmSync|rmdir|rename|copy|truncate|delete|remove|open\s*\([^)]*['"][wa+]|Set-Content|Out-File|\[(System\.)?IO\.File\]/i;
const DOTNET_FILE = /\[(System\.)?IO\.(File|Directory|FileInfo|StreamWriter)\]/i;

function checkFenceWrites(event, ctx) {
  const tool = event.tool_name;
  const input = event.tool_input ?? {};
  if (WRITE_TOOLS.has(tool)) {
    for (const key of ["file_path", "notebook_path"]) {
      const p = input[key];
      if (typeof p === "string" && p && isFencePath(resolvePath(p, ctx.cwd), ctx)) refuseFence(`${tool} of ${shown(p, ctx)} would change the fence`);
    }
    return;
  }
  if (!SHELL_TOOLS.has(tool) || typeof input.command !== "string") return;
  const dialect = tool === "PowerShell" ? "powershell" : "bash";
  // .NET file calls span parentheses the parser splits on, so check the whole text.
  const whole = toSlash(input.command);
  if (DOTNET_FILE.test(whole) && FENCE_TEXT.test(whole) && WRITE_WORDS.test(whole)) refuseFence(`\`${short(whole)}\` looks like it writes a fence file`);
  for (const cmd of walkCommands(input.command, dialect, ctx.cwd)) {
    for (const t of writeTargets(cmd)) if (shellFenceWrite(t, ctx)) refuseFence(`\`${short(t.path)}\` would change the fence`);
    const text = toSlash(cmd.words.join(" "));
    if (INLINE.has(cmd.program) && FENCE_TEXT.test(text) && WRITE_WORDS.test(text)) {
      refuseFence(`\`${short(text)}\` looks like it writes a fence file`);
    }
  }
}

// ---------------------------------------------------------------------------
// Shell

const GIT_NAMING_OK = new Set(["add", "commit", "status", "ls-files", "check-ignore", "log", "whatchanged", "diff", "stage", "restore", "reset"]);
const NO_PATCH = new Set(["--stat", "--name-only", "--name-status", "--numstat", "--shortstat", "--summary", "-s", "--no-patch", "--quiet", "--exit-code", "--raw", "--dirstat", "--compact-summary"]);
const PATCH = /^(-p|--patch|-u|-U\d*|--unified(=\d+)?|--full-diff|-m|--cc|-c|--patch-with-stat|--patch-with-raw|--diff-merges=.*)$/;
const PROBE_DROP = /^(-p|--patch|-u|-U\d*|--unified(=.*)?|--stat(=.*)?|--color(=.*)?|--no-color|--format(=.*)?|--pretty(=.*)?|--oneline|--graph|-w|--word-diff(=.*)?|--word-diff-regex=.*|--color-words(=.*)?|--patch-with-stat|--patch-with-raw|--name-status|--numstat|--shortstat|--summary|--raw|--compact-summary|--dirstat(=.*)?|--output=.*|--ext-diff|--textconv)$/;
const GREP_VALUE_OPTS = new Set(["-e", "-f", "-A", "-B", "-C", "-m", "-d", "-D", "--context", "--max-count", "--include", "--exclude", "--exclude-dir", "--regexp", "--file", "--label", "--color", "--colour"]);
const RG_VALUE_OPTS = new Set(["-e", "-f", "-g", "--glob", "--iglob", "-t", "--type", "-T", "--type-not", "-m", "--max-count", "-A", "-B", "-C", "--context", "-j", "--threads", "-M", "--max-columns", "-r", "--replace", "--pre", "--pre-glob", "--sort", "--sortr", "-E", "--encoding", "--ignore-file", "--max-depth", "--maxdepth", "-d", "--type-add", "--path-separator", "--regexp", "--file"]);
const READERS = new Set(["xargs", "parallel", "while", "for", "foreach-object", "%", "foreach", "get-content", "gc", "cat", "type", "select-string", "sls", "bash", "sh", "node", "python", "python3", "py", "perl", "ruby", "tar", "zip", "7z", "cpio", "copy-item", "cpi", "cp", "compress-archive", "head", "tail", "less", "more", "strings", "base64", "xxd", "od", "awk", "sed", "rsync"]);

/** The search excludes .factory (or the holdout folder) explicitly. */
function excludesFactory(words) {
  const text = toSlash(words.join(" "));
  return /(--exclude-dir[= ]\S*(\.factory|holdout|\.\*))|(:\(exclude\)|:!|:\^)\S*\.factory|(-g|--glob|--iglob)[= ]['"]?!\S*\.factory/i.test(text);
}

function grepScope(args) {
  let recursive = false;
  let patternGiven = false;
  const positional = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--") {
      positional.push(...args.slice(i + 1));
      break;
    }
    if (a.startsWith("--")) {
      const name = a.split("=")[0];
      if (name === "--recursive" || name === "--dereference-recursive" || a === "--directories=recurse") recursive = true;
      if (name === "--regexp" || name === "--file") patternGiven = true;
      if (GREP_VALUE_OPTS.has(a)) {
        if (a === "--directories" && args[i + 1] === "recurse") recursive = true;
        i++;
      }
    } else if (a.startsWith("-") && a.length > 1) {
      const letters = a.slice(1);
      if (/[rR]/.test(letters)) recursive = true;
      if (/[ef]/.test(letters)) patternGiven = true;
      if (a === "-d" && args[i + 1] === "recurse") recursive = true;
      if (GREP_VALUE_OPTS.has(a) || /[efABCmdD]$/.test(letters)) i++;
    } else positional.push(a);
  }
  return { recursive, paths: patternGiven ? positional : positional.slice(1) };
}

function rgScope(args) {
  let noIgnore = false;
  let files = false;
  let patternGiven = false;
  const positional = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--") {
      positional.push(...args.slice(i + 1));
      break;
    }
    if (/^-u+$/.test(a) || /^--no-ignore(-dot|-files|-parent)?$/.test(a) || a === "--unrestricted") noIgnore = true;
    else if (a === "--files") files = true;
    else if (a === "-e" || a === "--regexp" || a === "-f" || a === "--file" || a.startsWith("--regexp=") || a.startsWith("--file=")) {
      patternGiven = true;
      if (!a.includes("=")) i++;
    } else if (a.startsWith("-")) {
      if (RG_VALUE_OPTS.has(a)) i++;
    } else positional.push(a);
  }
  return { noIgnore, files, paths: patternGiven || files ? positional : positional.slice(1) };
}

const scopes = (paths, cwd) => (paths.length > 0 ? paths : ["."]).map((p) => resolvePath(hasGlob(p) ? splitGlob(p).dir || "." : p, cwd));

/**
 * The pathspecs of a `git ls-files`, as folders its listing stays inside. Empty (the whole
 * tree) for magic pathspecs, which can point anywhere, and for options that take a value.
 */
function lsFilesSpecs(rest) {
  const cut = rest.indexOf("--");
  const before = cut === -1 ? rest : rest.slice(0, cut);
  if (before.some((a) => /^-[a-zA-Z]*[xX]$|^--(exclude|exclude-from|exclude-per-directory|with-tree|pathspec-from-file)$/.test(a))) return [];
  const specs = [...before.filter((a) => !a.startsWith("-")), ...(cut === -1 ? [] : rest.slice(cut + 1))];
  return specs.some((s) => s.startsWith(":") || /[$`]/.test(s)) || before.some((a) => a.startsWith("--pathspec-from-file")) ? [] : specs;
}

/** Would this git diff/log/show print a file under a holdout folder? Fails closed. */
function gitPrints(cmd) {
  const g = gitParts(cmd.args);
  let sub = g.sub;
  let rest = g.rest;
  if (sub === "stash") {
    if (rest[0] !== "show") return false;
    rest = rest.slice(1);
    if (!rest.some((a) => PATCH.test(a))) return false;
    sub = "stash-show";
  }
  if (!["diff", "log", "show", "whatchanged", "format-patch"].includes(sub)) return false;
  if (sub !== "format-patch" && rest.some((a) => NO_PATCH.has(a)) && !rest.some((a) => PATCH.test(a))) return false;
  if ((sub === "log" || sub === "whatchanged") && !rest.some((a) => PATCH.test(a))) return false;
  const base = g.dir ? resolvePath(g.dir, cmd.cwd) : cmd.cwd;
  const kept = rest.filter((a) => !PROBE_DROP.test(a));
  let probe;
  if (sub === "stash-show") probe = ["stash", "show", "--name-only", ...kept];
  else if (sub === "format-patch") probe = ["log", "--name-only", "--format=", ...kept.filter((a) => !/^(-o|--output-directory|--stdout|--cover-letter|-n|--numbered|--thread.*|--subject-prefix=.*)$/.test(a))];
  else probe = [sub, "--name-only", ...(sub === "diff" ? [] : ["--format="]), ...kept];
  let out;
  try {
    out = git(["-c", "core.quotepath=false", ...probe], base);
  } catch (e) {
    const stderr = e && typeof e === "object" && "stderr" in e && e.stderr ? String(e.stderr).trim().split("\n")[0] : "";
    const msg = stderr || (e instanceof Error ? e.message : String(e));
    refuse(`could not check which files \`${short(cmd.words.join(" "))}\` would print (${short(msg)}); scope it with \`-- <paths>\``);
  }
  return out.split(/\r?\n/).some((line) => HOLDOUT_SEGMENT.test(toSlash(line.trim())) || /(^|\/)holdout\.md$/i.test(line.trim()));
}

function checkShell(command, dialect, ctx) {
  const all = [...walkCommands(command, dialect, ctx.cwd)];
  for (const cmd of all) {
    const { program: p, args, cwd } = cmd;
    const targets = cmd.redirects.map((r) => r.target).filter((t) => t !== null);
    const g = p === "git" ? gitParts(args) : null;
    const text = toSlash([...cmd.words, ...targets].join(" "));
    const namesIt = NAMED.test(text) || (/\.factory/i.test(text) && /holdout/i.test(text));
    const gitOk = g !== null && GIT_NAMING_OK.has(g.sub) && !args.some((a) => /:.*holdout/i.test(toSlash(a)));
    if (namesIt && !gitOk) refuse(`\`${short(text)}\` names the holdout folder`);
    if (!gitOk) {
      for (const w of [...args, ...targets]) if (pathHitsHoldout(w, cwd, ctx)) refuse(`\`${short(w)}\` points into the holdout folder`);
    }

    if (p === "grep" || p === "egrep" || p === "fgrep") {
      const s = grepScope(args);
      if (s.recursive && !excludesFactory(args) && scopes(s.paths, cwd).some((d) => coversHoldout(d, ctx))) refuse(`\`${short(text)}\` searches the holdout folder`);
    } else if (p === "rg") {
      const s = rgScope(args);
      if (s.noIgnore && !excludesFactory(args) && scopes(s.paths, cwd).some((d) => coversHoldout(d, ctx))) {
        if (!s.files || pipedToReader(cmd, all)) refuse(`\`${short(text)}\` searches the holdout folder without .ignore`);
      }
    } else if (g && g.sub === "grep") {
      const rest = g.rest;
      const specs = rest.includes("--") ? rest.slice(rest.indexOf("--") + 1) : [];
      const base = g.dir ? resolvePath(g.dir, cwd) : cwd;
      if (!excludesFactory(args) && scopes(specs, base).some((d) => coversHoldout(d, ctx))) refuse(`\`${short(text)}\` searches the holdout folder (git grep ignores .ignore)`);
    } else if (g && gitPrints(cmd)) {
      refuse(`\`${short(text)}\` would print a holdout file`);
    } else if (g && (g.sub === "archive" || g.sub === "bundle")) {
      refuse(`\`${short(text)}\` would copy the holdout folder out of the fence`);
    } else if (["get-childitem", "gci", "dir"].includes(p) || (p === "ls" && cmd.dialect === "powershell")) {
      const pa = psArgs(args);
      if ((psHasSwitch(pa, "-recurse") || psParam(pa, "-depth").length > 0) && !psHasSwitch(pa, "-directory")) {
        const paths = psParam(pa, "-path", "-literalpath");
        if (scopes(paths.length ? paths : pa.positional.slice(0, 1), cwd).some((d) => coversHoldout(d, ctx))) refuse(`\`${short(text)}\` lists the holdout folder recursively`);
      }
    } else if (p === "select-string" || p === "sls") {
      const pa = psArgs(args);
      if (psHasSwitch(pa, "-recurse")) refuse(`\`${short(text)}\` searches recursively`);
    } else if (p === "find" || p === "fd" || (g && g.sub === "ls-files") || (p === "ls" && args.some((a) => /^-[a-zA-Z]*R/.test(a)))) {
      const execs = args.some((a) => /^-(exec|execdir|ok|okdir|x|X|-exec|-exec-batch)$/.test(a));
      const paths = p === "find" ? args.slice(0, Math.max(0, args.findIndex((a) => a.startsWith("-") || a === "(" || a === "!"))) : p === "ls" ? args.filter((a) => !a.startsWith("-")) : g ? lsFilesSpecs(g.rest) : [];
      const findPaths = p === "find" && args.findIndex((a) => a.startsWith("-") || a === "(" || a === "!") < 0 ? args : paths;
      const fdIgnores = p !== "fd" || args.some((a) => /^(-u+|--no-ignore|-I|--unrestricted)$/.test(a));
      if (fdIgnores && (execs || pipedToReader(cmd, all)) && scopes(findPaths, g?.dir ? resolvePath(g.dir, cwd) : cwd).some((d) => coversHoldout(d, ctx))) {
        refuse(`\`${short(text)}\` would feed the holdout files to another program`);
      }
    }

    // Copies and archives that would take the folder out of reach of the checks above.
    const copies =
      ((p === "cp" || p === "scp") && args.some((a) => /^-[a-zA-Z]*[rRa]/.test(a) || a === "--recursive" || a === "--archive")) ||
      p === "rsync" || p === "robocopy" || p === "xcopy" || p === "compress-archive" ||
      (p === "tar" && args.some((a) => /^-?[a-zA-Z]*c/.test(a) || a === "--create")) ||
      (p === "zip" && args.some((a) => /^-[a-zA-Z]*r/.test(a))) ||
      ((p === "7z" || p === "7za") && args[0] === "a") ||
      ((p === "copy-item" || p === "cpi" || (cmd.dialect === "powershell" && (p === "copy" || p === "cp"))) && psHasSwitch(psArgs(args), "-recurse"));
    if (copies) {
      const words = args.filter((a) => !a.startsWith("-") && !/^\/[A-Za-z]+$/.test(a));
      if (scopes(words, cwd).some((d) => coversHoldout(d, ctx))) refuse(`\`${short(text)}\` would copy the holdout folder`);
    }
  }
}

/** Another program later in the same pipeline reads what this one lists. */
function pipedToReader(cmd, all) {
  const i = all.indexOf(cmd);
  return all.slice(i + 1).some((c) => c.pipeline === cmd.pipeline && (READERS.has(c.program) || c.xargs));
}

// ---------------------------------------------------------------------------
// Glob and Grep tools

/** The pattern names .factory through literal segments (not only through `**`). */
function patternEntersFactory(base, pattern, ctx) {
  const full = /^([a-zA-Z]:)?[\\/]/.test(pattern) ? pattern : `${toSlash(base)}/${pattern}`;
  const { dir, rest } = splitGlob(full);
  const D = resolvePath(dir || ".", ctx.cwd);
  for (const r of ctx.roots) {
    const f = `${r}/.factory`;
    if (within(D, f)) return true;
    const rel = relativeTo(f, D);
    if (rel === null) continue;
    if (rel === "") return true;
    const pat = rest.split("/").filter(Boolean);
    const tgt = rel.split("/");
    let k = 0;
    while (k < tgt.length && k < pat.length && pat[k] !== "**" && segmentMatches(pat[k], tgt[k])) k++;
    if (k === tgt.length) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------

function pre(event) {
  const ctx = context(event);
  checkFenceWrites(event, ctx);

  const tool = event.tool_name;
  const input = event.tool_input ?? {};
  if (HOLDOUT_AGENTS.has(event.agent_type)) return;
  if (!ACCESS_TOOLS.has(tool)) return;
  if ((tool === "Agent" || tool === "Task") && HOLDOUT_AGENTS.has(input.subagent_type)) return;

  if (tool === "Agent" || tool === "Task") {
    if (NAMED.test(toSlash(strings(input).join("\n")))) refuse("the prompt names the holdout folder");
    return;
  }
  if (SHELL_TOOLS.has(tool)) {
    if (typeof input.command !== "string") throw new Error("shell call without a command");
    checkShell(input.command, tool === "PowerShell" ? "powershell" : "bash", ctx);
    return;
  }
  if (["Read", "Edit", "Write", "MultiEdit", "NotebookEdit", "NotebookRead"].includes(tool)) {
    const p = input.file_path ?? input.notebook_path;
    if (typeof p !== "string" || p === "") throw new Error(`${tool} call without a path`);
    if (NAMED.test(toSlash(p)) || isHoldoutPath(resolvePath(p, ctx.cwd))) refuse(`${tool} of ${shown(p, ctx)}`);
    if (WRITE_TOOLS.has(tool) && SCRIPT_EXT.test(p)) {
      const body = strings([input.content, input.new_string, input.new_source, input.edits]).join("\n");
      if (NAMED.test(toSlash(body))) refuse(`the script ${shown(p, ctx)} names the holdout folder`);
    }
    return;
  }
  if (tool === "Glob" || tool === "Grep") {
    const text = toSlash(strings(input).join("\n"));
    if (NAMED.test(text)) refuse(`${tool} names the holdout folder`);
    const base = typeof input.path === "string" && input.path ? input.path : ctx.cwd;
    const B = resolvePath(base, ctx.cwd);
    if (isHoldoutPath(B) || ctx.roots.some((r) => within(B, `${r}/.factory`))) refuse(`${tool} in ${short(base)} reaches into .factory`);
    for (const pat of [input.pattern, input.glob].filter((x) => typeof x === "string" && x)) {
      if (tool === "Grep" && pat === input.pattern) continue; // a regex, not a path
      if (patternEntersFactory(base, pat, ctx)) refuse(`${tool} pattern ${short(pat)} reaches into .factory`);
    }
  }
}

// ---------------------------------------------------------------------------
// post: exposure log

const squash = (t) => t.toLowerCase().replace(/\s+/g, " ").trim();

/**
 * Distinctive text of each scenario: its title, its Expect line, and any other line of 40+
 * characters (field prefixes kept, so a spec sentence a scenario quotes is not a hit by
 * itself). Examples inside ``` fences are skipped.
 */
function fingerprints(file) {
  const prints = new Map();
  let current = "";
  let fenced = false;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    if (/^\s*```/.test(line)) {
      fenced = !fenced;
      continue;
    }
    if (fenced) continue;
    const h = /^#{2,3}\s+(H-\d+)\b\s*[:.-]?\s*(.*)$/.exec(line);
    if (h) {
      current = h[1];
      const title = squash(h[2]);
      if (title.length >= 12) prints.set(title, current);
      continue;
    }
    if (/^#/.test(line)) current = "";
    if (!current) continue;
    const flat = squash(line.replace(/^[\s>*-]+/, "").replace(/\*\*/g, ""));
    if (flat.length >= (/^expect\s*:/.test(flat) ? 20 : 40)) prints.set(flat, current);
  }
  return prints;
}

function post(event) {
  if (HOLDOUT_AGENTS.has(event.agent_type)) return;
  const ctx = context(event);
  const files = [...new Set([ctx.projectRaw, ctx.mainRaw].map((r) => path.join(r, ".factory", "holdout", "HOLDOUT.md")))].filter((f) => existsSync(f));
  if (files.length === 0) return;
  const prints = new Map();
  for (const f of files) for (const [k, v] of fingerprints(f)) prints.set(k, v);
  const seen = squash(strings(event.tool_response).join("\n"));
  if (!seen) return;
  const hits = [...prints].filter(([flat]) => seen.includes(flat));
  if (hits.length === 0) return;
  const logDir = ctx.commonDir ?? path.join(ctx.mainRaw, ".git");
  const entry = {
    at: new Date().toISOString(),
    session: event.session_id ?? "",
    agent: event.agent_type ?? "",
    tool: event.tool_name,
    scenarios: [...new Set(hits.map(([, id]) => id))].sort(),
    matches: hits.map(([flat]) => createHash("sha256").update(flat).digest("hex").slice(0, 12)),
  };
  appendFileSync(path.join(logDir, "holdout-exposures.jsonl"), JSON.stringify(entry) + "\n", "utf8");
}

async function main() {
  const mode = process.argv[2] === "post" ? "post" : "pre";
  let event;
  try {
    event = await readEvent();
  } catch (e) {
    if (mode === "post") process.exit(0);
    refuse(`the fence could not read this call (${e instanceof Error ? e.message : String(e)})`);
  }
  try {
    if (mode === "post") post(event);
    else pre(event);
  } catch (e) {
    if (mode === "post") process.exit(0);
    refuse(`the fence could not check this call (${e instanceof Error ? e.message : String(e)})`);
  }
  process.exit(0);
}

main();
