// A small shell parser for the factory hooks: enough of bash (Git Bash) and PowerShell to
// find the programs a command runs, their arguments, redirections and the files they
// would write. It is a guardrail, not an interpreter: variables, globbing and aliases
// defined at run time are not expanded (see "Known gaps" in docs/ARCHITECTURE.md).
import { Buffer } from "node:buffer";
import { homedir } from "node:os";
import { resolvePath, toSlash } from "./paths.mjs";

/** Find the index just past the `)` matching the `(` at `open`, honouring quotes. */
function balanced(s, open) {
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    const c = s[i];
    if (c === "'") {
      const j = s.indexOf("'", i + 1);
      i = j < 0 ? s.length : j;
    } else if (c === '"') {
      let j = i + 1;
      while (j < s.length && s[j] !== '"') j += s[j] === "\\" || s[j] === "`" ? 2 : 1;
      i = j;
    } else if (c === "(") depth++;
    else if (c === ")") {
      depth--;
      if (depth === 0) return [s.slice(open + 1, i), i + 1];
    }
  }
  return [s.slice(open + 1), s.length];
}

/**
 * Tokenise a command line. Returns tokens ({type: "word"|"op"|"redir", value, closed?})
 * and the bodies of command substitutions ($(...) and `...`), which the caller parses too.
 */
export function tokenize(command, dialect = "bash") {
  const ps = dialect === "powershell";
  const s = String(command);
  const n = s.length;
  const toks = [];
  const subs = [];
  const heredocs = [];
  let cur = "";
  let has = false;
  let i = 0;
  const push = () => {
    if (has) toks.push({ type: "word", value: cur });
    cur = "";
    has = false;
  };
  const op = (v) => {
    push();
    toks.push({ type: "op", value: v });
  };
  const skipHeredocBodies = () => {
    // i is at the start of the line after the one holding `<<DELIM`.
    while (heredocs.length > 0 && i < n) {
      const { delim, strip } = heredocs[0];
      let end = s.indexOf("\n", i);
      if (end < 0) end = n;
      let line = s.slice(i, end).replace(/\r$/, "");
      if (strip) line = line.replace(/^\t+/, "");
      i = end + 1;
      if (line === delim) heredocs.shift();
    }
    heredocs.length = 0;
  };

  while (i < n) {
    const c = s[i];
    if (c === "'") {
      if (ps) {
        let j = i + 1;
        while (j < n) {
          if (s[j] === "'") {
            if (s[j + 1] === "'") {
              cur += "'";
              j += 2;
              continue;
            }
            break;
          }
          cur += s[j++];
        }
        i = j + 1;
      } else {
        const j = s.indexOf("'", i + 1);
        const end = j < 0 ? n : j;
        cur += s.slice(i + 1, end);
        i = end + 1;
      }
      has = true;
      continue;
    }
    if (c === '"') {
      let j = i + 1;
      while (j < n && s[j] !== '"') {
        const d = s[j];
        if (!ps && d === "\\" && j + 1 < n && '"\\$`\n'.includes(s[j + 1])) {
          if (s[j + 1] !== "\n") cur += s[j + 1];
          j += 2;
        } else if (ps && d === "`" && j + 1 < n) {
          cur += s[j + 1];
          j += 2;
        } else if (d === "$" && s[j + 1] === "(") {
          const [inner, k] = balanced(s, j + 1);
          subs.push(inner);
          cur += s.slice(j, k);
          j = k;
        } else if (!ps && d === "`") {
          const k = s.indexOf("`", j + 1);
          const end = k < 0 ? n : k;
          subs.push(s.slice(j + 1, end));
          cur += s.slice(j, end + 1);
          j = end + 1;
        } else {
          cur += d;
          j++;
        }
      }
      has = true;
      i = j + 1;
      continue;
    }
    if (ps && c === "@" && (s[i + 1] === "'" || s[i + 1] === '"') && /^\r?\n/.test(s.slice(i + 2))) {
      const q = s[i + 1];
      const start = s.indexOf("\n", i) + 1;
      const close = s.indexOf(`\n${q}@`, start - 1);
      const end = close < 0 ? n : close;
      cur += s.slice(start, end).replace(/\r$/, "");
      has = true;
      i = close < 0 ? n : close + 3;
      continue;
    }
    if (!ps && c === "\\") {
      if (s[i + 1] === "\n") i += 2;
      else if (s[i + 1] === "\r" && s[i + 2] === "\n") i += 3;
      else {
        if (i + 1 < n) cur += s[i + 1];
        has = true;
        i += 2;
      }
      continue;
    }
    if (ps && c === "`") {
      if (s[i + 1] === "\n") i += 2;
      else if (s[i + 1] === "\r" && s[i + 2] === "\n") i += 3;
      else {
        if (i + 1 < n) cur += s[i + 1];
        has = true;
        i += 2;
      }
      continue;
    }
    if (c === "#" && !has) {
      while (i < n && s[i] !== "\n") i++;
      continue;
    }
    if (c === " " || c === "\t" || c === "\r") {
      push();
      i++;
      continue;
    }
    if (c === "\n") {
      op("\n");
      i++;
      if (heredocs.length > 0) skipHeredocBodies();
      continue;
    }
    if (c === "$" && s[i + 1] === "(") {
      const [inner, k] = balanced(s, i + 1);
      subs.push(inner);
      cur += s.slice(i, k);
      has = true;
      i = k;
      continue;
    }
    if (!ps && c === "`") {
      const k = s.indexOf("`", i + 1);
      const end = k < 0 ? n : k;
      subs.push(s.slice(i + 1, end));
      cur += s.slice(i, end + 1);
      has = true;
      i = end + 1;
      continue;
    }
    if (c === ";") {
      op(";");
      i++;
      continue;
    }
    if (c === "&") {
      if (s[i + 1] === "&") {
        op("&&");
        i += 2;
        continue;
      }
      if (!ps && s[i + 1] === ">") {
        push();
        let o = "&>";
        i += 2;
        if (s[i] === ">") {
          o += ">";
          i++;
        }
        toks.push({ type: "redir", value: o });
        continue;
      }
      if (ps && !has) {
        // PowerShell call operator: `& "C:\path\tool.exe" args`
        toks.push({ type: "word", value: "&" });
        i++;
        continue;
      }
      op("&");
      i++;
      continue;
    }
    if (c === "|") {
      if (s[i + 1] === "|") {
        op("||");
        i += 2;
      } else {
        op("|");
        i += s[i + 1] === "&" ? 2 : 1;
      }
      continue;
    }
    if (c === "(" || c === ")" || (ps && (c === "{" || c === "}"))) {
      op(c);
      i++;
      continue;
    }
    if (c === ">" || c === "<" || (ps && c === "*" && s[i + 1] === ">" && !has)) {
      let pre = "";
      if (has && /^\d+$/.test(cur)) {
        pre = cur;
        cur = "";
        has = false;
      } else push();
      if (c === "*") {
        pre = "*";
        i++;
      }
      const ch = s[i];
      let o = pre + ch;
      i++;
      if (s[i] === ch) {
        o += ch;
        i++;
        if (ch === "<" && (s[i] === "<" || s[i] === "-")) o += s[i++];
      }
      if (s[i] === "&") {
        o += "&";
        i++;
        while (i < n && /[\d-]/.test(s[i])) o += s[i++];
        toks.push({ type: "redir", value: o, closed: true });
        continue;
      }
      if (s[i] === "|") o += s[i++];
      if (!ps && (o.endsWith("<<") || o.endsWith("<<-"))) {
        while (s[i] === " " || s[i] === "\t") i++;
        let delim = "";
        while (i < n && !/[\s;&|<>()]/.test(s[i])) delim += s[i++];
        heredocs.push({ delim: delim.replace(/["'\\]/g, ""), strip: o.endsWith("-") });
        toks.push({ type: "redir", value: o, closed: true });
        continue;
      }
      toks.push({ type: "redir", value: o });
      continue;
    }
    cur += c;
    has = true;
    i++;
  }
  push();
  return { toks, subs };
}

/**
 * Parse a command into segments: { words, redirects: [{op, target}], pipeline }. Segments
 * joined by `|` share a pipeline number. Command substitutions are parsed recursively and
 * appended as their own pipelines.
 */
export function parseCommand(command, dialect = "bash", depth = 0) {
  const { toks, subs } = tokenize(command, dialect);
  const segs = [];
  let pipeline = 0;
  let seg = { words: [], redirects: [], pipeline };
  let pendingRedir = null;
  const flush = () => {
    if (pendingRedir) seg.redirects.push({ op: pendingRedir, target: null });
    pendingRedir = null;
    if (seg.words.length > 0 || seg.redirects.length > 0) segs.push(seg);
  };
  for (const t of toks) {
    if (t.type === "op") {
      flush();
      if (t.value !== "|") pipeline++;
      seg = { words: [], redirects: [], pipeline };
    } else if (t.type === "redir") {
      if (pendingRedir) seg.redirects.push({ op: pendingRedir, target: null });
      pendingRedir = null;
      if (t.closed) seg.redirects.push({ op: t.value, target: null });
      else pendingRedir = t.value;
    } else if (pendingRedir) {
      seg.redirects.push({ op: pendingRedir, target: t.value });
      pendingRedir = null;
    } else seg.words.push(t.value);
  }
  flush();
  if (depth < 6) {
    for (const sub of subs) {
      pipeline++;
      for (const inner of parseCommand(sub, dialect, depth + 1)) segs.push({ ...inner, pipeline: pipeline + inner.pipeline });
      pipeline += 100;
    }
  }
  return segs;
}

const WRAPPERS = new Set(["command", "builtin", "exec", "nohup", "time", "sudo", "doas", "stdbuf", "winpty", "start-process"]);

/** Lowercased program name without directory or Windows extension. */
export function programName(word) {
  const base = toSlash(word).split("/").pop() ?? "";
  return base.toLowerCase().replace(/\.(exe|cmd|bat|com|ps1)$/, "");
}

/**
 * The words of a segment with environment assignments and wrappers (`env`, `sudo`,
 * `nohup`, `timeout 10`, PowerShell `&` / `.`) removed, plus whether it ran under xargs.
 */
export function commandWords(words, dialect = "bash") {
  let w = [...words];
  let xargs = false;
  for (let guard = 0; guard < 10 && w.length > 0; guard++) {
    if (dialect === "bash" && /^[A-Za-z_][A-Za-z0-9_]*=/.test(w[0])) {
      w.shift();
      continue;
    }
    if (dialect === "powershell" && (w[0] === "&" || w[0] === ".")) {
      w.shift();
      continue;
    }
    const p = programName(w[0]);
    if (p === "env") {
      w.shift();
      while (w.length > 0 && (/^[A-Za-z_][A-Za-z0-9_]*=/.test(w[0]) || w[0].startsWith("-"))) {
        const opt = w.shift();
        if (opt === "-u" || opt === "-C" || opt === "--chdir" || opt === "--unset") w.shift();
      }
      continue;
    }
    if (p === "timeout") {
      w.shift();
      while (w.length > 0 && w[0].startsWith("-")) w.shift();
      w.shift(); // duration
      continue;
    }
    if (p === "nice") {
      w.shift();
      if (w[0] === "-n") w.splice(0, 2);
      else if (/^-\d+$/.test(w[0] ?? "")) w.shift();
      continue;
    }
    if (p === "xargs") {
      xargs = true;
      w.shift();
      while (w.length > 0 && w[0].startsWith("-")) {
        const opt = w.shift();
        if (/^-[ndEIsLPa]$/.test(opt) || ["--delimiter", "--max-args", "--max-procs", "--arg-file"].includes(opt)) w.shift();
      }
      continue;
    }
    if (WRAPPERS.has(p)) {
      w.shift();
      while (w.length > 0 && w[0].startsWith("-") && p !== "start-process") w.shift();
      continue;
    }
    break;
  }
  return { words: w, program: w.length > 0 ? programName(w[0]) : "", args: w.slice(1), xargs };
}

const BASH_SHELLS = new Set(["bash", "sh", "zsh", "dash", "ksh", "git-bash"]);
const PS_SHELLS = new Set(["powershell", "pwsh"]);

/** Commands nested in `bash -c '…'`, `powershell -Command …`, `cmd /c …`, `-EncodedCommand`. */
export function innerCommands(program, args) {
  const out = [];
  if (BASH_SHELLS.has(program)) {
    const i = args.findIndex((a) => /^-[a-zA-Z]*c[a-zA-Z]*$/.test(a));
    if (i >= 0 && i + 1 < args.length) out.push({ command: args[i + 1], dialect: "bash" });
  } else if (PS_SHELLS.has(program)) {
    for (let i = 0; i < args.length; i++) {
      const a = args[i].toLowerCase();
      if (/^-(c|co|com|comm|comma|comman|command)$/.test(a)) {
        out.push({ command: args.slice(i + 1).join(" "), dialect: "powershell" });
        break;
      }
      if (/^-(e|ec|en|enc|enco|encod|encode|encoded|encodedc\w*)$/.test(a) && i + 1 < args.length) {
        try {
          out.push({ command: Buffer.from(args[i + 1], "base64").toString("utf16le"), dialect: "powershell" });
        } catch {
          // undecodable: the caller still sees the raw words
        }
        break;
      }
      if (!a.startsWith("-") && i === args.length - 1 && out.length === 0) {
        // `powershell "Remove-Item x"`: a bare trailing argument is a command.
        out.push({ command: args[i], dialect: "powershell" });
      }
    }
  } else if (program === "cmd") {
    const i = args.findIndex((a) => /^\/[ck]$/i.test(a));
    if (i >= 0) out.push({ command: args.slice(i + 1).join(" "), dialect: "powershell" });
  }
  return out;
}

const CD = new Set(["cd", "pushd", "chdir", "set-location", "sl", "push-location"]);

/**
 * Every command a command line would run, with its working directory tracked across
 * `cd` and nested shells expanded. Yields { words, program, args, redirects, pipeline,
 * cwd, dialect, xargs, nested }.
 */
export function* walkCommands(command, dialect, cwd, depth = 0) {
  let here = cwd;
  for (const seg of parseCommand(command, dialect)) {
    const cw = commandWords(seg.words, dialect);
    const item = { ...seg, ...cw, cwd: here, dialect, nested: depth > 0 };
    yield item;
    if (CD.has(cw.program)) {
      const target = cw.args.find((a) => !a.startsWith("-") || a === "-");
      if (target === undefined) here = homedir();
      else if (target !== "-") here = resolvePath(target, here);
      continue;
    }
    if (depth < 4) {
      for (const inner of innerCommands(cw.program, cw.args)) yield* walkCommands(inner.command, inner.dialect, here, depth + 1);
    }
  }
}

// ---------------------------------------------------------------------------
// PowerShell parameters

const PS_SWITCHES = [
  "-force", "-recurse", "-nonewline", "-append", "-whatif", "-confirm", "-passthru", "-noclobber",
  "-container", "-asbytestream", "-raw", "-wait", "-directory", "-file", "-hidden",
  "-followsymlink", "-readonly", "-system", "-casesensitive", "-simplematch", "-list", "-quiet",
  "-notmatch", "-allmatches", "-verbose",
];

function isSwitch(name) {
  return name.length >= 3 && PS_SWITCHES.some((sw) => sw.startsWith(name));
}

/** Split PowerShell arguments into named parameters (lowercased keys) and positionals. */
export function psArgs(args) {
  const named = new Map();
  const positional = [];
  const add = (k, v) => named.set(k, [...(named.get(k) ?? []), v]);
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (/^-[A-Za-z]/.test(a)) {
      const colon = a.indexOf(":");
      const name = (colon > 0 ? a.slice(0, colon) : a).toLowerCase();
      if (colon > 0) add(name, a.slice(colon + 1));
      else if (name === "-erroraction" || name === "-ea") {
        i++;
      } else if (isSwitch(name)) add(name, true);
      else if (i + 1 < args.length && !/^-[A-Za-z]/.test(args[i + 1])) add(name, args[++i]);
      else add(name, true);
    } else positional.push(...splitCommas(a));
  }
  return { named, positional };
}

const splitCommas = (v) => (typeof v === "string" ? v.split(",").map((x) => x.trim()).filter(Boolean) : []);

/** Values of the named parameters whose names start with one of `prefixes` (min 3 chars given). */
export function psParam(parsed, ...fulls) {
  const out = [];
  for (const [k, vals] of parsed.named) {
    if (k.length >= 3 && fulls.some((f) => f.startsWith(k))) for (const v of vals) out.push(...splitCommas(v));
  }
  return out;
}

export function psHasSwitch(parsed, full) {
  for (const k of parsed.named.keys()) if (k.length >= 2 && full.startsWith(k)) return true;
  return false;
}

// ---------------------------------------------------------------------------
// Write targets

const NULL_TARGETS = /^(\/dev\/null|nul|\$null|con|&\d|\/dev\/(stdout|stderr))$/i;
const WRITE_REDIR = /^(\d*|&|\*)>{1,2}\|?$/;

const PS_CMDLETS = {
  "set-content": "content", sc: "content", "add-content": "content", ac: "content",
  "clear-content": "content", clc: "content", "out-file": "outfile", "tee-object": "outfile",
  "export-csv": "content", "export-clixml": "content",
  "remove-item": "remove", ri: "remove", del: "remove", erase: "remove", rd: "remove", rmdir: "remove",
  "move-item": "move", mi: "move", move: "move",
  "copy-item": "copy", cpi: "copy", copy: "copy",
  "rename-item": "rename", ren: "rename", rni: "rename",
  "new-item": "new", ni: "new",
};
// Aliases that differ between dialects: in PowerShell these are cmdlets.
const PS_ONLY_ALIASES = { rm: "remove", mv: "move", cp: "copy", tee: "outfile", ls: null, cat: null };

/**
 * Files a command would create, change or delete. Each target is
 * { path, kind: "write"|"delete", cwd } with `path` as written (possibly relative or a glob).
 * Writes through programs this parser does not model (formatters, build tools, scripts) are
 * not found; see the known gaps.
 */
export function writeTargets(cmd) {
  const out = [];
  const add = (path, kind) => {
    if (typeof path === "string" && path !== "" && !NULL_TARGETS.test(path)) out.push({ path, kind, cwd: cmd.cwd });
  };
  for (const r of cmd.redirects) if (r.target !== null && WRITE_REDIR.test(r.op)) add(r.target, "write");

  const { program: p, args, dialect } = cmd;
  const ps = dialect === "powershell";
  // Short aliases (del, rd, copy …) are cmdlets only in PowerShell; full names anywhere.
  const kind = ps ? (PS_CMDLETS[p] ?? PS_ONLY_ALIASES[p]) : p.includes("-") ? PS_CMDLETS[p] : undefined;
  if (kind) {
    const pa = psArgs(args);
    const paths = psParam(pa, "-path", "-literalpath");
    if (kind === "content") (paths.length ? paths : pa.positional.slice(0, 1)).forEach((x) => add(x, "write"));
    else if (kind === "outfile") {
      const f = psParam(pa, "-filepath", "-literalpath", "-path");
      (f.length ? f : pa.positional.slice(0, 1)).forEach((x) => add(x, "write"));
    } else if (kind === "remove") (paths.length ? paths : pa.positional).forEach((x) => add(x, "delete"));
    else if (kind === "move" || kind === "copy") {
      const src = paths.length ? paths : pa.positional.slice(0, 1);
      const dest = psParam(pa, "-destination");
      if (kind === "move") src.forEach((x) => add(x, "delete"));
      (dest.length ? dest : pa.positional.slice(paths.length ? 0 : 1, paths.length ? 1 : 2)).forEach((x) => add(x, "write"));
    } else if (kind === "rename") {
      const src = paths.length ? paths : pa.positional.slice(0, 1);
      src.forEach((x) => add(x, "delete"));
      const nn = psParam(pa, "-newname");
      const newName = nn[0] ?? pa.positional[paths.length ? 0 : 1];
      if (newName && src[0]) {
        const dir = toSlash(src[0]).includes("/") ? toSlash(src[0]).replace(/\/[^/]*$/, "") : ".";
        add(newName.includes("/") || newName.includes("\\") ? newName : `${dir}/${newName}`, "write");
      }
    } else if (kind === "new") {
      const names = psParam(pa, "-name");
      const base = paths.length ? paths : pa.positional.slice(0, 1);
      if (names.length && base.length) names.forEach((nm) => add(`${toSlash(base[0])}/${nm}`, "write"));
      else if (names.length) names.forEach((nm) => add(nm, "write"));
      else base.forEach((x) => add(x, "write"));
    }
    return out;
  }

  const pos = [];
  const opts = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--") {
      pos.push(...args.slice(i + 1));
      break;
    }
    if (a.startsWith("-") && a.length > 1) opts.push(a);
    else pos.push(a);
  }
  switch (p) {
    case "rm":
    case "rmdir":
    case "unlink":
    case "shred":
      pos.forEach((x) => add(x, "delete"));
      break;
    case "mv": {
      const t = args.indexOf("-t");
      if (t >= 0 && args[t + 1]) {
        add(args[t + 1], "write");
        pos.filter((x) => x !== args[t + 1]).forEach((x) => add(x, "delete"));
      } else {
        pos.slice(0, -1).forEach((x) => add(x, "delete"));
        add(pos[pos.length - 1], "write");
      }
      break;
    }
    case "cp":
    case "install":
    case "rsync":
    case "scp": {
      const t = args.indexOf("-t");
      if (t >= 0 && args[t + 1]) add(args[t + 1], "write");
      else if (pos.length >= 2) add(pos[pos.length - 1], "write");
      break;
    }
    case "ln":
      if (pos.length >= 2) add(pos[pos.length - 1], "write");
      break;
    case "touch":
    case "tee":
      pos.forEach((x) => add(x, "write"));
      break;
    case "truncate": {
      const sIdx = args.findIndex((a) => a === "-s" || a === "--size");
      pos.filter((x, i) => !(sIdx >= 0 && x === args[sIdx + 1] && i === 0)).forEach((x) => add(x, "write"));
      break;
    }
    case "chmod":
    case "chown":
    case "chgrp":
      pos.slice(1).forEach((x) => add(x, "write"));
      break;
    case "dd":
      args.filter((a) => a.startsWith("of=")).forEach((a) => add(a.slice(3), "write"));
      break;
    case "sed":
    case "perl":
    case "ruby": {
      const inPlace = opts.some((o) => /^-[a-zA-Z]*i/.test(o) || o.startsWith("--in-place"));
      if (!inPlace) break;
      // A script given with -e/-f/--expression means every positional is a file.
      const files = [];
      let scriptGiven = false;
      for (let i = 0; i < args.length; i++) {
        const a = args[i];
        if (/^-[a-zA-Z]*[eEf]$/.test(a) || a === "--expression" || a === "--file") {
          scriptGiven = true;
          i++;
        } else if (a.startsWith("--expression=") || a.startsWith("--file=")) scriptGiven = true;
        else if (!a.startsWith("-")) files.push(a);
      }
      (scriptGiven ? files : files.slice(1)).forEach((x) => add(x, "write"));
      break;
    }
    case "git": {
      const g = gitParts(args);
      if (["checkout", "restore", "rm", "mv"].includes(g.sub)) {
        const rest = [];
        for (let i = 0; i < g.rest.length; i++) {
          const a = g.rest[i];
          if (["-b", "-B", "--orphan", "-s", "--source", "--conflict"].includes(a)) i++;
          else if (a === "--") rest.push(...g.rest.slice(i + 1).map((x) => ({ x, after: true })));
          else if (!a.startsWith("-")) rest.push({ x: a, after: false });
          if (a === "--") break;
        }
        const k = g.sub === "rm" ? "delete" : "write";
        rest.forEach(({ x }) => add(x, k));
      }
      break;
    }
    default:
      break;
  }
  return out;
}

/** Split git arguments into global options and the subcommand: { dir, sub, rest, globals }. */
export function gitParts(args) {
  let i = 0;
  let dir = null;
  const globals = [];
  while (i < args.length && args[i].startsWith("-")) {
    const a = args[i];
    if (a === "-C" || a === "-c" || a === "--git-dir" || a === "--work-tree" || a === "--namespace") {
      if (a === "-C") dir = args[i + 1];
      globals.push(a, args[i + 1]);
      i += 2;
    } else {
      if (a.startsWith("--git-dir=") || a.startsWith("--work-tree=") || a.startsWith("-c")) globals.push(a);
      i++;
    }
  }
  return { dir, sub: args[i] ?? "", rest: args.slice(i + 1), globals };
}
