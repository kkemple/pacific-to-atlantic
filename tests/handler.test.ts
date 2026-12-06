import assert from "node:assert/strict";
import { readdirSync, statSync } from "node:fs";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { createRouteSeed } from "../src/data/route";
import { dayPlans } from "../src/lib/itinerary";
import { viewPublic } from "../src/lib/publish";

const ADMIN_PATHS = ["/%61dmin", "/admin%2Froute", "/%2e%2e/admin", "//admin", "/ADMIN", "/admin/", "/%61dmin/import"];
const CANARIES = ["CANARY_DEALER", "CANARY_STAY", "1999-01-02", "CONF-9K2M-4410"];

type Handler = (request: Request, context?: unknown) => Promise<Response> | Response;

describe("built handler", { concurrency: false }, () => {
  let handler: Handler;
  let dataDir = "";
  const previous = {
    ADMIN_PASSWORD: process.env.ADMIN_PASSWORD,
    SESSION_SECRET: process.env.SESSION_SECRET,
    PTA_STORE: process.env.PTA_STORE,
    PTA_DATA_DIR: process.env.PTA_DATA_DIR,
    NETLIFY: process.env.NETLIFY,
    NETLIFY_BLOBS_CONTEXT: process.env.NETLIFY_BLOBS_CONTEXT,
  };

  before(async () => {
    dataDir = await mkdtemp(path.join(tmpdir(), "pta-handler-"));
    process.env.PTA_DATA_DIR = dataDir;
    delete process.env.PTA_STORE;
    delete process.env.NETLIFY;
    delete process.env.NETLIFY_BLOBS_CONTEXT;
    await mkdir(path.join(dataDir, "pta-private"), { recursive: true });
    await writeFile(
      path.join(dataDir, "pta-private", "state"),
      JSON.stringify({
        public: createRouteSeed(),
        private: {
          departOn: "1999-01-02",
          returnOn: "",
          shipNote: "",
          carrierNote: "",
          dealerNote: "CANARY_DEALER",
          flightNote: "",
          ptoNote: "",
          budget: [],
          checklist: [{ group: "", text: "CANARY_STAY", done: false, note: "" }],
          legs: {
            "sf-reno": {
              stay: "CANARY_STAY",
              on: "1999-01-02",
              dayNote: "",
              note: "",
              fuel: "",
              lodging: "",
              food: "",
              spent: "",
              reservation: { kind: "confirmed", confirmationNumber: "CONF-9K2M-4410" },
            },
          },
        },
      }),
    );
    const specifier: string = "../.netlify/v1/functions/ssr/ssr.mjs";
    const loaded: unknown = await import(specifier);
    if (!isHandlerModule(loaded)) throw new Error("missing handler");
    handler = loaded.default;
  });

  after(async () => {
    restore("ADMIN_PASSWORD", previous.ADMIN_PASSWORD);
    restore("SESSION_SECRET", previous.SESSION_SECRET);
    restore("PTA_STORE", previous.PTA_STORE);
    restore("PTA_DATA_DIR", previous.PTA_DATA_DIR);
    restore("NETLIFY", previous.NETLIFY);
    restore("NETLIFY_BLOBS_CONTEXT", previous.NETLIFY_BLOBS_CONTEXT);
    if (dataDir) await rm(dataDir, { recursive: true, force: true });
  });

  for (const configured of [false, true]) {
    test(`encoded admin paths are not 200 when env is ${configured ? "set" : "unset"}`, async () => {
      if (configured) {
        process.env.ADMIN_PASSWORD = "correct-horse-battery";
        process.env.SESSION_SECRET = "session-secret-for-tests";
      } else {
        delete process.env.ADMIN_PASSWORD;
        delete process.env.SESSION_SECRET;
      }
      for (const pathname of ADMIN_PATHS) {
        const response = await handler(new Request(`http://127.0.0.1${pathname}`), { ip: "203.0.113.5" });
        const body = await response.text();
        assert.notEqual(response.status, 200, `${pathname} -> ${response.status}`);
        assertNoCanaries(body, pathname);
      }
    });
  }

  test("admin and api responses send Referrer-Policy same-origin", async () => {
    delete process.env.ADMIN_PASSWORD;
    delete process.env.SESSION_SECRET;
    const page = await handler(new Request("http://127.0.0.1/admin/login"), { ip: "203.0.113.5" });
    await page.text();
    assert.equal(page.headers.get("referrer-policy"), "same-origin");
    const api = await handler(
      new Request("http://127.0.0.1/api/admin/login", {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          origin: "http://127.0.0.1",
        },
        body: new URLSearchParams({ password: "x" }),
      }),
      { ip: "203.0.113.5" },
    );
    await api.text();
    assert.equal(api.headers.get("referrer-policy"), "same-origin");
  });

  test("the hero nights figure counts every night in a stay", async () => {
    delete process.env.ADMIN_PASSWORD;
    delete process.env.SESSION_SECRET;
    const plans = dayPlans(viewPublic(createRouteSeed(), new Date("2027-01-01T18:00:00Z")).legs);
    const nights = plans.reduce((sum, plan) => sum + nightsInStay(plan.from, plan.through), 0);
    assert.equal(nights, 23);
    const response = await handler(new Request("http://127.0.0.1/"), { ip: "203.0.113.5" });
    const body = await response.text();
    assert.match(body, new RegExp(`Nights</span>\\s*<span class="figure-value">\\s*${nights}\\s*</span>`));
  });

  test("the fuel note keeps a space between its sentences", async () => {
    delete process.env.ADMIN_PASSWORD;
    delete process.env.SESSION_SECRET;
    const response = await handler(new Request("http://127.0.0.1/"), { ip: "203.0.113.5" });
    const body = await response.text();
    assert.match(body, /November 30, 2026\. 10 riding days need a fuel stop/);
  });

  test("the public page does not contain a liter tank", async () => {
    delete process.env.ADMIN_PASSWORD;
    delete process.env.SESSION_SECRET;
    const response = await handler(new Request("http://127.0.0.1/"), { ip: "203.0.113.5" });
    const body = (await response.text()).toLowerCase();
    assert.equal(/\b5\s*l\b/.test(body), false);
    assert.equal(body.includes("liter"), false);
  });

  test("every public page from src/pages is rendered and contains no private canaries", async () => {
    delete process.env.ADMIN_PASSWORD;
    delete process.env.SESSION_SECRET;
    const routes = discoverPublicRoutes();
    assert.ok(routes.some((item) => item.file === "index.astro"));
    assert.ok(routes.some((item) => item.file === "media/[id].ts"));
    assert.ok(routes.some((item) => item.file === "404.astro"));
    const rendered: string[] = [];
    for (const item of routes) {
      const response = await handler(new Request(`http://127.0.0.1${item.route}`), { ip: "203.0.113.5" });
      const body = await response.text();
      assertNoCanaries(body, item.route);
      rendered.push(item.file);
    }
    assert.deepEqual(rendered.sort(), routes.map((item) => item.file).sort());
  });
});

function nightsInStay(from: string, through: string): number {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${through}T00:00:00Z`);
  return Math.round((end - start) / 86_400_000) + 1;
}

function discoverPublicRoutes(): { file: string; route: string }[] {
  const root = path.resolve("src/pages");
  const found: { file: string; route: string }[] = [];
  for (const file of walk(root)) {
    const rel = path.relative(root, file).split(path.sep).join("/");
    if (rel.startsWith("admin/") || rel.startsWith("api/")) continue;
    if (!rel.endsWith(".astro") && !rel.endsWith(".ts")) continue;
    if (rel === "404.astro") {
      found.push({ file: rel, route: "/__no_such_public_page__" });
      continue;
    }
    let route = rel.replace(/\.(astro|ts)$/, "");
    if (route.endsWith("/index")) route = route.slice(0, -"/index".length);
    if (route === "index") route = "";
    route = route.replace(/\[[^\]]+\]/g, "00000000-0000-4000-8000-000000000099");
    found.push({ file: rel, route: `/${route}`.replaceAll(/\/{2,}/g, "/") });
  }
  return found;
}

function walk(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) files.push(...walk(full));
    else files.push(full);
  }
  return files;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isHandlerModule(value: unknown): value is { default: Handler } {
  return isRecord(value) && typeof value.default === "function";
}

function assertNoCanaries(body: string, pathname: string): void {
  for (const canary of CANARIES) {
    assert.equal(body.includes(canary), false, `${pathname} contains ${canary}`);
  }
}

function restore(name: string, value: string | undefined): void {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}
