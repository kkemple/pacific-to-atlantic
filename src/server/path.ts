/**
 * Decode once, collapse slashes, drop "." and "..", and lowercase.
 * Admin checks use this instead of the raw request path. Astro decodes before
 * it picks a page, so a literal "/admin" check misses "/%61dmin".
 */
export function normalizePath(input: string): string {
  let value = input.trim();
  if (!value.startsWith("/")) value = `/${value}`;
  try {
    value = decodeURIComponent(value);
  } catch {
    // A broken "%" stays in the string. It will not normalize to /admin.
  }
  value = value.replace(/\\/g, "/");
  const segments: string[] = [];
  for (const part of value.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") {
      segments.pop();
      continue;
    }
    segments.push(part);
  }
  return `/${segments.join("/")}`.toLowerCase();
}

export function isAdminPath(pathname: string): boolean {
  const path = normalizePath(pathname);
  return path === "/admin" || path.startsWith("/admin/") || path === "/api/admin" || path.startsWith("/api/admin/");
}

export function isLoginPath(pathname: string): boolean {
  const path = normalizePath(pathname);
  return path === "/admin/login" || path === "/api/admin/login";
}
