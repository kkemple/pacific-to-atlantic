import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { renderMapModule } from "../scripts/generate-map.ts";

test("the map generator matches the committed map", () => {
  const committed = readFileSync("src/data/us-map.ts", "utf8");
  const generated = renderMapModule();
  if (generated === committed) return;
  const generatedLines = generated.split("\n");
  const committedLines = committed.split("\n");
  const count = Math.max(generatedLines.length, committedLines.length);
  for (let i = 0; i < count; i += 1) {
    if (generatedLines[i] !== committedLines[i]) {
      assert.fail(`src/data/us-map.ts line ${i + 1}\n${generatedLines[i] ?? ""}\n${committedLines[i] ?? ""}`);
    }
  }
  assert.fail("src/data/us-map.ts does not match the generator");
});
