import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { loadDotEnv } from "../src/server/env";

test("loadDotEnv fills process.env from a file without overriding the shell", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "pta-env-"));
  const file = path.join(dir, "local.env");
  await writeFile(file, "PTA_FROM_FILE=from-file\nPTA_FROM_SHELL=from-file\n# comment\nexport PTA_EXPORTED=exported\n");
  process.env.PTA_FROM_SHELL = "from-shell";
  delete process.env.PTA_FROM_FILE;
  delete process.env.PTA_EXPORTED;
  loadDotEnv(file);
  assert.equal(process.env.PTA_FROM_FILE, "from-file");
  assert.equal(process.env.PTA_FROM_SHELL, "from-shell");
  assert.equal(process.env.PTA_EXPORTED, "exported");
  delete process.env.PTA_FROM_FILE;
  delete process.env.PTA_FROM_SHELL;
  delete process.env.PTA_EXPORTED;
});

test("src/env.d.ts is only the Astro client reference", () => {
  assert.equal(readFileSync("src/env.d.ts", "utf8"), '/// <reference types="astro/client" />\n');
});
