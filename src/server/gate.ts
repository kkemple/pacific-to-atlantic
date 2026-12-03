import { adminConfigured, readSession } from "./auth";

/** Fail closed: admin routes need a configured server and a valid session. */
export function adminGate(request: Request, pathname: string): Response | null {
  const adminPage = pathname === "/admin" || pathname.startsWith("/admin/");
  const adminApi = pathname.startsWith("/api/admin");
  const loginPath = pathname === "/admin/login" || pathname === "/api/admin/login";
  if (!(adminPage || adminApi) || loginPath) return null;
  if (adminConfigured() && readSession(request)) return null;

  const headers = new Headers({
    "Cache-Control": "no-store",
    "X-Robots-Tag": "noindex, nofollow",
  });
  if (adminApi && request.headers.get("sec-fetch-dest") !== "document") {
    return new Response("Unauthorized", { status: 401, headers });
  }
  headers.set("Location", "/admin/login");
  return new Response(null, { status: 303, headers });
}
