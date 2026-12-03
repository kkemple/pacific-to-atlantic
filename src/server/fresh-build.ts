import { existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

/** A source file newer than every file in dist means `npm test` would exercise a stale build. */
export function staleSource(inputs: string[], distDir: string): string | null {
  const sources = inputs.flatMap(listInput);
  const label = sources[0] ?? inputs[0] ?? distDir;
  if (!existsSync(distDir)) return label;
  const built = walk(distDir);
  if (built.length === 0) return label;
  let builtAt = 0;
  for (const file of built) {
    const mtime = statSync(file).mtimeMs;
    if (mtime > builtAt) builtAt = mtime;
  }
  for (const file of sources) {
    if (statSync(file).mtimeMs > builtAt) return file;
  }
  return null;
}

export function projectInputs(root = process.cwd()): string[] {
  return ["src", "astro.config.ts", "package.json", "tsconfig.json"].map((name) => path.join(root, name));
}

function listInput(input: string): string[] {
  if (!existsSync(input)) return [];
  return statSync(input).isDirectory() ? walk(input) : [input];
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
