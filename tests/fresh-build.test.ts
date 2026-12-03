import assert from "node:assert/strict";
import { mkdtemp, mkdir, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { projectInputs, staleSource } from "../src/server/fresh-build.ts";

test("staleSource fails when dist is missing or older than a page", async () => {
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
  assert.equal(staleSource([pages], dist), page);
  await utimes(page, older, older);
  await utimes(built, newer, newer);
  assert.equal(staleSource([pages], dist), null);
  const missing = staleSource([pages], path.join(root, "missing"));
  assert.equal(missing, page);
});

test("projectInputs covers components, lib, server, and project config", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "pta-fresh-inputs-"));
  const required = ["src/components", "src/lib", "src/server", "astro.config.ts", "package.json", "tsconfig.json"];
  await mkdir(path.join(root, "src/pages"), { recursive: true });
  await mkdir(path.join(root, "src/components"), { recursive: true });
  await mkdir(path.join(root, "src/lib"), { recursive: true });
  await mkdir(path.join(root, "src/server"), { recursive: true });
  await mkdir(path.join(root, "dist"));
  const serverFile = path.join(root, "src/server/data.ts");
  const built = path.join(root, "dist/built.txt");
  await writeFile(path.join(root, "src/pages/index.astro"), "page");
  await writeFile(path.join(root, "src/components/Map.astro"), "component");
  await writeFile(path.join(root, "src/lib/format.ts"), "lib");
  await writeFile(serverFile, "server");
  await writeFile(path.join(root, "astro.config.ts"), "export default {};\n");
  await writeFile(path.join(root, "package.json"), "{}\n");
  await writeFile(path.join(root, "tsconfig.json"), "{}\n");
  await writeFile(built, "built");
  const inputs = projectInputs(root);
  for (const name of required) {
    assert.equal(covered(inputs, path.join(root, name)), true, name);
  }
  const older = new Date(Date.now() - 60_000);
  const newer = new Date(Date.now() + 60_000);
  for (const file of [
    built,
    path.join(root, "src/pages/index.astro"),
    path.join(root, "src/components/Map.astro"),
    path.join(root, "src/lib/format.ts"),
    path.join(root, "astro.config.ts"),
    path.join(root, "package.json"),
    path.join(root, "tsconfig.json"),
  ]) {
    await utimes(file, older, older);
  }
  await utimes(serverFile, newer, newer);
  assert.equal(staleSource(inputs, path.join(root, "dist")), serverFile);
});

function covered(inputs: string[], target: string): boolean {
  const abs = path.resolve(target);
  return inputs.some((input) => {
    const candidate = path.resolve(input);
    return abs === candidate || abs.startsWith(candidate + path.sep);
  });
}
