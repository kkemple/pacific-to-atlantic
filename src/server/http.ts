import { normalizePath } from "./path";

/**
 * Netlify's own client address only. X-Forwarded-For is not consulted; a caller can set it.
 * `clientAddress` is Astro's view of that same Netlify address (context.clientAddress).
 */
export function clientIp(request: Request, clientAddress?: string | null): string {
  const fromRuntime = clientAddress?.trim();
  if (fromRuntime) return fromRuntime;
  const netlifyIp = request.headers.get("x-nf-client-connection-ip")?.trim();
  if (netlifyIp) return netlifyIp;
  return "unknown";
}

export function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  let originUrl: URL;
  try {
    originUrl = new URL(origin);
  } catch {
    return false;
  }
  const requestUrl = new URL(request.url);
  const hostHeader = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  const host = hostHeader?.split(",")[0]?.trim() || requestUrl.host;
  const protoHeader = request.headers.get("x-forwarded-proto");
  const proto = protoHeader?.split(",")[0]?.trim() || requestUrl.protocol.replace(":", "");
  return originUrl.host === host && originUrl.protocol.replace(":", "") === proto;
}

export function isHttps(request: Request): boolean {
  const proto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  if (proto) return proto === "https";
  return new URL(request.url).protocol === "https:";
}

export function wantsDocument(request: Request): boolean {
  if (request.headers.get("sec-fetch-dest") === "document") return true;
  return request.headers.get("accept")?.includes("text/html") ?? false;
}

export function redirect(location: string, headers?: HeadersInit): Response {
  const next = new Headers(headers);
  next.set("Location", location);
  next.set("Cache-Control", "no-store");
  return new Response(null, { status: 303, headers: next });
}

export function safeAdminPath(value: FormDataEntryValue | null, fallback: string): string {
  if (typeof value !== "string") return fallback;
  if (value.includes("\\") || value.includes("\n")) return fallback;
  const queryIndex = value.indexOf("?");
  const rawPath = queryIndex === -1 ? value : value.slice(0, queryIndex);
  const query = queryIndex === -1 ? "" : value.slice(queryIndex);
  const path = normalizePath(rawPath);
  if (path !== "/admin" && !path.startsWith("/admin/")) return fallback;
  return `${path}${query}`;
}

export function textField(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
}
