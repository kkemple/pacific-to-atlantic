import { readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";







const requiredIntegrationId = 15368;

type StatusCheck = { context: string; integration_id: number };
type RuleParameters = { strict_required_status_checks_policy: boolean; required_status_checks: StatusCheck[] };
type Rule = { type: string; parameters?: RuleParameters };
type RefName = { include: string[]; exclude: string[] };
type BypassActor = { actor_id: number; actor_type: string; bypass_mode: string };
type Ruleset = {
  id?: number;
  enforcement: string;
  target: string;
  conditions?: { ref_name?: RefName };
  bypass_actors?: BypassActor[];
  bypass_count?: number;
  rules?: Rule[];
};
type FetchInit = { method?: string; body?: string; headers?: Record<string, string> };
type FetchLike = (url: string, init?: FetchInit) => Promise<{ ok: boolean; status: number; text: () => Promise<string> }>;

function asObject(value: unknown): object {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("expected an object");
  return value;
}

function field(value: object, key: string): unknown {
  if (!Object.hasOwn(value, key)) return undefined;
  return Object.getOwnPropertyDescriptor(value, key)?.value;
}

function fieldString(value: object, key: string): string {
  const found = field(value, key);
  return typeof found === "string" ? found : "";
}

function fieldNumber(value: object, key: string): number | undefined {
  const found = field(value, key);
  return typeof found === "number" ? found : undefined;
}

function fieldObject(value: object, key: string): object | undefined {
  const found = field(value, key);
  if (!found || typeof found !== "object" || Array.isArray(found)) return undefined;
  return found;
}

function ruleFrom(value: object): Rule {
  const parameters = fieldObject(value, "parameters");
  const rule: Rule = { type: fieldString(value, "type") };
  if (!parameters) return rule;
  const checks: StatusCheck[] = [];
  const rawChecks = field(parameters, "required_status_checks");
  if (Array.isArray(rawChecks)) {
    for (const check of rawChecks) {
      if (!check || typeof check !== "object") continue;
      const context = fieldString(check, "context");
      const integration = fieldNumber(check, "integration_id");
      if (!context || integration === undefined) {
        checks.push({ context, integration_id: integration === undefined ? Number.NaN : integration });
        continue;
      }
      checks.push({ context, integration_id: integration });
    }
  }
  const strict = field(parameters, "strict_required_status_checks_policy");
  rule.parameters = {
    strict_required_status_checks_policy: strict === true,
    required_status_checks: checks,
  };
  return rule;
}

function rulesetFrom(value: object): Ruleset {
  const conditions = fieldObject(value, "conditions");
  const ref = conditions ? fieldObject(conditions, "ref_name") : undefined;
  const include: string[] = [];
  const exclude: string[] = [];
  if (ref) {
    const rawInclude = field(ref, "include");
    const rawExclude = field(ref, "exclude");
    if (Array.isArray(rawInclude)) {
      for (const pattern of rawInclude) if (typeof pattern === "string") include.push(pattern);
    }
    if (Array.isArray(rawExclude)) {
      for (const pattern of rawExclude) if (typeof pattern === "string") exclude.push(pattern);
    }
  }
  const ruleset: Ruleset = {
    enforcement: fieldString(value, "enforcement"),
    target: fieldString(value, "target"),
    conditions: { ref_name: { include, exclude } },
    rules: [],
  };
  const id = fieldNumber(value, "id");
  if (id !== undefined) ruleset.id = id;
  const rawActors = field(value, "bypass_actors");
  if (Array.isArray(rawActors)) {
    const actors: BypassActor[] = [];
    for (const actor of rawActors) {
      if (!actor || typeof actor !== "object") continue;
      actors.push({
        actor_id: fieldNumber(actor, "actor_id") ?? 0,
        actor_type: fieldString(actor, "actor_type"),
        bypass_mode: fieldString(actor, "bypass_mode"),
      });
    }
    ruleset.bypass_actors = actors;
  }
  return ruleset;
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

export function targetsDefault(ruleset: Ruleset, branch: string): boolean {
  if (ruleset.enforcement !== "active" || ruleset.target !== "branch") return false;
  const ref = ruleset.conditions && ruleset.conditions.ref_name;
  if (!ref || !Array.isArray(ref.include) || !Array.isArray(ref.exclude)) return false;
  const full = `refs/heads/${branch}`;
  const included = ref.include.some((pattern) => matchesRef(pattern, branch, full));
  const excluded = ref.exclude.some((pattern) => matchesRef(pattern, branch, full));
  return included && !excluded;
}

export function parseCiJobs(text: string): string[] {
  const jobs: string[] = [];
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

export function evaluate(defaultBranch: string, jobs: string[], rulesets: Ruleset[], branchRules: Rule[]): string[] {
  const reasons: string[] = [];
  if (!defaultBranch) reasons.push("default branch is missing");
  if (jobs.length === 0) reasons.push("ci.yml has no jobs");
  const targeting = rulesets.filter((ruleset) => targetsDefault(ruleset, defaultBranch));
  if (targeting.length === 0) reasons.push(`no active ruleset targets ${defaultBranch || "the default branch"}`);
  for (const ruleset of targeting) {
    const count = bypassCount(ruleset);
    if (count === undefined) reasons.push("bypass_actors was not returned");
    else if (count > 0) reasons.push("bypass actor is present");
  }
  const hasPullRequest = branchRules.some((rule) => rule.type === "pull_request");
  if (!hasPullRequest) reasons.push("pull_request rule is missing");
  let sawStatus = false;
  let strict = true;
  const contexts = new Set<string>();
  for (const rule of branchRules) {
    if (rule.type !== "required_status_checks") continue;
    sawStatus = true;
    const parameters = rule.parameters;
    if (!parameters || parameters.strict_required_status_checks_policy !== true) strict = false;
    const checks = parameters && parameters.required_status_checks;
    if (!Array.isArray(checks)) {
      strict = false;
      continue;
    }
    for (const check of checks) {
      if (!check.context) continue;
      contexts.add(check.context);
      if (check.integration_id !== requiredIntegrationId) {
        reasons.push(`integration_id must be 15368 for ${check.context}`);
      }
    }
  }
  if (!sawStatus) reasons.push("required_status_checks rule is missing");
  else if (!strict) reasons.push("strict status checks are off");
  const expected = new Set(jobs);
  const missing = jobs.filter((job) => !contexts.has(job));
  const extra = [...contexts].filter((context) => !expected.has(context));
  if (sawStatus && (missing.length > 0 || extra.length > 0)) {
    const parts: string[] = [];
    if (missing.length > 0) parts.push(`missing ${missing.join(", ")}`);
    if (extra.length > 0) parts.push(`extra ${extra.join(", ")}`);
    reasons.push(`required contexts differ from CI jobs: ${parts.join("; ")}`);
  }
  return reasons;
}

function apiBase(env: NodeJS.ProcessEnv): string {
  const configured = env.GITHUB_API_URL;
  if (!configured) return "https://api.github.com";
  return configured.replace(/\/$/, "");
}


function github(env: NodeJS.ProcessEnv, fetchImpl: FetchLike) {
  const token = env.GITHUB_TOKEN;
  const base = apiBase(env);
  async function request(pathname: string, init?: FetchInit): Promise<unknown> {
    if (!token) throw new Error("GITHUB_TOKEN is missing");
    const options: FetchInit = {
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "X-GitHub-Api-Version": "2026-03-10",
        "User-Agent": "check-branch-rules",
      },
    };
    if (init && init.method) options.method = init.method;
    if (init && init.body) options.body = init.body;
    const response = await fetchImpl(`${base}${pathname}`, options);
    const body = await response.text();
    if (!response.ok) throw new Error(`${response.status} ${pathname} ${body}`);
    return JSON.parse(body);
  }
  return { request };
}

async function ghPages(env: NodeJS.ProcessEnv, fetchImpl: FetchLike, pathname: string): Promise<unknown[]> {
  const { request } = github(env, fetchImpl);
  const rows: unknown[] = [];
  for (let page = 1; page <= 100; page += 1) {
    const join = pathname.includes("?") ? "&" : "?";
    const batch = await request(`${pathname}${join}per_page=100&page=${page}`);
    if (!Array.isArray(batch)) throw new Error(`${pathname} did not return a list`);
    rows.push(...batch);
    if (batch.length < 100) return rows;
  }
  throw new Error(`${pathname} did not finish paging`);
}

function bypassCount(ruleset: Ruleset): number | undefined {
  if (typeof ruleset.bypass_count === "number") return ruleset.bypass_count;
  if (Array.isArray(ruleset.bypass_actors)) return ruleset.bypass_actors.length;
  return undefined;
}

async function bypassActorsByRuleset(env: NodeJS.ProcessEnv, fetchImpl: FetchLike, owner: string, repo: string): Promise<Map<number, number>> {
  const { request } = github(env, fetchImpl);
  const parsed = asObject(await request("/graphql", {
    method: "POST",
    body: JSON.stringify({
      query:
        "query($owner:String!,$repo:String!){repository(owner:$owner,name:$repo){rulesets(first:100){pageInfo{hasNextPage}nodes{databaseId bypassActors(first:1){totalCount}}}}}",
      variables: { owner, repo },
    }),
  }));
  const errors = field(parsed, "errors");
  if (errors) throw new Error(`graphql ${JSON.stringify(errors)}`);
  const data = fieldObject(parsed, "data");
  const repositoryNode = data ? fieldObject(data, "repository") : undefined;
  const connection = repositoryNode ? fieldObject(repositoryNode, "rulesets") : undefined;
  const pageInfo = connection ? fieldObject(connection, "pageInfo") : undefined;
  const nodes = connection ? field(connection, "nodes") : undefined;
  if (!pageInfo || !Array.isArray(nodes)) throw new Error("graphql rulesets were not returned");
  if (field(pageInfo, "hasNextPage") === true) throw new Error("ruleset bypass query did not finish paging");
  const counts = new Map<number, number>();
  for (const node of nodes) {
    if (!node || typeof node !== "object") throw new Error("bypass actors were not returned");
    const databaseId = fieldNumber(node, "databaseId");
    const bypassActors = fieldObject(node, "bypassActors");
    const totalCount = bypassActors ? fieldNumber(bypassActors, "totalCount") : undefined;
    if (databaseId === undefined || totalCount === undefined) {
      throw new Error("bypass actors were not returned");
    }
    counts.set(databaseId, totalCount);
  }
  return counts;
}

async function loadRules(env: NodeJS.ProcessEnv, fetchImpl: FetchLike) {
  const slug = env.GITHUB_REPOSITORY;
  const parts = slug ? slug.split("/") : [];
  const owner = parts[0];
  const repo = parts[1];
  if (!owner || !repo || parts.length !== 2) throw new Error("GITHUB_REPOSITORY must be owner/repo");
  const { request } = github(env, fetchImpl);
  const repository = asObject(await request(`/repos/${owner}/${repo}`));
  const defaultBranch = fieldString(repository, "default_branch");
  if (!defaultBranch) throw new Error("default branch was not returned");
  const listed = await ghPages(env, fetchImpl, `/repos/${owner}/${repo}/rulesets?includes_parents=true&targets=branch`);
  const rulesets: Ruleset[] = [];
  let needsBypass = false;
  for (const item of listed) {
    if (!item || typeof item !== "object") throw new Error("ruleset was not an object");
    const id = fieldNumber(item, "id");
    if (id === undefined) throw new Error("ruleset id was not returned");
    const detail = asObject(await request(`/repos/${owner}/${repo}/rulesets/${id}?includes_parents=true`));
    const ruleset = rulesetFrom(detail);
    if (!Array.isArray(ruleset.bypass_actors) && Array.isArray(field(item, "bypass_actors"))) {
      const listedActors = field(item, "bypass_actors");
      if (Array.isArray(listedActors)) {
        const copied = rulesetFrom({ bypass_actors: listedActors, enforcement: ruleset.enforcement, target: ruleset.target }).bypass_actors;
        if (copied) ruleset.bypass_actors = copied;
      }
    }
    if (!Array.isArray(ruleset.bypass_actors)) needsBypass = true;
    rulesets.push(ruleset);
  }
  if (needsBypass) {
    const counts = await bypassActorsByRuleset(env, fetchImpl, owner, repo);
    for (const ruleset of rulesets) {
      if (Array.isArray(ruleset.bypass_actors)) continue;
      if (ruleset.id === undefined) throw new Error("bypass actors were not returned for ruleset");
      const count = counts.get(ruleset.id);
      if (count === undefined) throw new Error(`bypass actors were not returned for ruleset ${ruleset.id}`);
      ruleset.bypass_count = count;
    }
  }
  const rawBranchRules = await ghPages(
    env,
    fetchImpl,
    `/repos/${owner}/${repo}/rules/branches/${encodeURIComponent(defaultBranch)}`,
  );
  const branchRules: Rule[] = [];
  for (const item of rawBranchRules) {
    if (!item || typeof item !== "object") throw new Error("branch rule was not an object");
    branchRules.push(ruleFrom(item));
  }
  return { defaultBranch, rulesets, branchRules };
}

export async function checkRules(env: NodeJS.ProcessEnv, fetchImpl: FetchLike, jobs: string[]): Promise<string[]> {
  const loaded = await loadRules(env, fetchImpl);
  return evaluate(loaded.defaultBranch, jobs, loaded.rulesets, loaded.branchRules);
}

function readJobs() {
  const file = path.resolve(process.cwd(), ".github/workflows/ci.yml");
  const jobs = parseCiJobs(readFileSync(file, "utf8"));
  if (jobs.length === 0) throw new Error(`${file} has no jobs`);
  return jobs;
}

function runningAsScript() {
  const entry = process.argv[1];
  if (!entry) return false;
  return import.meta.url === pathToFileURL(path.resolve(entry)).href;
}

async function liveFetch(url: string, init?: FetchInit): Promise<{ ok: boolean; status: number; text: () => Promise<string> }> {
  const request: FetchInit = {};
  if (init && init.method) request.method = init.method;
  if (init && init.body) request.body = init.body;
  if (init && init.headers) request.headers = init.headers;
  const response = await fetch(url, request);
  return { ok: response.ok, status: response.status, text: () => response.text() };
}

async function main() {
  const jobs = readJobs();
  const reasons = await checkRules(process.env, liveFetch, jobs);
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
