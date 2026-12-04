import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileKind, reportAstroNode } from "../scripts/check-no-comments.ts";

const script = path.resolve("scripts/check-no-comments.ts");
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

test("every scanned extension keeps its kind", () => {
  const kinds: Record<string, string> = {
    "a.ts": "code",
    "a.tsx": "code",
    "a.mts": "code",
    "a.cts": "code",
    "a.js": "code",
    "a.jsx": "code",
    "a.mjs": "code",
    "a.cjs": "code",
    "a.astro": "astro",
    "a.css": "css",
    "a.html": "html",
    "a.svg": "html",
    "a.xml": "html",
    "a.yml": "hash",
    "a.yaml": "hash",
    "a.toml": "hash",
    "a.json": "json",
    "a.md": "markdown",
    "a.xlsx": "binary",
    "a.png": "binary",
    "a.jpg": "binary",
    "a.jpeg": "binary",
    "a.webp": "binary",
    "a.gif": "binary",
    "a.ico": "binary",
    "a.woff": "binary",
    "a.woff2": "binary",
    "a.lockb": "binary",
    "a.txt": "data",
    "a.lock": "data",
    ".gitignore": "data",
    "package-lock.json": "data",
    ".env": "hash",
    ".env.example": "hash",
  };
  for (const [file, kind] of Object.entries(kinds)) {
    assert.equal(fileKind(file), kind, file);
  }
});

test("an unknown astro node kind fails", () => {
  const lines: number[] = [];
  reportAstroNode("\nx", { type: "NotARealNode", start: 1 }, (line) => {
    lines.push(line);
  });
  assert.deepEqual(lines, [2]);
});

test("a type assertion node fails", () => {
  const lines: number[] = [];
  reportAstroNode("\nx", { type: "TSTypeAssertion", start: 1 }, (line) => {
    lines.push(line);
  });
  assert.deepEqual(lines, [2]);
});

test("an expression container is scanned across its full range", () => {
  const text = `{"q" // c\n}`;
  const lines: number[] = [];
  reportAstroNode(text, { type: "JSXExpressionContainer", start: 0, end: text.length }, (line) => {
    lines.push(line);
  });
  assert.ok(lines.includes(1));
});

test("a spread attribute is scanned across its full range", () => {
  const text = "{...x!}";
  const lines: number[] = [];
  reportAstroNode(text, { type: "JSXSpreadAttribute", start: 0, end: text.length }, (line) => {
    lines.push(line);
  });
  assert.ok(lines.includes(1));
});

test("a spread child is scanned across its full range", () => {
  const text = "{...(x as any)}";
  const lines: number[] = [];
  reportAstroNode(text, { type: "JSXSpreadChild", start: 0, end: text.length }, (line) => {
    lines.push(line);
  });
  assert.ok(lines.includes(1));
});
