import { defineMiddleware } from "astro:middleware";
import { loadDotEnv } from "./server/env";
import { adminGate } from "./server/gate";
import { isAdminPath, normalizePath } from "./server/path";

loadDotEnv();

export const onRequest = defineMiddleware(async (context, next) => {
  const pathname = new URL(context.request.url).pathname;
  const gated = adminGate(context.request, pathname);
  if (gated) return harden(pathname, gated);
  const response = await next();
  return harden(pathname, response);
});

function harden(pathname: string, response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [key, value] of securityHeaders(pathname)) headers.set(key, value);
  if (isAdminPath(normalizePath(pathname))) {
    headers.set("Cache-Control", "no-store");
    headers.set("X-Robots-Tag", "noindex, nofollow");
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function securityHeaders(pathname: string): Headers {
  const headers = new Headers();
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "no-referrer");
  headers.set("X-Frame-Options", "DENY");
  headers.set(
    "Content-Security-Policy",
    "default-src 'self'; img-src 'self'; style-src 'self'; font-src 'self'; script-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  );
  headers.set("Permissions-Policy", "geolocation=(), camera=(), microphone=()");
  if (isAdminPath(normalizePath(pathname))) {
    headers.set("X-Robots-Tag", "noindex, nofollow");
  }
  return headers;
}
