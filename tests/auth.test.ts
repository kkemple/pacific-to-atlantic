import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { readSession, setSleeperForTests, signSession } from "../src/server/auth";
import { adminGate } from "../src/server/gate";
import { dispatchAdmin } from "../src/server/handlers";
import { sameOrigin } from "../src/server/http";
import { formRequest, login, PASSWORD, SECRET, withStores } from "./helpers";

const sleeps: number[] = [];

beforeEach(() => {
  process.env.ADMIN_PASSWORD = PASSWORD;
  process.env.SESSION_SECRET = SECRET;
  process.env.PTA_STORE = "memory";
  sleeps.length = 0;
  setSleeperForTests(async (ms) => {
    sleeps.push(ms);
  });
});

afterEach(() => {
  delete process.env.ADMIN_PASSWORD;
  delete process.env.SESSION_SECRET;
  delete process.env.PTA_STORE;
  setSleeperForTests(async () => {});
});

describe("auth fail closed", { concurrency: false }, () => {
  test("missing password denies login and admin routes", async () => {
    delete process.env.ADMIN_PASSWORD;
    await withStores(async () => {
      const loginResponse = await dispatchAdmin(
        "login",
        formRequest("http://127.0.0.1/api/admin/login", { password: PASSWORD }),
      );
      assert.equal(loginResponse.status, 403);
      assert.equal(loginResponse.headers.get("set-cookie"), null);
      assert.match(await loginResponse.text(), /off/i);

      const settings = await dispatchAdmin(
        "settings",
        formRequest("http://127.0.0.1/api/admin/settings", { dek: "x" }),
      );
      assert.equal(settings.status, 401);

      const gate = adminGate(new Request("http://127.0.0.1/admin"), "/admin");
      assert.equal(gate?.status, 303);
      assert.equal(gate?.headers.get("location"), "/admin/login");

      const apiGate = adminGate(new Request("http://127.0.0.1/api/admin/private"), "/api/admin/private");
      assert.equal(apiGate?.status, 401);
    });
  });

  test("missing or short session secret denies login even with the right password", async () => {
    process.env.SESSION_SECRET = "short";
    await withStores(async () => {
      const response = await dispatchAdmin(
        "login",
        formRequest("https://trip.example/api/admin/login", { password: PASSWORD }),
      );
      assert.equal(response.status, 403);
      assert.equal(response.headers.get("set-cookie"), null);
    });
  });

  test("a forged or expired cookie is not a session", async () => {
    await withStores(async () => {
      const cookie = await login(await storesFromCurrent());
      const forged = `${cookie.slice(0, -1)}${cookie.endsWith("a") ? "b" : "a"}`;
      const forgedRequest = formRequest("http://127.0.0.1/api/admin/settings", { dek: "nope" }, { cookie: forged });
      const forgedResponse = await dispatchAdmin("settings", forgedRequest);
      assert.equal(forgedResponse.status, 401);

      const expired = signSession(Date.now() - 1000);
      assert.ok(expired);
      const expiredRequest = new Request("http://127.0.0.1/admin/budget", {
        headers: { cookie: `pta_session=${expired}` },
      });
      assert.equal(readSession(expiredRequest), null);
      assert.equal(adminGate(expiredRequest, "/admin/budget")?.status, 303);
    });
  });

  test("wrong password is rejected and slowed, then locked for a while", async () => {
    await withStores(async () => {
      const wrong = await dispatchAdmin(
        "login",
        formRequest("http://127.0.0.1/api/admin/login", { password: "nope" }),
      );
      assert.equal(wrong.status, 401);
      assert.ok((sleeps.at(-1) ?? 0) >= 300);

      for (let attempt = 0; attempt < 7; attempt += 1) {
        const again = await dispatchAdmin(
          "login",
          formRequest("http://127.0.0.1/api/admin/login", { password: "nope" }),
        );
        assert.equal(again.status, 401);
      }

      const locked = await dispatchAdmin(
        "login",
        formRequest("http://127.0.0.1/api/admin/login", { password: PASSWORD }),
      );
      assert.equal(locked.status, 429);
      assert.equal(locked.headers.get("set-cookie"), null);
    });
  });

  test("the right password sets an httpOnly cookie and later requests succeed", async () => {
    await withStores(async (stores) => {
      const response = await dispatchAdmin(
        "login",
        formRequest("https://trip.example/api/admin/login", { password: PASSWORD }),
      );
      assert.equal(response.status, 303);
      const cookie = response.headers.get("set-cookie") ?? "";
      assert.match(cookie, /pta_session=/);
      assert.match(cookie, /HttpOnly/i);
      assert.match(cookie, /SameSite=Lax/);
      assert.match(cookie, /Secure/);
      assert.match(cookie, /Path=\//);

      const cookiePair = cookie.split(";")[0] ?? "";
      const request = formRequest(
        "https://trip.example/api/admin/private",
        { ptoNote: "", departOn: "", returnOn: "", shipNote: "", carrierNote: "", dealerNote: "", flightNote: "" },
        { cookie: cookiePair },
      );
      const saved = await dispatchAdmin("private", request);
      assert.equal(saved.status, 303);
      assert.equal(saved.headers.get("location"), "/admin");
      const raw = await stores.privateStore.getText("state");
      assert.ok(raw);
    });
  });

  test("sameOrigin rejects Origin null and a foreign origin", async () => {
    const nullOrigin = new Request("https://trip.example/api/admin/login", {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        origin: "null",
      },
      body: new URLSearchParams({ password: "x" }),
    });
    const foreign = new Request("https://trip.example/api/admin/login", {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        origin: "https://evil.example",
      },
      body: new URLSearchParams({ password: "x" }),
    });
    assert.equal(sameOrigin(nullOrigin), false);
    assert.equal(sameOrigin(foreign), false);
    await withStores(async () => {
      assert.equal((await dispatchAdmin("login", nullOrigin)).status, 403);
      assert.equal((await dispatchAdmin("login", foreign)).status, 403);
    });
  });

  test("a cross-site post is rejected", async () => {
    await withStores(async (stores) => {
      const cookie = await login(stores);
      const headers = new Headers({
        "content-type": "application/x-www-form-urlencoded",
        origin: "https://evil.example",
        cookie,
      });
      const request = new Request("http://127.0.0.1/api/admin/settings", {
        method: "POST",
        headers,
        body: new URLSearchParams({ dek: "hijack" }),
      });
      const response = await dispatchAdmin("settings", request);
      assert.equal(response.status, 403);
    });
  });

  test("the public gate does not apply to the trip page", () => {
    delete process.env.ADMIN_PASSWORD;
    assert.equal(adminGate(new Request("http://127.0.0.1/"), "/"), null);
  });
});

async function storesFromCurrent() {
  const { createMemoryStores } = await import("../src/server/store");
  return createMemoryStores();
}
