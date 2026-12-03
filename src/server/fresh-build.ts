import { existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

/** A page newer than every file in dist means `npm test` would exercise a stale build. */
export function stalePage(pagesDir: string, distDir: string): string | null {
  const pages = walk(pagesDir);
  if (!existsSync(distDir)) return pages[0] ?? pagesDir;
  const built = walk(distDir);
  if (built.length === 0) return pages[0] ?? pagesDir;
  let builtAt = 0;
  for (const file of built) {
    const mtime = statSync(file).mtimeMs;
    if (mtime > builtAt) builtAt = mtime;
  }
  for (const file of pages) {
    if (statSync(file).mtimeMs > builtAt) return file;
  }
  return null;
}

function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const files: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) files.push(...walk(full));
    else files.push(full);
  }
  return files;
}
