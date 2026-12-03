import { adminConfigured, readSession } from "./auth";
import { isAdminPath, isLoginPath, normalizePath } from "./path";

/** Fail closed: admin routes need a configured server and a valid session. */
export function adminGate(request: Request, pathname: string): Response | null {
  if (!isAdminPath(pathname) || isLoginPath(pathname)) return null;
  if (adminConfigured() && readSession(request)) return null;

  const headers = new Headers({
    "Cache-Control": "no-store",
    "X-Robots-Tag": "noindex, nofollow",
  });
  const path = normalizePath(pathname);
  if (path.startsWith("/api/") && request.headers.get("sec-fetch-dest") !== "document") {
    return new Response("Unauthorized", { status: 401, headers });
  }
  headers.set("Location", "/admin/login");
  return new Response(null, { status: 303, headers });
}
