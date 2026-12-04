import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const packageName = /^@?[a-z0-9][\w.-]*(?:\/[\w.-]+)?$/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function packageMap(value: unknown): Record<string, string> {
  if (!isRecord(value)) return {};
  const out: Record<string, string> = {};
  for (const [key, item] of Object.entries(value)) {
    if (typeof item === "string") out[key] = item;
  }
  return out;
}

test("README dependencies match package.json", () => {
  const readme = readFileSync("README.md", "utf8");
  const parsed: unknown = JSON.parse(readFileSync("package.json", "utf8"));
  assert.ok(isRecord(parsed), "package.json was not an object");
  const pkg = parsed;
  const start = readme.search(/(^|\n)## Dependencies\n/);
  assert.notEqual(start, -1, "README is missing a ## Dependencies section");
  const body = readme.slice(start).replace(/^(?:.|\n)*?## Dependencies\n/, "");
  const next = body.search(/\n## [^#\n]/);
  const section = next === -1 ? body : body.slice(0, next);
  const bullets = section.split("\n").filter((line) => line.startsWith("- "));
  assert.ok(bullets.length > 0, "README Dependencies section has no package list");
  const names: string[] = [];
  for (const bullet of bullets) {
    const head = bullet.split("—")[0] ?? "";
    const found = [...head.matchAll(/`([^`]+)`/g)].map((match) => match[1]?.trim() ?? "");
    assert.ok(found.length > 0, `README dependency bullet has no package name: ${bullet}`);
    for (const token of found) {
      assert.match(token, packageName, `README dependency is not a package name: ${token}`);
      names.push(token);
    }
  }
  const dependencies = packageMap(pkg.dependencies);
  const devDependencies = packageMap(pkg.devDependencies);
  const installed = new Set([...Object.keys(dependencies), ...Object.keys(devDependencies)]);
  const missing = names.filter((name) => !installed.has(name));
  assert.deepEqual(missing, [], `README names packages that are not installed: ${missing.join(", ")}`);
  const undocumented = Object.keys(dependencies).filter((name) => !names.includes(name));
  assert.deepEqual(undocumented, [], `runtime dependencies missing from README: ${undocumented.join(", ")}`);
});
