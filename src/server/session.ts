import { adminConfigured, readSession } from "./auth";
import { normalizePath } from "./path";

type SessionHost = {
  request: Request;
  redirect: (path: string) => Response;
};

/**
 * Page-level gate. Middleware also checks; this still runs so a path the
 * middleware fails to recognize cannot render an admin page.
 */
export function requireSession(astro: SessionHost): Response | null {
  if (adminConfigured() && readSession(astro.request)) return null;
  const path = normalizePath(new URL(astro.request.url).pathname);
  if (path.startsWith("/api/")) {
    return new Response("Unauthorized", {
      status: 401,
      headers: {
        "Cache-Control": "no-store",
        "Content-Type": "text/plain; charset=utf-8",
        "X-Robots-Tag": "noindex, nofollow",
      },
    });
  }
  return astro.redirect("/admin/login");
}
