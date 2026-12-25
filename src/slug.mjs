// Turn text into a URL slug: "Hello World" becomes "hello-world".
export function slugify(text) {
  return text.trim().toLowerCase().split(/\s+/).filter(Boolean).join("-");
}
