import assert from "node:assert/strict";
import { mkdtemp, mkdir, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { stalePage } from "../src/server/fresh-build.ts";

test("stalePage fails when dist is missing or older than a page", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "pta-fresh-"));
  const pages = path.join(root, "pages");
  const dist = path.join(root, "dist");
  await mkdir(pages);
  await mkdir(dist);
  const page = path.join(pages, "index.astro");
  const built = path.join(dist, "built.txt");
  await writeFile(page, "page");
  await writeFile(built, "built");
  const older = new Date(Date.now() - 60_000);
  const newer = new Date(Date.now() + 60_000);
  await utimes(built, older, older);
  await utimes(page, newer, newer);
  assert.equal(stalePage(pages, dist), page);
  await utimes(page, older, older);
  await utimes(built, newer, newer);
  assert.equal(stalePage(pages, dist), null);
  const missing = stalePage(pages, path.join(root, "missing"));
  assert.equal(missing, page);
});
