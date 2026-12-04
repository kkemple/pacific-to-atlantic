import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";

test("src/env.d.ts is absent", () => {
  assert.equal(existsSync("src/env.d.ts"), false);
});
