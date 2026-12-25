// A stand-in linter: fails when any source file contains the marker LINT-FAIL.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const bad = [];
for (const dir of [".", "src"]) {
  for (const name of readdirSync(dir)) {
    if (!name.endsWith(".mjs")) continue;
    if (readFileSync(join(dir, name), "utf8").includes("LINT" + "-FAIL")) bad.push(join(dir, name));
  }
}
if (bad.length) {
  console.error(`lint: marker found in ${bad.join(", ")}`);
  process.exit(1);
}
console.log("lint: ok");
