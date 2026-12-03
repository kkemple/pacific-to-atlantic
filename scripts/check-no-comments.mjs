import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";

const codeExt = new Set([".ts", ".tsx", ".js", ".mjs", ".cjs", ".jsx", ".astro", ".html", ".css"]);
const hashExt = new Set([".yml", ".yaml", ".toml"]);
const locks = new Set([
  "package-lock.json",
  "npm-shrinkwrap.json",
  "yarn.lock",
  "pnpm-lock.yaml",
  "bun.lock",
  "bun.lockb",
]);
const regexWords = new Set([
  "return",
  "throw",
  "case",
  "else",
  "do",
  "typeof",
  "void",
  "delete",
  "in",
  "of",
  "instanceof",
  "await",
  "yield",
]);

function trackedFiles() {
  const out = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" });
  return out.split("\0").filter((part) => part !== "");
}

function baseName(file = "") {
  const slash = Math.max(file.lastIndexOf("/"), file.lastIndexOf("\\"));
  return slash === -1 ? file : file.slice(slash + 1);
}

function isEnvName(name = "") {
  return name === ".env" || name.startsWith(".env.");
}

function kindOf(file = "") {
  const name = baseName(file);
  if (locks.has(name)) return "";
  if (name.endsWith(".md") || name.endsWith(".mdx")) return "";
  if (isEnvName(name)) return "hash";
  const ext = path.extname(name).toLowerCase();
  if (hashExt.has(ext)) return "hash";
  if (ext === ".css") return "css";
  if (ext === ".html" || ext === ".astro") return ext.slice(1);
  if (codeExt.has(ext)) return "code";
  return "";
}

function isBinary(text = "") {
  const n = Math.min(text.length, 8000);
  for (let i = 0; i < n; i += 1) {
    if (text.charCodeAt(i) === 0) return true;
  }
  return false;
}

function isIdentStart(c = "") {
  const x = c.charCodeAt(0);
  return (x >= 65 && x <= 90) || (x >= 97 && x <= 122) || c === "_" || c === "$" || x > 127;
}

function isIdentPart(c = "") {
  const x = c.charCodeAt(0);
  return isIdentStart(c) || (x >= 48 && x <= 57);
}

function isSchemeUrl(text = "", i = 0) {
  if (i === 0 || text[i - 1] !== ":") return false;
  let j = i - 2;
  while (j >= 0) {
    const x = text.charCodeAt(j);
    const ok =
      (x >= 65 && x <= 90) ||
      (x >= 97 && x <= 122) ||
      (x >= 48 && x <= 57) ||
      text[j] === "+" ||
      text[j] === "." ||
      text[j] === "-";
    if (!ok) break;
    j -= 1;
  }
  const scheme = text.slice(j + 1, i - 1);
  if (!scheme) return false;
  const head = scheme.charCodeAt(0);
  return (head >= 65 && head <= 90) || (head >= 97 && head <= 122);
}

function allowedLine(slice = "") {
  if (!slice.startsWith("///")) return false;
  let i = 3;
  while (slice[i] === " " || slice[i] === "\t") i += 1;
  return slice.startsWith("<reference", i);
}

function lineEnd(text = "", i = 0) {
  const at = text.indexOf("\n", i);
  return at === -1 ? text.length : at;
}

function skipQuoted(text = "", i = 0, quote = "", state = { line: 0 }) {
  i += 1;
  while (i < text.length) {
    const c = text[i];
    if (c === "\n") state.line += 1;
    if (c === "\\") {
      i += 2;
      continue;
    }
    if (c === quote) return i + 1;
    i += 1;
  }
  return i;
}

function skipRegex(text = "", i = 0, state = { line: 0 }) {
  i += 1;
  let klass = false;
  while (i < text.length) {
    const c = text[i];
    if (c === "\n") {
      state.line += 1;
      i += 1;
      continue;
    }
    if (c === "\\") {
      i += 2;
      continue;
    }
    if (c === "[") klass = true;
    else if (c === "]" && klass) klass = false;
    else if (c === "/" && !klass) {
      i += 1;
      while (i < text.length) {
        const x = text.charCodeAt(i);
        const flag = (x >= 65 && x <= 90) || (x >= 97 && x <= 122);
        if (!flag) break;
        i += 1;
      }
      return i;
    }
    i += 1;
  }
  return i;
}

function skipNumber(text = "", i = 0) {
  if (text[i] === "0" && (text[i + 1] === "x" || text[i + 1] === "X" || text[i + 1] === "b" || text[i + 1] === "B" || text[i + 1] === "o" || text[i + 1] === "O")) {
    i += 2;
    while (i < text.length) {
      const x = text.charCodeAt(i);
      const hex = (x >= 48 && x <= 57) || (x >= 65 && x <= 70) || (x >= 97 && x <= 102) || text[i] === "_";
      if (!hex) break;
      i += 1;
    }
    return i;
  }
  if (text[i] === ".") i += 1;
  while (isDigit(text, i)) i += 1;
  if (text[i] === ".") {
    i += 1;
    while (isDigit(text, i)) i += 1;
  }
  if (text[i] === "e" || text[i] === "E") {
    i += 1;
    if (text[i] === "+" || text[i] === "-") i += 1;
    while (isDigit(text, i)) i += 1;
  }
  if (text[i] === "n") i += 1;
  return i;
}

function scanCode(text = "", state = { i: 0, line: 1 }, report = (line = 0) => { void line; }, inExpr = false) {
  let expectRegex = true;
  let depth = inExpr ? 1 : 0;
  while (state.i < text.length) {
    const c = text[state.i];
    if (c === undefined) break;
    if (c === "\n") {
      state.line += 1;
      state.i += 1;
      continue;
    }
    if (c === " " || c === "\t" || c === "\r") {
      state.i += 1;
      continue;
    }
    if (c === "/" && text[state.i + 1] === "/") {
      if (isSchemeUrl(text, state.i)) {
        state.i += 2;
        expectRegex = false;
        continue;
      }
      const end = lineEnd(text, state.i);
      if (!allowedLine(text.slice(state.i, end))) report(state.line);
      state.i = end;
      expectRegex = true;
      continue;
    }
    if (c === "/" && text[state.i + 1] === "*") {
      const startLine = state.line;
      state.i += 2;
      while (state.i < text.length && !(text[state.i] === "*" && text[state.i + 1] === "/")) {
        if (text[state.i] === "\n") state.line += 1;
        state.i += 1;
      }
      const stop = state.i + (state.i < text.length ? 2 : 0);
      report(startLine);
      state.i = stop;
      expectRegex = true;
      continue;
    }
    if (c === "/" && expectRegex && text[state.i + 1] !== "=") {
      state.i = skipRegex(text, state.i, state);
      expectRegex = false;
      continue;
    }
    if (c === "/" ) {
      state.i += 1;
      expectRegex = true;
      continue;
    }
    if (c === "'" || c === "\"") {
      state.i = skipQuoted(text, state.i, c, state);
      expectRegex = false;
      continue;
    }
    if (c === "`") {
      state.i = skipTemplate(text, state, report);
      expectRegex = false;
      continue;
    }
    if (c === "{") {
      depth += 1;
      expectRegex = true;
      state.i += 1;
      continue;
    }
    if (c === "}") {
      depth -= 1;
      if (inExpr && depth === 0) {
        state.i += 1;
        return;
      }
      expectRegex = true;
      state.i += 1;
      continue;
    }
    if (isIdentStart(c)) {
      const start = state.i;
      state.i += 1;
      while (state.i < text.length && isIdentPart(text[state.i])) state.i += 1;
      expectRegex = regexWords.has(text.slice(start, state.i));
      continue;
    }
    if (c === "." && isDigit(text, state.i + 1)) {
      state.i = skipNumber(text, state.i);
      expectRegex = false;
      continue;
    }
    if (c >= "0" && c <= "9") {
      state.i = skipNumber(text, state.i);
      expectRegex = false;
      continue;
    }
    if ((c === "+" && text[state.i + 1] === "+") || (c === "-" && text[state.i + 1] === "-")) {
      state.i += 2;
      expectRegex = false;
      continue;
    }
    if (c === "=" && text[state.i + 1] === ">") {
      state.i += 2;
      expectRegex = true;
      continue;
    }
    if (c === "(" || c === "[" || c === "?" || c === ":" || c === ";" || c === "," || c === "!" || c === "~" || c === "^" || c === "%" || c === "&" || c === "|" || c === "<" || c === ">" || c === "*" || c === "+" || c === "-" || c === "=") {
      expectRegex = true;
      state.i += 1;
      continue;
    }
    if (c === ")" || c === "]") {
      expectRegex = false;
      state.i += 1;
      continue;
    }
    if (c === ".") {
      expectRegex = false;
      state.i += 1;
      continue;
    }
    state.i += 1;
    expectRegex = false;
  }
}

function skipTemplate(text = "", state = { i: 0, line: 1 }, report = (line = 0) => { void line; }) {
  state.i += 1;
  while (state.i < text.length) {
    const c = text[state.i];
    if (c === "\\") {
      if (text[state.i + 1] === "\n") state.line += 1;
      state.i += 2;
      continue;
    }
    if (c === "\n") {
      state.line += 1;
      state.i += 1;
      continue;
    }
    if (c === "`") return state.i + 1;
    if (c === "$" && text[state.i + 1] === "{") {
      state.i += 2;
      scanCode(text, state, report, true);
      continue;
    }
    state.i += 1;
  }
  return state.i;
}

function startsWithFold(text = "", i = 0, word = "") {
  if (i + word.length > text.length) return false;
  for (let k = 0; k < word.length; k += 1) {
    let a = text.charCodeAt(i + k);
    let b = word.charCodeAt(k);
    if (a >= 65 && a <= 90) a += 32;
    if (b >= 65 && b <= 90) b += 32;
    if (a !== b) return false;
  }
  return true;
}

function isScriptOpen(text = "", i = 0) {
  if (!startsWithFold(text, i, "<script")) return false;
  const n = text[i + 7];
  return n === undefined || n === ">" || n === "/" || n === " " || n === "\t" || n === "\n" || n === "\r";
}

function findCloseScript(text = "", i = 0) {
  const needle = "</script";
  for (let k = i; k + needle.length <= text.length; k += 1) {
    if (startsWithFold(text, k, needle)) return k;
  }
  return text.length;
}

function scanMarkup(text = "", state = { i: 0, line: 1 }, report = (line = 0) => { void line; }) {
  let quote = "";
  while (state.i < text.length) {
    const c = text[state.i];
    if (c === "\n") {
      state.line += 1;
      state.i += 1;
      continue;
    }
    if (quote) {
      if (c === "\\" && quote === "\"") {
        state.i += 2;
        continue;
      }
      if (c === quote) quote = "";
      state.i += 1;
      continue;
    }
    if (c === "\"" || c === "'") {
      quote = c;
      state.i += 1;
      continue;
    }
    if (c === "<" && text.startsWith("<!--", state.i)) {
      report(state.line);
      const end = text.indexOf("-->", state.i + 4);
      const stop = end === -1 ? text.length : end + 3;
      while (state.i < stop) {
        if (text[state.i] === "\n") state.line += 1;
        state.i += 1;
      }
      continue;
    }
    if (isScriptOpen(text, state.i)) {
      const open = text.indexOf(">", state.i);
      if (open === -1) return;
      state.i = open + 1;
      const stop = findCloseScript(text, state.i);
      const chunk = text.slice(state.i, stop);
      const inner = { i: 0, line: state.line };
      scanCode(chunk, inner, (line = 0) => report(line), false);
      const consumed = stop - state.i;
      let seen = 0;
      while (seen < consumed) {
        if (text[state.i] === "\n") state.line += 1;
        state.i += 1;
        seen += 1;
      }
      const after = text.indexOf(">", stop);
      state.i = after === -1 ? text.length : after + 1;
      continue;
    }
    state.i += 1;
  }
}

function frontmatterSpan(text = "") {
  if (!text.startsWith("---")) return null;
  let i = 3;
  if (text[i] === "\r") i += 1;
  if (text[i] !== "\n") return null;
  i += 1;
  const codeStart = i;
  while (i < text.length) {
    if (text[i] === "\n" && text.startsWith("---", i + 1)) {
      const after = i + 4;
      if (after >= text.length || text[after] === "\n" || text[after] === "\r") {
        return { codeStart, codeEnd: i, rest: after };
      }
    }
    i += 1;
  }
  return null;
}

function scanAstro(text = "", report = (line = 0) => { void line; }) {
  const fence = frontmatterSpan(text);
  if (!fence) {
    scanMarkup(text, { i: 0, line: 1 }, report);
    return;
  }
  let line = 1;
  for (let k = 0; k < fence.codeStart; k += 1) if (text[k] === "\n") line += 1;
  const chunk = text.slice(fence.codeStart, fence.codeEnd);
  const inner = { i: 0, line };
  scanCode(chunk, inner, report, false);
  let restLine = line;
  for (let k = 0; k < chunk.length; k += 1) if (chunk[k] === "\n") restLine += 1;
  for (let k = fence.codeEnd; k < fence.rest; k += 1) if (text[k] === "\n") restLine += 1;
  scanMarkup(text, { i: fence.rest, line: restLine }, report);
}

function scanHash(text = "", report = (line = 0) => { void line; }) {
  const state = { i: 0, line: 1 };
  let quote = "";
  while (state.i < text.length) {
    const c = text[state.i];
    if (c === "\n") {
      state.line += 1;
      quote = "";
      state.i += 1;
      continue;
    }
    if (quote) {
      if (c === "\\" && quote === "\"") {
        state.i += 2;
        continue;
      }
      if (c === quote) quote = "";
      state.i += 1;
      continue;
    }
    if (c === "\"" || c === "'") {
      quote = c;
      state.i += 1;
      continue;
    }
    if (c === "#") {
      const atStart = state.i === 0 || text[state.i - 1] === "\n";
      if (state.line === 1 && atStart && text[state.i + 1] === "!") {
        while (state.i < text.length && text[state.i] !== "\n") state.i += 1;
        continue;
      }
      const prev = state.i === 0 ? "\n" : text[state.i - 1];
      if (prev === " " || prev === "\t" || prev === "\n" || prev === "\r") {
        report(state.line);
        while (state.i < text.length && text[state.i] !== "\n") state.i += 1;
        continue;
      }
    }
    state.i += 1;
  }
}


function isDigit(text = "", i = 0) {
  const c = text[i];
  return c !== undefined && c >= "0" && c <= "9";
}

const unsafeAnyPatterns = [
  /\bas\s+any\b/,
  /:\s*any\b/,
  /\bas\s+unknown\s+as\b/,
  /\bas\s+(?!const\b)(?:[A-Z]|string\b|number\b|boolean\b|bigint\b|symbol\b|object\b|undefined\b|null\b|unknown\b|never\b|void\b)/,
];

function unsafeAnyLines(text = "") {
  const hits = [0].slice(0, 0);
  let line = 1;
  let i = 0;
  let buf = "";
  const mark = () => {
    if (unsafeAnyPatterns.some((pattern) => pattern.test(buf))) hits.push(line);
  };
  while (i < text.length) {
    const c = text[i];
    if (c === undefined) break;
    const n = text[i + 1];
    if (c === "\n") {
      mark();
      buf = "";
      line += 1;
      i += 1;
      continue;
    }
    if (c === "/" && n === "/" && !isSchemeUrl(text, i)) {
      while (i < text.length && text[i] !== "\n") i += 1;
      continue;
    }
    if (c === "/" && n === "*") {
      i += 2;
      while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) {
        if (text[i] === "\n") {
          mark();
          buf = "";
          line += 1;
        }
        i += 1;
      }
      if (i < text.length) i += 2;
      continue;
    }
    if (c === "'" || c === "\"") {
      i += 1;
      while (i < text.length && text[i] !== c) {
        if (text[i] === "\\") {
          if (text[i + 1] === "\n") {
            mark();
            buf = "";
            line += 1;
          }
          i += 2;
          continue;
        }
        if (text[i] === "\n") {
          mark();
          buf = "";
          line += 1;
        }
        i += 1;
      }
      if (i < text.length) i += 1;
      continue;
    }
    if (c === "`") {
      i += 1;
      while (i < text.length && text[i] !== "`") {
        if (text[i] === "\\") {
          if (text[i + 1] === "\n") {
            mark();
            buf = "";
            line += 1;
          }
          i += 2;
          continue;
        }
        if (text[i] === "$" && text[i + 1] === "{") {
          i += 2;
          let depth = 1;
          while (i < text.length && depth > 0) {
            const d = text[i];
            if (d === "{") depth += 1;
            else if (d === "}") depth -= 1;
            if (d === "\n") {
              mark();
              buf = "";
              line += 1;
              i += 1;
              continue;
            }
            if (depth > 0 && d !== undefined) buf += d;
            i += 1;
          }
          continue;
        }
        if (text[i] === "\n") {
          mark();
          buf = "";
          line += 1;
        }
        i += 1;
      }
      if (i < text.length) i += 1;
      continue;
    }
    buf += c;
    i += 1;
  }
  mark();
  return hits;
}

function prepareCode(text = "") {
  if (!text.startsWith("#!")) return { text, line: 1, offset: 0 };
  const nl = text.indexOf("\n");
  if (nl === -1) return { text: "", line: 2, offset: text.length };
  return { text: text.slice(nl + 1), line: 2, offset: nl + 1 };
}

function scanFile(file = "", text = "") {
  const kind = kindOf(file);
  if (!kind || isBinary(text)) return [];
  const lines = new Set();
  const report = (line = 0) => {
    lines.add(line);
  };
  if (kind === "hash") scanHash(text, report);
  else if (kind === "html") scanMarkup(text, { i: 0, line: 1 }, report);
  else if (kind === "astro") scanAstro(text, report);
  else {
    const prepared = prepareCode(text);
    scanCode(prepared.text, { i: 0, line: prepared.line }, report, false);
  }
  if (kind === "code" || kind === "astro") {
    for (const hit of unsafeAnyLines(text)) report(hit);
  }
  return [...lines].sort((a, b) => a - b);
}

const files = process.argv.slice(2);
const list = files.length ? files : trackedFiles();
let failed = false;
for (const file of list) {
  let text;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    continue;
  }
  for (const line of scanFile(file, text)) {
    console.error(`${file}:${line}`);
    failed = true;
  }
}
if (failed) process.exit(1);
