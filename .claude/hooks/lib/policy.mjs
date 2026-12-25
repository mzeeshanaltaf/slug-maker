// Whether a file a tool or shell command would write falls under a set of root-anchored
// globs (protectedPaths, the fence's own files). Shared by guard.mjs and holdout-fence.mjs.
import { existsSync } from "node:fs";
import { rootOf } from "./hook.mjs";
import {
  globMatchesOrContains,
  globPrefix,
  globReaches,
  hasGlob,
  matchesGlobs,
  normalPath,
  relativeTo,
  resolvePath,
  splitGlob,
  within,
} from "./paths.mjs";

const join = (a, b) => (a === "" ? b : b === "" ? a : `${a}/${b}`);
/** `child` relative to `parent` (both repo-relative, '' is the root), or null. */
const relIn = (child, parent) => (parent === "" ? child : relativeTo(child, parent));

/**
 * Check one write target { path, kind: "write"|"delete", cwd } against `globs`.
 * Returns { rel, glob, abs } for the first hit, or null.
 *
 * - A plain path hits when its repo-relative form matches a glob. A delete (rm -r, mv,
 *   Remove-Item) also hits when it removes a folder containing a protected path.
 * - A wildcard path (rm *.md, Remove-Item harness/*) hits when the pattern could match a
 *   protected path or reach inside a protected folder.
 * Paths outside every root never hit.
 */
export function targetHits(target, roots, globs) {
  const raw = String(target.path);
  if (hasGlob(raw)) {
    const { dir, rest } = splitGlob(raw);
    const D = resolvePath(dir === "" ? "." : dir, target.cwd);
    const loc = rootOf(D, roots);
    if (!loc) return null;
    const hit = (g) => ({ rel: join(loc.rel, rest), glob: g, abs: D });
    for (const g of globs) {
      const prefix = normalPath(globPrefix(g));
      // A protected path inside the globbed directory that the pattern can match or reach.
      const relP = prefix === "" ? null : relIn(prefix, loc.rel);
      if (relP !== null && (relP === "" || globReaches(rest, relP) || globMatchesOrContains(rest, relP))) return hit(g);
      // The globbed directory lies inside a protected area.
      if (loc.rel !== "" && (matchesGlobs(loc.rel, [g]) || matchesGlobs(join(loc.rel, "x"), [g]))) return hit(g);
      // Globs without a literal prefix (**/migrations/**): compare the pattern text itself.
      if (prefix === "" && matchesGlobs(join(loc.rel, rest), [g])) return hit(g);
    }
    return null;
  }
  const abs = resolvePath(raw, target.cwd);
  const loc = rootOf(abs, roots);
  if (!loc) return null;
  for (const g of globs) {
    if (loc.rel !== "" && matchesGlobs(loc.rel, [g])) return { rel: loc.rel, glob: g, abs };
    if (target.kind === "delete") {
      const prefix = normalPath(globPrefix(g));
      if (loc.rel === "" || (prefix !== "" && within(prefix, loc.rel))) return { rel: loc.rel || ".", glob: g, abs };
    }
  }
  return null;
}

/**
 * Append-only globs (migrations): a new file may be created; an existing one may not be
 * changed, overwritten or deleted, and a wildcard delete is refused.
 */
export function appendOnlyHit(target, roots, globs) {
  if (globs.length === 0) return null;
  const hit = targetHits(target, roots, globs);
  if (!hit) return null;
  if (hasGlob(String(target.path))) return target.kind === "delete" ? hit : null;
  if (target.kind === "delete") return hit;
  return existsSync(hit.abs) ? hit : null;
}
