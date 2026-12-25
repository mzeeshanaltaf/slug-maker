import assert from "node:assert/strict";
import { test } from "node:test";
import { slugify } from "../src/slug.mjs";

test("joins words with dashes", () => {
  assert.equal(slugify("a b  c"), "a-b-c");
});

test("trims the ends", () => {
  assert.equal(slugify("  x  "), "x");
});
