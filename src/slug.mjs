// Turn text into a URL slug. Known bug (fixed by the prove-test fixtures): it keeps
// upper-case letters, so "Hello World" becomes "Hello-World".
export function slugify(text) {
  return text.trim().split(/\s+/).filter(Boolean).join("-");
}
