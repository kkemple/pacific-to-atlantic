import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { checkRules, evaluate, parseCiJobs } from "../scripts/check-branch-rules.ts";

const root = dirname(fileURLToPath(import.meta.url));
const fixtures = join(root, "fixtures/branch-rules");
const jobs = ["comments", "check", "typecheck", "test", "build", "branch-rules"];

test("branch rule decisions", () => {
  const names = readdirSync(fixtures).filter((name) => name.endsWith(".json")).sort();
  assert.ok(names.length >= 15);
  for (const name of names) {
    const fixture = JSON.parse(readFileSync(join(fixtures, name), "utf8"));
    const reasons = evaluate(fixture.defaultBranch, fixture.jobs, fixture.rulesets, fixture.branchRules);
    assert.deepEqual(reasons, fixture.expect, name);
  }
});

test("ci.yml jobs are read from the workflow", () => {
  const parsed = parseCiJobs(readFileSync(join(root, "../.github/workflows/ci.yml"), "utf8"));
  assert.deepEqual(parsed, jobs);
});

test("a job name overrides the id", () => {
  const parsed = parseCiJobs("name: CI\n\njobs:\n  check:\n    name: displayed\n    runs-on: ubuntu-latest\n");
  assert.deepEqual(parsed, ["displayed"]);
});

function statusChecks() {
  return jobs.map((context) => ({ context, integration_id: 15368 }));
}

function response(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(body),
  };
}

function liveFetch(totalCount: number | undefined, options: { status?: number; graphqlErrors?: boolean; hasNextPage?: boolean } = {}) {
  const ruleset = {
    id: 7,
    enforcement: "active",
    target: "branch",
    conditions: { ref_name: { include: ["~DEFAULT_BRANCH"], exclude: [] } },
    rules: [],
  };
  return async (url: string) => {
    if (options.status && options.status >= 400 && url.includes("/repos/o/r") && !url.includes("/rules")) {
      return response(options.status, { message: "nope" });
    }
    if (url.endsWith("/repos/o/r") || url.includes("/repos/o/r?")) return response(200, { default_branch: "main" });
    if (url.includes("/rulesets?") && !url.includes("/rulesets/")) return response(200, [{ id: 7 }]);
    if (url.includes("/rulesets/7")) return response(200, ruleset);
    if (url.includes("/rules/branches/")) {
      return response(200, [
        { type: "pull_request", parameters: { strict_required_status_checks_policy: false, required_status_checks: [] } },
        {
          type: "required_status_checks",
          parameters: { strict_required_status_checks_policy: true, required_status_checks: statusChecks() },
        },
      ]);
    }
    if (url.endsWith("/graphql")) {
      if (options.graphqlErrors) return response(200, { errors: [{ message: "nope" }] });
      const bypassActors = totalCount === undefined ? {} : { totalCount };
      return response(200, {
        data: {
          repository: {
            rulesets: {
              pageInfo: { hasNextPage: options.hasNextPage === true },
              nodes: [{ databaseId: 7, bypassActors }],
            },
          },
        },
      });
    }
    return response(404, { message: url });
  };
}

const env = { GITHUB_TOKEN: "token", GITHUB_REPOSITORY: "o/r" };

test("graphql fallback with totalCount 0 passes", async () => {
  const reasons = await checkRules(env, liveFetch(0), jobs);
  assert.deepEqual(reasons, []);
});

test("graphql fallback with totalCount above 0 fails", async () => {
  const reasons = await checkRules(env, liveFetch(2), jobs);
  assert.deepEqual(reasons, ["bypass actor is present"]);
});

test("graphql fallback with totalCount missing fails", async () => {
  await assert.rejects(() => checkRules(env, liveFetch(undefined), jobs), /bypass actors were not returned/);
});

test("a non-2xx response fails", async () => {
  await assert.rejects(() => checkRules(env, liveFetch(0, { status: 403 }), jobs), /403 /);
});

test("a missing token fails", async () => {
  await assert.rejects(() => checkRules({ GITHUB_REPOSITORY: "o/r" }, liveFetch(0), jobs), /GITHUB_TOKEN is missing/);
});

test("graphql fallback with another ruleset page fails", async () => {
  await assert.rejects(
    () => checkRules(env, liveFetch(0, { hasNextPage: true }), jobs),
    /ruleset bypass query did not finish paging/,
  );
});

test("graphql errors fail", async () => {
  await assert.rejects(
    () => checkRules(env, liveFetch(0, { graphqlErrors: true }), jobs),
    (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.match(error.message, /^graphql /);
      assert.match(error.message, /nope/);
      return true;
    },
  );
});
