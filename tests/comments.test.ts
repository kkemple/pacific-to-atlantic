import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

const script = path.resolve("scripts/check-no-comments.mjs");
const fixtures = path.resolve("tests/fixtures/comments");

function run(files: string[]) {
  return spawnSync(process.execPath, [script, ...files], { encoding: "utf8" });
}

test("tracked files have no comments", () => {
  const result = run([]);
  assert.equal(result.status, 0, result.stderr);
});

test("fixtures cover comments and false positives", async () => {
  const names = (await readdir(fixtures)).filter((name) => name.endsWith(".txt")).sort();
  assert.ok(names.some((name) => name.startsWith("fail.")));
  assert.ok(names.some((name) => name.startsWith("pass.")));
  const dir = await mkdtemp(path.join(tmpdir(), "nocomments-"));
  try {
    for (const name of names) {
      const match = /^(fail|pass)\.(\d+)\.[^.]+\.(.+)\.txt$/.exec(name);
      assert.ok(match, name);
      const kind = match[1];
      const lineNo = match[2];
      const ext = match[3];
      if (kind === undefined || lineNo === undefined || ext === undefined) {
        throw new Error(name);
      }
      const body = await readFile(path.join(fixtures, name), "utf8");
      const leaf = ext.startsWith("env") ? `.${ext}` : `sample.${ext}`;
      const sample = path.join(dir, leaf);
      await writeFile(sample, body);
      const result = run([sample]);
      if (kind === "pass") {
        assert.equal(result.status, 0, `${name}\n${result.stderr}`);
      } else {
        assert.equal(result.status, 1, name);
        assert.ok(result.stderr.includes(`${sample}:${lineNo}`), `${name}\n${result.stderr}`);
      }
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
