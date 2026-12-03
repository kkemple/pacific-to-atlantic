import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

let loadedDefault = false;

/**
 * Copy `.env` into process.env when the shell did not set the key.
 * Vite exposes those values on import.meta.env, which this server code does not read.
 */
export function loadDotEnv(file?: string): void {
  const target = file ?? path.join(process.cwd(), ".env");
  if (file === undefined) {
    if (loadedDefault) return;
    loadedDefault = true;
  }
  if (!existsSync(target)) return;
  const text = readFileSync(target, "utf8");
  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const stripped = line.startsWith("export ") ? line.slice(7).trim() : line;
    const eq = stripped.indexOf("=");
    if (eq <= 0) continue;
    const key = stripped.slice(0, eq).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    let value = stripped.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}
