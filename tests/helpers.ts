import { dispatchAdmin } from "../src/server/handlers";
import { createMemoryStores, runWithStores, type StorePair } from "../src/server/store";

export const PASSWORD = "correct-horse-battery";
export const SECRET = "session-secret-for-tests";

export function formRequest(
  url: string,
  fields: Record<string, string>,
  init?: { cookie?: string; https?: boolean; accept?: string },
): Request {
  const target = new URL(url);
  const headers = new Headers({
    "content-type": "application/x-www-form-urlencoded",
    origin: target.origin,
  });
  if (init?.cookie) headers.set("cookie", init.cookie);
  if (init?.accept) headers.set("accept", init.accept);
  return new Request(target, { method: "POST", headers, body: new URLSearchParams(fields) });
}

export async function withStores<T>(fn: (stores: StorePair) => Promise<T>): Promise<T> {
  const stores = createMemoryStores();
  return runWithStores(stores, () => fn(stores));
}

export async function login(stores: StorePair, url = "http://127.0.0.1/api/admin/login"): Promise<string> {
  const response = await runWithStores(stores, () =>
    dispatchAdmin("login", formRequest(url, { password: PASSWORD })),
  );
  const setCookie = response.headers.get("set-cookie");
  if (response.status !== 303 || !setCookie) {
    throw new Error(`login failed: ${response.status} ${await response.text()}`);
  }
  const pair = setCookie.split(";")[0];
  if (!pair) throw new Error("missing session cookie");
  return pair;
}
