import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { evaluate, parseCiJobs } from "../scripts/check-branch-rules.mjs";

const root = dirname(fileURLToPath(import.meta.url));
const fixtures = join(root, "fixtures/branch-rules");

test("branch rule decisions", () => {
  const names = readdirSync(fixtures).filter((name) => name.endsWith(".json")).sort();
  assert.ok(names.length >= 6);
  for (const name of names) {
    const fixture = JSON.parse(readFileSync(join(fixtures, name), "utf8"));
    const reasons = evaluate(fixture.defaultBranch, fixture.jobs, fixture.rulesets, fixture.branchRules);
    if (fixture.expect === "") assert.deepEqual(reasons, [], `${name}\n${reasons.join("\n")}`);
    else assert.ok(reasons.some((reason: string) => reason.includes(fixture.expect)), `${name}\n${reasons.join("\n")}`);
  }
});

test("ci.yml jobs are read from the workflow", () => {
  const jobs = parseCiJobs(readFileSync(join(root, "../.github/workflows/ci.yml"), "utf8"));
  assert.deepEqual(jobs, ["comments", "typecheck", "test", "build", "branch-rules"]);
});

test("a job name overrides the id", () => {
  const jobs = parseCiJobs("name: CI\n\njobs:\n  check:\n    name: displayed\n    runs-on: ubuntu-latest\n");
  assert.deepEqual(jobs, ["displayed"]);
});
