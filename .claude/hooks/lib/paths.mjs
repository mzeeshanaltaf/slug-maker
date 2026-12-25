// Path handling shared by the factory hooks (holdout-fence.mjs, guard.mjs).
//
// Every path the hooks compare goes through normalPath(): forward slashes, Git Bash
// drive form (/e/...) folded to e:/..., `.` and `..` collapsed, `~` expanded, and on
// Windows case folded. Paths may contain spaces; nothing here splits on whitespace.
//
// No npm dependencies: these files run inside the app repo, which may not have any
// packages installed.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

export const IS_WIN = process.platform === "win32";

/** Remove one pair of matching outer quotes. */
export function unquote(s) {
  const t = String(s).trim();
  if (t.length >= 2 && (t[0] === '"' || t[0] === "'") && t[t.length - 1] === t[0]) return t.slice(1, -1);
  return t;
}

export const toSlash = (p) => String(p).replace(/\\/g, "/");

/** Whether a (slash-normalised) path is absolute: /x, e:/x, ~/x, //server. */
export function isAbsolutePath(p) {
  const s = toSlash(unquote(p));
  return s.startsWith("/") || /^[a-zA-Z]:(\/|$)/.test(s) || s === "~" || s.startsWith("~/");
}

/**
 * A comparable absolute path. `win` defaults to the current platform; tests pass it
 * explicitly. Relative input is returned normalised but still relative.
 */
export function normalPath(p, win = IS_WIN) {
  let s = toSlash(unquote(p));
  if (s === "~" || s.startsWith("~/")) s = toSlash(homedir()) + s.slice(1);
  if (win) {
    // Git Bash / Cygwin / WSL drive forms: /e/x, /cygdrive/e/x, /mnt/e/x -> e:/x
    const m = /^\/(?:cygdrive\/|mnt\/)?([a-zA-Z])(?=\/|$)/.exec(s);
    if (m) s = `${m[1]}:${s.slice(m[0].length) || "/"}`;
    // Long-path prefix \\?\C:\x
    s = s.replace(/^\/\/\?\//, "");
  }
  const drive = /^([a-zA-Z]:)(.*)$/.exec(s);
  if (drive) {
    s = drive[1] + path.posix.normalize("/" + drive[2]);
  } else if (s !== "") {
    s = path.posix.normalize(s);
  }
  if (s.length > 1 && s.endsWith("/") && !/^[a-zA-Z]:\/$/.test(s)) s = s.slice(0, -1);
  if (s === ".") s = "";
  return win ? s.toLowerCase() : s;
}

/** Resolve `p` against `cwd` (both may be in any form) to a comparable absolute path. */
export function resolvePath(p, cwd, win = IS_WIN) {
  const raw = unquote(p);
  if (isAbsolutePath(raw)) return normalPath(raw, win);
  const base = toSlash(unquote(cwd)).replace(/\/+$/, "");
  return normalPath(raw === "" ? base : `${base}/${toSlash(raw)}`, win);
}

/** `child` is `parent` or inside it (both normalised). */
export function within(child, parent) {
  if (child === parent) return true;
  const p = parent.endsWith("/") ? parent : parent + "/";
  return child.startsWith(p);
}

/** Path of `abs` relative to `root` ('' for the root itself), or null when outside. */
export function relativeTo(abs, root) {
  if (!within(abs, root)) return null;
  if (abs === root) return "";
  return abs.slice(root.endsWith("/") ? root.length : root.length + 1);
}

const GLOB_CHARS = /[*?[{]/;
export const hasGlob = (p) => GLOB_CHARS.test(p);

/**
 * Split a path with wildcards into the directory before the first wildcard segment and
 * the remaining pattern: "src/a*b/c" -> { dir: "src", rest: "a*b/c" }.
 */
export function splitGlob(p) {
  const s = toSlash(unquote(p));
  const segs = s.split("/");
  const i = segs.findIndex((seg) => GLOB_CHARS.test(seg));
  if (i < 0) return { dir: s, rest: "" };
  const dir = segs.slice(0, i).join("/") || (s.startsWith("/") ? "/" : "");
  return { dir, rest: segs.slice(i).join("/") };
}

function escapeRe(c) {
  return /[.+^$()|\\/]/.test(c) ? "\\" + c : c;
}

/** One glob segment (no slashes) as a regex source. `*` matches dotfiles too (conservative). */
function segmentSource(seg) {
  let out = "";
  for (let i = 0; i < seg.length; i++) {
    const c = seg[i];
    if (c === "*") out += "[^/]*";
    else if (c === "?") out += "[^/]";
    else if (c === "[") {
      const j = seg.indexOf("]", i + 2);
      if (j < 0) {
        out += "\\[";
        continue;
      }
      let cls = seg.slice(i + 1, j);
      if (cls.startsWith("!")) cls = "^" + cls.slice(1);
      out += `[${cls.replace(/\\/g, "\\\\")}]`;
      i = j;
    } else if (c === "{") {
      const j = seg.indexOf("}", i);
      if (j < 0) {
        out += "\\{";
        continue;
      }
      out += "(?:" + seg.slice(i + 1, j).split(",").map(segmentSource).join("|") + ")";
      i = j;
    } else out += escapeRe(c);
  }
  return out;
}

/** Whether one glob segment matches one path segment (case-folded on Windows). */
export function segmentMatches(seg, name, win = IS_WIN) {
  return new RegExp(`^${segmentSource(seg)}$`, win ? "i" : "").test(name);
}

/**
 * A root-anchored glob as a RegExp, with picomatch-like semantics for the patterns the
 * factory uses: `*` within a segment, `**` across segments (zero or more), dotfiles
 * included. `dir/**` also matches `dir` itself.
 */
export function globToRegExp(glob, win = IS_WIN) {
  const segs = toSlash(glob).replace(/^\.\//, "").split("/");
  let src = "";
  for (let i = 0; i < segs.length; i++) {
    const seg = segs[i];
    const last = i === segs.length - 1;
    if (seg === "**") {
      if (last) src += i === 0 ? ".*" : "(?:/.*)?";
      else src += i === 0 ? "(?:.*/)?" : "(?:/.*)?/";
      continue;
    }
    if (i > 0 && segs[i - 1] !== "**") src += "/";
    src += segmentSource(seg);
  }
  // "a/**/b": the "(?:/.*)?/" already supplies the slash before b.
  return new RegExp(`^${src}$`, win ? "i" : "");
}

/** Whether repo-relative `rel` matches any of `globs`. */
export function matchesGlobs(rel, globs, win = IS_WIN) {
  return globs.some((g) => globToRegExp(g, win).test(rel));
}

/** The literal directory or file before a glob's first wildcard: "harness/**" -> "harness". */
export function globPrefix(glob) {
  const { dir } = splitGlob(glob.replace(/^\.\//, ""));
  return dir;
}

/**
 * Whether the wildcard pattern `rest`, applied from a directory, can reach `relTarget`
 * (a path relative to that directory) or something inside it. Pattern segments are
 * walked against target segments; `**` reaches anything. A pattern that ends above the
 * target (it names an ancestor directory) does not reach it.
 */
export function globReaches(rest, relTarget, win = IS_WIN) {
  const pat = toSlash(rest).split("/").filter((s) => s !== "");
  const tgt = relTarget.split("/").filter((s) => s !== "");
  for (let i = 0; i < pat.length; i++) {
    if (pat[i] === "**") return true;
    if (i >= tgt.length) return true; // matched the whole target; the pattern goes deeper
    const re = new RegExp(`^${segmentSource(pat[i])}$`, win ? "i" : "");
    if (!re.test(tgt[i])) return false;
  }
  return pat.length >= tgt.length;
}

/** Whether the glob `pattern` (repo-relative) matches `rel` or an ancestor directory of it. */
export function globMatchesOrContains(pattern, rel, win = IS_WIN) {
  const re = globToRegExp(pattern, win);
  const segs = rel.split("/");
  for (let i = 1; i <= segs.length; i++) if (re.test(segs.slice(0, i).join("/"))) return true;
  return false;
}

/** Walk up from `start` to the first directory containing `.git` (file or folder). */
export function findRepoRoot(start) {
  let dir = path.resolve(start);
  for (;;) {
    if (existsSync(path.join(dir, ".git"))) return dir;
    const up = path.dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
}

/**
 * The git common directory and the main checkout for `root`, read from the filesystem
 * (no git process). In a linked worktree `.git` is a file `gitdir: <main>/.git/worktrees/<n>`,
 * and that folder's `commondir` names the shared `.git`.
 */
export function gitLayout(root) {
  const dotGit = path.join(root, ".git");
  try {
    const st = statSync(dotGit);
    if (st.isDirectory()) return { commonDir: dotGit, mainRoot: root };
    const m = /^gitdir:\s*(.+?)\s*$/m.exec(readFileSync(dotGit, "utf8"));
    if (!m) return { commonDir: null, mainRoot: root };
    const gitDir = path.resolve(root, m[1]);
    let commonDir = gitDir;
    const cd = path.join(gitDir, "commondir");
    if (existsSync(cd)) commonDir = path.resolve(gitDir, readFileSync(cd, "utf8").trim());
    const mainRoot = path.basename(commonDir).toLowerCase() === ".git" ? path.dirname(commonDir) : root;
    return { commonDir, mainRoot };
  } catch {
    return { commonDir: null, mainRoot: root };
  }
}

/** Linked worktree roots the driver keeps under <main>/.factory/worktrees/. */
export function factoryWorktrees(mainRoot) {
  const dir = path.join(mainRoot, ".factory", "worktrees");
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => path.join(dir, d.name));
  } catch {
    return [];
  }
}
