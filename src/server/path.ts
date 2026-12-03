export function normalizePath(input: string): string {
  let value = input.trim();
  if (!value.startsWith("/")) value = `/${value}`;
  try {
    value = decodeURIComponent(value);
  } catch {}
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
