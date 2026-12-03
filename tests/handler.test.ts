import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { createRouteSeed } from "../src/data/route";

const ADMIN_PATHS = ["/%61dmin", "/admin%2Froute", "/%2e%2e/admin", "//admin", "/ADMIN", "/admin/", "/%61dmin/import"];
const PUBLIC_PATHS = ["/", "/no-such-page", "/media/00000000-0000-4000-8000-000000000099"];
const CANARIES = ["CANARY_DEALER", "CANARY_STAY", "1999-01-02"];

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
    await mkdir(path.join(dataDir, "pta-public"), { recursive: true });
    await mkdir(path.join(dataDir, "pta-private"), { recursive: true });
    await writeFile(path.join(dataDir, "pta-public", "trip"), JSON.stringify(createRouteSeed()));
    await writeFile(
      path.join(dataDir, "pta-private", "trip"),
      JSON.stringify({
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
          },
        },
      }),
    );
    const specifier: string = "../.netlify/v1/functions/ssr/ssr.mjs";
    const mod = (await import(specifier)) as { default: Handler };
    handler = mod.default;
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

  test("public routes rendered by the handler do not contain private canaries", async () => {
    delete process.env.ADMIN_PASSWORD;
    delete process.env.SESSION_SECRET;
    for (const pathname of PUBLIC_PATHS) {
      const response = await handler(new Request(`http://127.0.0.1${pathname}`), { ip: "203.0.113.5" });
      const body = await response.text();
      assertNoCanaries(body, pathname);
    }
  });
});

function assertNoCanaries(body: string, pathname: string): void {
  for (const canary of CANARIES) {
    assert.equal(body.includes(canary), false, `${pathname} contains ${canary}`);
  }
}

function restore(name: string, value: string | undefined): void {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}
