import { readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

function stringList() {
  const items = [""];
  items.pop();
  return items;
}

function blankActor() {
  return { actor_id: 0, actor_type: "", bypass_mode: "" };
}

function blankCheck() {
  return { context: "" };
}

function blankRule() {
  return {
    type: "",
    parameters: {
      strict_required_status_checks_policy: false,
      required_status_checks: [blankCheck()],
    },
  };
}

function blankRules() {
  const rules = [blankRule()];
  rules.pop();
  return rules;
}

function blankRuleset() {
  const actors = [blankActor()];
  actors.pop();
  return {
    enforcement: "",
    target: "",
    conditions: { ref_name: { include: stringList(), exclude: stringList() } },
    bypass_actors: actors,
    rules: blankRules(),
  };
}

function blankRulesets() {
  const rows = [blankRuleset()];
  rows.pop();
  return rows;
}

function globMatch(pattern = "", value = "") {
  let body = "";
  for (const char of pattern) {
    if (char === "*") body += ".*";
    else if (char === "?") body += ".";
    else body += char.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${body}$`).test(value);
}

function matchesRef(pattern = "", branch = "", full = "") {
  if (pattern === "~DEFAULT_BRANCH" || pattern === "~ALL") return true;
  if (pattern === full || pattern === branch) return true;
  return globMatch(pattern, full);
}

export function targetsDefault(ruleset = blankRuleset(), branch = "") {
  if (ruleset.enforcement !== "active" || ruleset.target !== "branch") return false;
  const ref = ruleset.conditions && ruleset.conditions.ref_name;
  if (!ref || !Array.isArray(ref.include) || !Array.isArray(ref.exclude)) return false;
  const full = `refs/heads/${branch}`;
  const included = ref.include.some((pattern) => matchesRef(pattern, branch, full));
  const excluded = ref.exclude.some((pattern) => matchesRef(pattern, branch, full));
  return included && !excluded;
}

export function parseCiJobs(text = "") {
  const jobs = stringList();
  let inJobs = false;
  let current = "";
  let named = "";
  const flush = () => {
    if (!current) return;
    jobs.push(named || current);
    current = "";
    named = "";
  };
  for (const line of text.split(/\r?\n/)) {
    if (!inJobs) {
      if (/^jobs:\s*(?:#.*)?$/.test(line)) inJobs = true;
      continue;
    }
    if (/^\S/.test(line)) {
      flush();
      break;
    }
    const job = /^  ([A-Za-z0-9_-]+):\s*(?:#.*)?$/.exec(line);
    const id = job?.[1];
    if (id) {
      flush();
      current = id;
      continue;
    }
    const name = /^    name:\s*(.+?)\s*(?:#.*)?$/.exec(line);
    const label = name?.[1];
    if (label && current && !named) named = label.replace(/^["']|["']$/g, "");
  }
  flush();
  return jobs;
}

export function evaluate(defaultBranch = "", jobs = stringList(), rulesets = blankRulesets(), branchRules = blankRules()) {
  const reasons = stringList();
  if (!defaultBranch) reasons.push("default branch is missing");
  if (jobs.length === 0) reasons.push("ci.yml has no jobs");
  const targeting = rulesets.filter((ruleset) => targetsDefault(ruleset, defaultBranch));
  if (targeting.length === 0) reasons.push(`no active ruleset targets ${defaultBranch || "the default branch"}`);
  for (const ruleset of targeting) {
    if (!Array.isArray(ruleset.bypass_actors)) reasons.push("bypass_actors was not returned");
    else if (ruleset.bypass_actors.length > 0) reasons.push("bypass actor is present");
  }
  const hasPullRequest = branchRules.some((rule) => rule.type === "pull_request");
  if (!hasPullRequest) reasons.push("pull_request rule is missing");
  let sawStatus = false;
  let strict = true;
  const contexts = new Set(stringList());
  for (const rule of branchRules) {
    if (rule.type !== "required_status_checks") continue;
    sawStatus = true;
    const parameters = rule.parameters;
    if (!parameters || parameters.strict_required_status_checks_policy !== true) strict = false;
    const checks = parameters && parameters.required_status_checks;
    if (!Array.isArray(checks)) strict = false;
    else {
      for (const check of checks) {
        if (check.context) contexts.add(check.context);
      }
    }
  }
  if (!sawStatus) reasons.push("required_status_checks rule is missing");
  else if (!strict) reasons.push("strict status checks are off");
  const expected = new Set(jobs);
  const missing = jobs.filter((job) => !contexts.has(job));
  const extra = [...contexts].filter((context) => !expected.has(context));
  if (sawStatus && (missing.length > 0 || extra.length > 0)) {
    reasons.push(`required contexts differ from CI jobs: missing ${missing.join(", ")}; extra ${extra.join(", ")}`);
  }
  return reasons;
}

function apiBase() {
  const configured = process.env.GITHUB_API_URL;
  if (!configured) return "https://api.github.com";
  return configured.replace(/\/$/, "");
}

async function gh(pathname = "") {
  const token = process.env.GITHUB_TOKEN;
  if (!token) throw new Error("GITHUB_TOKEN is missing");
  const response = await fetch(`${apiBase()}${pathname}`, {
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": "2026-03-10",
      "User-Agent": "check-branch-rules",
    },
  });
  const body = await response.text();
  if (!response.ok) throw new Error(`${response.status} ${pathname} ${body}`);
  return JSON.parse(body);
}

async function ghPages(pathname = "") {
  const rows = [];
  for (let page = 1; page <= 100; page += 1) {
    const join = pathname.includes("?") ? "&" : "?";
    const batch = await gh(`${pathname}${join}per_page=100&page=${page}`);
    if (!Array.isArray(batch)) throw new Error(`${pathname} did not return a list`);
    rows.push(...batch);
    if (batch.length < 100) return rows;
  }
  throw new Error(`${pathname} did not finish paging`);
}

function repoSlug() {
  const slug = process.env.GITHUB_REPOSITORY;
  const parts = slug ? slug.split("/") : [];
  const owner = parts[0];
  const repo = parts[1];
  if (!owner || !repo || parts.length !== 2) throw new Error("GITHUB_REPOSITORY must be owner/repo");
  return { owner, repo };
}

function readJobs() {
  const file = path.resolve(process.cwd(), ".github/workflows/ci.yml");
  const jobs = parseCiJobs(readFileSync(file, "utf8"));
  if (jobs.length === 0) throw new Error(`${file} has no jobs`);
  return jobs;
}

async function graphql(query = "", variables = {}) {
  const token = process.env.GITHUB_TOKEN;
  if (!token) throw new Error("GITHUB_TOKEN is missing");
  const response = await fetch(`${apiBase()}/graphql`, {
    method: "POST",
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "User-Agent": "check-branch-rules",
    },
    body: JSON.stringify({ query, variables }),
  });
  const body = await response.text();
  if (!response.ok) throw new Error(`${response.status} /graphql ${body}`);
  const parsed = JSON.parse(body);
  if (parsed.errors) throw new Error(`graphql ${JSON.stringify(parsed.errors)}`);
  return parsed.data;
}

async function bypassActorsByRuleset(owner = "", repo = "") {
  const data = await graphql(
    "query($owner:String!,$repo:String!){repository(owner:$owner,name:$repo){rulesets(first:100){pageInfo{hasNextPage}nodes{databaseId bypassActors(first:1){totalCount}}}}}",
    { owner, repo },
  );
  const connection = data && data.repository && data.repository.rulesets;
  if (!connection || !connection.pageInfo || !Array.isArray(connection.nodes)) {
    throw new Error("graphql rulesets were not returned");
  }
  if (connection.pageInfo.hasNextPage) throw new Error("ruleset bypass query did not finish paging");
  const counts = new Map();
  for (const node of connection.nodes) {
    if (typeof node.databaseId !== "number" || !node.bypassActors || typeof node.bypassActors.totalCount !== "number") {
      throw new Error("bypass actors were not returned");
    }
    const actors = [];
    for (let index = 0; index < node.bypassActors.totalCount; index += 1) actors.push(blankActor());
    counts.set(node.databaseId, actors);
  }
  return counts;
}

async function loadRules() {
  const { owner, repo } = repoSlug();
  const repository = await gh(`/repos/${owner}/${repo}`);
  const defaultBranch = repository.default_branch;
  if (typeof defaultBranch !== "string" || !defaultBranch) throw new Error("default branch was not returned");
  const listed = await ghPages(`/repos/${owner}/${repo}/rulesets?includes_parents=true&targets=branch`);
  const rulesets = [];
  let needsBypass = false;
  for (const item of listed) {
    const id = item.id;
    if (typeof id !== "number") throw new Error("ruleset id was not returned");
    const detail = await gh(`/repos/${owner}/${repo}/rulesets/${id}?includes_parents=true`);
    if (!Array.isArray(detail.bypass_actors) && Array.isArray(item.bypass_actors)) {
      detail.bypass_actors = item.bypass_actors;
    }
    if (!Array.isArray(detail.bypass_actors)) needsBypass = true;
    rulesets.push(detail);
  }
  if (needsBypass) {
    const counts = await bypassActorsByRuleset(owner, repo);
    for (const ruleset of rulesets) {
      if (Array.isArray(ruleset.bypass_actors)) continue;
      const actors = counts.get(ruleset.id);
      if (!actors) throw new Error(`bypass actors were not returned for ruleset ${ruleset.id}`);
      ruleset.bypass_actors = actors;
    }
  }
  const branchRules = await ghPages(`/repos/${owner}/${repo}/rules/branches/${encodeURIComponent(defaultBranch)}`);
  return { defaultBranch, rulesets, branchRules };
}

function runningAsScript() {
  const entry = process.argv[1];
  if (!entry) return false;
  return import.meta.url === pathToFileURL(path.resolve(entry)).href;
}

async function main() {
  const jobs = readJobs();
  const loaded = await loadRules();
  const reasons = evaluate(loaded.defaultBranch, jobs, loaded.rulesets, loaded.branchRules);
  if (reasons.length === 0) {
    console.log(`branch rules match ${jobs.join(", ")}`);
    return;
  }
  for (const reason of reasons) console.error(reason);
  process.exit(1);
}

if (runningAsScript()) {
  main().then(
    () => {},
    (error) => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exit(1);
    },
  );
}
