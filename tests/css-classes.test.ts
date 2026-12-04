import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

test("every class in global.css is used in src", () => {
  const css = readFileSync("src/styles/global.css", "utf8");
  const used = usedClasses(walk("src").filter((file) => file !== "src/styles/global.css"));
  const missing = [...cssClasses(css)].filter((name) => !used.has(name)).sort();
  assert.deepEqual(missing, []);
});

function cssClasses(css: string): Set<string> {
  const names = new Set<string>();
  const withoutStrings = css.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, "''");
  for (const match of withoutStrings.matchAll(/\.(-?[_a-zA-Z][_a-zA-Z0-9-]*)/g)) {
    const name = match[1];
    if (name) names.add(name);
  }
  return names;
}

function usedClasses(files: string[]): Set<string> {
  const names = new Set<string>();
  const unions = stringUnions(files);
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    for (const match of source.matchAll(/\bclass=(?:"([^"]*)"|'([^']*)')/g)) {
      addTokens(names, match[1] ?? match[2] ?? "");
    }
    for (const match of source.matchAll(/\bclass:list=\{/g)) {
      const expr = readBalanced(source, match.index + match[0].length - 1);
      addQuoted(names, expr);
      for (const property of expr.matchAll(/\.([A-Za-z_][A-Za-z0-9_]*)/g)) {
        const union = property[1] ? unions.get(property[1]) : undefined;
        if (union) for (const name of union) names.add(name);
      }
    }
    for (const match of source.matchAll(/\bclass=\{`([^`]*)`\}/g)) {
      addTokens(names, (match[1] ?? "").replace(/\$\{[^}]*\}/g, " "));
    }
  }
  return names;
}

function stringUnions(files: string[]): Map<string, Set<string>> {
  const byType = new Map<string, Set<string>>();
  const fields: { name: string; typeName: string }[] = [];
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    for (const match of source.matchAll(/type\s+([A-Za-z0-9_]+)\s*=\s*([^;{]+);/g)) {
      const literals = quoted(match[2] ?? "");
      if (literals.length > 0 && match[1]) byType.set(match[1], new Set(literals));
    }
    for (const match of source.matchAll(/([A-Za-z_][A-Za-z0-9_]*)\s*:\s*([A-Za-z0-9_]+)\b/g)) {
      if (match[1] && match[2]) fields.push({ name: match[1], typeName: match[2] });
    }
  }
  const byField = new Map<string, Set<string>>();
  for (const field of fields) {
    const literals = byType.get(field.typeName);
    if (literals) byField.set(field.name, literals);
  }
  return byField;
}

function addTokens(names: Set<string>, value: string): void {
  for (const token of value.split(/\s+/)) if (token) names.add(token);
}

function addQuoted(names: Set<string>, value: string): void {
  for (const token of quoted(value)) names.add(token);
}

function quoted(value: string): string[] {
  return [...value.matchAll(/"([^"]+)"|'([^']+)'/g)].map((match) => match[1] ?? match[2] ?? "").filter(Boolean);
}

function readBalanced(source: string, open: number): string {
  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    const char = source[i];
    if (char === "{") depth += 1;
    if (char === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(open, i + 1);
    }
  }
  return source.slice(open);
}

function walk(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) files.push(...walk(full));
    else if (/\.(astro|ts|tsx|js|mjs|css)$/.test(entry)) files.push(full);
  }
  return files;
}
