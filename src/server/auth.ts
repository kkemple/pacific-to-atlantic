import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { loadDotEnv } from "./env";
import { privateStore } from "./store";
import { isHttps } from "./http";

loadDotEnv();

const COOKIE = "pta_session";
const MAX_AGE_SECONDS = 60 * 60 * 24 * 14;
const WINDOW_MS = 15 * 60 * 1000;
const FAILURE_LIMIT = 8;

let sleeper: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function setSleeperForTests(fn: (ms: number) => Promise<void>): void {
  sleeper = fn;
}

function envValue(name: string): string {
  const fromProcess = process.env[name]?.trim() ?? "";
  if (fromProcess) return fromProcess;
  const meta = import.meta as ImportMeta & { env?: Record<string, string | undefined> };
  return meta.env?.[name]?.trim() ?? "";
}

export function adminPassword(): string | null {
  const value = envValue("ADMIN_PASSWORD");
  return value ? value : null;
}

export function sessionSecret(): string | null {
  const value = envValue("SESSION_SECRET");
  return value.length >= 16 ? value : null;
}

export function adminConfigured(): boolean {
  return adminPassword() !== null && sessionSecret() !== null;
}

export function signSession(exp: number): string | null {
  const secret = sessionSecret();
  if (!secret) return null;
  const payload = Buffer.from(JSON.stringify({ exp }), "utf8").toString("base64url");
  const sig = createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

export function readSession(request: Request, now = Date.now()): { exp: number } | null {
  if (!sessionSecret()) return null;
  const token = cookieValue(request, COOKIE);
  if (!token) return null;
  const dot = token.lastIndexOf(".");
  if (dot <= 0) return null;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const secret = sessionSecret();
  if (!secret || !payload || !sig) return null;
  const expected = createHmac("sha256", secret).update(payload).digest("base64url");
  const left = createHash("sha256").update(sig).digest();
  const right = createHash("sha256").update(expected).digest();
  if (!timingSafeEqual(left, right)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { exp?: unknown };
    if (typeof parsed.exp !== "number" || !Number.isFinite(parsed.exp) || parsed.exp <= now) return null;
    return { exp: parsed.exp };
  } catch {
    return null;
  }
}

export function passwordMatches(input: string): boolean {
  const expected = adminPassword();
  if (expected === null) return false;
  const left = createHash("sha256").update(input).digest();
  const right = createHash("sha256").update(expected).digest();
  return timingSafeEqual(left, right);
}

export function sessionCookie(token: string, request: Request): string {
  return serializeCookie(token, MAX_AGE_SECONDS, request);
}

export function clearSessionCookie(request: Request): string {
  return serializeCookie("", 0, request);
}

function serializeCookie(token: string, maxAge: number, request: Request): string {
  const parts = [`${COOKIE}=${token}`, "HttpOnly", "Path=/", "SameSite=Lax", `Max-Age=${maxAge}`];
  if (isHttps(request)) parts.push("Secure");
  return parts.join("; ");
}

export async function loginBlocked(ip: string, now = Date.now()): Promise<boolean> {
  const recent = await readFailures(throttleKey(ip), now);
  return recent.length >= FAILURE_LIMIT;
}

export async function noteLoginFailure(ip: string, now = Date.now()): Promise<number> {
  const key = throttleKey(ip);
  // Read-modify-write. Netlify Blobs can compare-and-set with onlyIfMatch / onlyIfNew,
  // and a lost etag is retried. A backend that returns an empty etag cannot do that
  // and the write is last-write-wins for this counter.
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const record = await privateStore().getTextRecord(key);
    const recent = failuresFrom(record?.text ?? null, now);
    recent.push(now);
    const ok = await privateStore().compareAndSetText(key, JSON.stringify({ at: recent }), record?.etag ?? null);
    if (ok) return Math.min(2000, 300 * recent.length);
  }
  return 2000;
}

export async function clearLoginFailures(ip: string): Promise<void> {
  await privateStore().delete(throttleKey(ip));
}

export async function sleepMs(ms: number): Promise<void> {
  if (ms > 0) await sleeper(ms);
}

async function readFailures(key: string, now: number): Promise<number[]> {
  const record = await privateStore().getTextRecord(key);
  return failuresFrom(record?.text ?? null, now);
}

function failuresFrom(raw: string | null, now: number): number[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as { at?: unknown };
    if (!Array.isArray(parsed.at)) return [];
    return parsed.at.filter((value): value is number => typeof value === "number" && now - value < WINDOW_MS);
  } catch {
    return [];
  }
}

function throttleKey(ip: string): string {
  const secret = sessionSecret() ?? "off";
  const hash = createHash("sha256").update(`${secret}:${ip}`).digest("hex").slice(0, 32);
  return `throttle/${hash}`;
}

function cookieValue(request: Request, name: string): string | null {
  const header = request.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const [rawName, ...rest] = part.trim().split("=");
    if (rawName === name) return rest.join("=");
  }
  return null;
}
