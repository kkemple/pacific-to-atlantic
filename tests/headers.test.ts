import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

test("static files get Referrer-Policy same-origin from netlify.toml", () => {
  const toml = readFileSync("netlify.toml", "utf8");
  assert.match(toml, /for = "\/\*"\s+\[headers\.values\]\s+Referrer-Policy = "same-origin"/);
});
