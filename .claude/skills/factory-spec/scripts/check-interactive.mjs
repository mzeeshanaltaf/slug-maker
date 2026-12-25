#!/usr/bin/env node
// Refuses to let an approval skill run where no human can approve.
//
// Used by /factory-spec, /factory-holdouts and /factory-plan before anything else:
//   node .claude/skills/factory-spec/scripts/check-interactive.mjs
//
// Exit 0: an interactive session; go ahead.
// Exit 1: a non-interactive session (`claude -p`, the Agent SDK, a session the factory
//         driver started), or one that cannot be verified. The skill must stop: a run
//         that approves its own spec or plan has no gates at all.
// Exit 3: interactive, but the guard hook is installed and FACTORY_HUMAN=1 is not set,
//         so writes to protected files (docs/spec/, MISSION.md, .factory/ ...) would be
//         refused halfway through. Restart the session with FACTORY_HUMAN=1.
//
// Signals (verified against Claude Code 2.1.235 and the VS Code extension 2.1.346):
// - Every Claude Code process sets CLAUDE_PID to its own process id. A print-mode run has
//   `-p` or `--print` on that process's command line; an interactive terminal or the VS
//   Code extension does not. This is the main check.
// - CLAUDE_CODE_ENTRYPOINT is `sdk-cli` for `claude -p` and `sdk-ts`/`sdk-py` for the SDKs,
//   but only when the variable is not inherited: a `claude -p` started from inside another
//   Claude session keeps the parent's value (`cli`, `claude-vscode`). So it can refuse, but
//   never prove a session interactive.
// - The factory driver sets FACTORY_DRIVER=1 in every session it starts.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const env = process.env;

function refuse(reasons) {
  console.log("REFUSE: this skill needs a person to approve each gate, and nobody can here.");
  for (const r of reasons) console.log(`- ${r}`);
  console.log("Run it in an interactive Claude Code session (a terminal or the editor extension) by typing the slash command.");
  process.exit(1);
}

/** Split a Windows command line into arguments, honouring double quotes. */
function splitCommandLine(line) {
  const out = [];
  let cur = "";
  let quoted = false;
  let any = false;
  for (const ch of line) {
    if (ch === '"') {
      quoted = !quoted;
      any = true;
    } else if (!quoted && /\s/.test(ch)) {
      if (any) out.push(cur);
      cur = "";
      any = false;
    } else {
      cur += ch;
      any = true;
    }
  }
  if (any) out.push(cur);
  return out;
}

/** The argument list of a process, or null when it cannot be read. */
function argvOf(pid) {
  try {
    if (process.platform === "win32") {
      const line = execFileSync(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-Command", `(Get-CimInstance Win32_Process -Filter 'ProcessId=${pid}').CommandLine`],
        { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 20000, windowsHide: true },
      ).trim();
      return line ? splitCommandLine(line) : null;
    }
    if (existsSync(`/proc/${pid}/cmdline`)) {
      return readFileSync(`/proc/${pid}/cmdline`, "utf8").split("\0").filter(Boolean);
    }
    const line = execFileSync("ps", ["-o", "args=", "-p", String(pid)], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 10000 }).trim();
    return line ? line.split(/\s+/) : null;
  } catch {
    return null;
  }
}

const isPrintFlag = (a) => a === "--print" || a.startsWith("--print=") || /^-[a-zA-Z]*p[a-zA-Z]*$/.test(a);

const reasons = [];
if (env.FACTORY_DRIVER) reasons.push("FACTORY_DRIVER is set: the factory driver started this session");
const entrypoint = env.CLAUDE_CODE_ENTRYPOINT ?? "";
if (/^sdk/i.test(entrypoint)) reasons.push(`CLAUDE_CODE_ENTRYPOINT=${entrypoint}: a non-interactive run (claude -p or the Agent SDK)`);

let how = "not started by Claude Code";
if (env.CLAUDECODE === "1" || env.CLAUDE_PID) {
  const pid = Number(env.CLAUDE_PID);
  if (!Number.isInteger(pid) || pid <= 0) {
    reasons.push("cannot tell how Claude Code was started: CLAUDE_PID is not set");
  } else {
    const argv = argvOf(pid);
    if (!argv) reasons.push(`cannot read the command line of the Claude Code process (pid ${pid}), so this session cannot be confirmed interactive`);
    else if (argv.slice(1).some(isPrintFlag)) reasons.push(`the Claude Code process (pid ${pid}) runs in print mode (-p / --print)`);
    else how = `Claude Code pid ${pid}, ${entrypoint || "entrypoint unknown"}`;
  }
}
if (reasons.length > 0) refuse(reasons);

let root = process.cwd();
try {
  root = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
} catch {
  // Not a git repository: check relative to the current directory.
}
const guarded = existsSync(join(root, ".claude", "hooks", "guard.mjs"));
if (guarded && env.FACTORY_HUMAN !== "1") {
  console.log("STOP: the guard hook protects docs/spec/, MISSION.md, engineering.md, harness/ and .factory/,");
  console.log("and this skill writes there. Restart Claude Code with FACTORY_HUMAN=1, for example:");
  console.log("  PowerShell:  $env:FACTORY_HUMAN = '1'; claude");
  console.log("  bash:        FACTORY_HUMAN=1 claude");
  process.exit(3);
}

console.log(`OK: interactive session (${how})${guarded ? ", FACTORY_HUMAN=1" : ""}.`);
