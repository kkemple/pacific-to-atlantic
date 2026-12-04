import { parse } from "@astrojs/compiler-rs";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";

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
  if (locks.has(name) || name === ".gitignore") return "data";
  if (name.endsWith(".md")) return "markdown";
  if (isEnvName(name)) return "hash";
  const ext = path.extname(name).toLowerCase();
  if (ext === ".ts" || ext === ".tsx" || ext === ".mts" || ext === ".cts" || ext === ".js" || ext === ".jsx" || ext === ".mjs" || ext === ".cjs") {
    return "code";
  }
  if (ext === ".astro") return "astro";
  if (ext === ".css") return "css";
  if (ext === ".html" || ext === ".svg" || ext === ".xml") return "html";
  if (ext === ".yml" || ext === ".yaml" || ext === ".toml") return "hash";
  if (ext === ".json") return "json";
  if (
    ext === ".xlsx" ||
    ext === ".png" ||
    ext === ".jpg" ||
    ext === ".jpeg" ||
    ext === ".webp" ||
    ext === ".gif" ||
    ext === ".ico" ||
    ext === ".woff" ||
    ext === ".woff2" ||
    ext === ".lockb"
  ) {
    return "binary";
  }
  if (ext === ".txt" || ext === ".lock") return "data";
  return "unknown";
}

function byteAt(bytes: Buffer, index: number): number {
  return bytes[index] ?? -1;
}

function hasNul(bytes: Buffer): boolean {
  const n = Math.min(bytes.length, 8000);
  for (let i = 0; i < n; i += 1) {
    if (byteAt(bytes, i) === 0) return true;
  }
  return false;
}

function hasMagic(bytes: Buffer): boolean {
  if (
    bytes.length >= 8 &&
    byteAt(bytes, 0) === 0x89 &&
    byteAt(bytes, 1) === 0x50 &&
    byteAt(bytes, 2) === 0x4e &&
    byteAt(bytes, 3) === 0x47 &&
    byteAt(bytes, 4) === 0x0d &&
    byteAt(bytes, 5) === 0x0a &&
    byteAt(bytes, 6) === 0x1a &&
    byteAt(bytes, 7) === 0x0a
  ) {
    return true;
  }
  if (bytes.length >= 3 && byteAt(bytes, 0) === 0xff && byteAt(bytes, 1) === 0xd8 && byteAt(bytes, 2) === 0xff) return true;
  if (
    bytes.length >= 6 &&
    byteAt(bytes, 0) === 0x47 &&
    byteAt(bytes, 1) === 0x49 &&
    byteAt(bytes, 2) === 0x46 &&
    byteAt(bytes, 3) === 0x38 &&
    (byteAt(bytes, 4) === 0x37 || byteAt(bytes, 4) === 0x39) &&
    byteAt(bytes, 5) === 0x61
  ) {
    return true;
  }
  if (
    bytes.length >= 12 &&
    byteAt(bytes, 0) === 0x52 &&
    byteAt(bytes, 1) === 0x49 &&
    byteAt(bytes, 2) === 0x46 &&
    byteAt(bytes, 3) === 0x46 &&
    byteAt(bytes, 8) === 0x57 &&
    byteAt(bytes, 9) === 0x45 &&
    byteAt(bytes, 10) === 0x42 &&
    byteAt(bytes, 11) === 0x50
  ) {
    return true;
  }
  if (bytes.length >= 4 && byteAt(bytes, 0) === 0 && byteAt(bytes, 1) === 0 && byteAt(bytes, 2) === 1 && byteAt(bytes, 3) === 0) return true;
  if (
    bytes.length >= 4 &&
    byteAt(bytes, 0) === 0x50 &&
    byteAt(bytes, 1) === 0x4b &&
    (byteAt(bytes, 2) === 3 || byteAt(bytes, 2) === 5 || byteAt(bytes, 2) === 7) &&
    (byteAt(bytes, 3) === 4 || byteAt(bytes, 3) === 6 || byteAt(bytes, 3) === 8)
  ) {
    return true;
  }
  if (
    bytes.length >= 4 &&
    byteAt(bytes, 0) === 0x77 &&
    byteAt(bytes, 1) === 0x4f &&
    byteAt(bytes, 2) === 0x46 &&
    (byteAt(bytes, 3) === 0x46 || byteAt(bytes, 3) === 0x32)
  ) {
    return true;
  }
  return false;
}

function isRealBinary(bytes: Buffer): boolean {
  return hasMagic(bytes) || hasNul(bytes);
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
      report(state.line);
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


type ScriptChunk = { text: string; line: number; scriptKind: ts.ScriptKind };

function blankChunks(): ScriptChunk[] {
  return [];
}

function scriptKindForExt(ext = "") {
  if (ext === ".tsx") return ts.ScriptKind.TSX;
  if (ext === ".jsx") return ts.ScriptKind.JSX;
  if (ext === ".js" || ext === ".mjs" || ext === ".cjs") return ts.ScriptKind.JS;
  if (ext === ".ts" || ext === ".mts" || ext === ".cts") return ts.ScriptKind.TS;
  throw new Error(`no script kind for ${ext}`);
}

function scriptKindFromOpen(openTag = "") {
  if (/lang\s*=\s*["']tsx["']/i.test(openTag)) return ts.ScriptKind.TSX;
  return ts.ScriptKind.TS;
}

function assertionLines(text = "", scriptKind = ts.ScriptKind.TS, startLine = 1): number[] {
  const hits: number[] = [];
  const source = ts.createSourceFile("scan.ts", text, ts.ScriptTarget.Latest, true, scriptKind);
  ts.forEachChild(source, function walk(node) {
    if (ts.isAsExpression(node)) {
      const typeNode = node.type;
      const name = ts.isTypeReferenceNode(typeNode) ? typeNode.typeName : undefined;
      const ident = name !== undefined && ts.isIdentifier(name) ? name : undefined;
      const allowed =
        ident !== undefined && ident.escapedText === "const" && ts.isTypeReferenceNode(typeNode) && typeNode.typeArguments === undefined;
      if (!allowed) hits.push(source.getLineAndCharacterOfPosition(node.getStart(source)).line + startLine);
    } else if (ts.isTypeAssertionExpression(node) || ts.isNonNullExpression(node) || node.kind === ts.SyntaxKind.AnyKeyword) {
      hits.push(source.getLineAndCharacterOfPosition(node.getStart(source)).line + startLine);
    }
    ts.forEachChild(node, walk);
  });
  return hits;
}

function scanMarkup(text = "", state = { i: 0, line: 1 }, report = (line = 0) => { void line; }, scripts = blankChunks()) {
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
      const openTag = text.slice(state.i, open + 1);
      state.i = open + 1;
      const stop = findCloseScript(text, state.i);
      const chunk = text.slice(state.i, stop);
      scripts.push({ text: chunk, line: state.line, scriptKind: scriptKindFromOpen(openTag) });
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

function jsonCommentLines(text = "") {
  const scanner = ts.createScanner(ts.ScriptTarget.Latest, false, ts.LanguageVariant.Standard, text);
  const hits = [];
  while (true) {
    const token = scanner.scan();
    if (token === ts.SyntaxKind.EndOfFileToken) break;
    if (token === ts.SyntaxKind.SingleLineCommentTrivia || token === ts.SyntaxKind.MultiLineCommentTrivia) {
      hits.push(lineAt(text, scanner.getTokenStart()));
    }
  }
  return hits;
}

function markdownCommentLines(text = "") {
  const hits = [];
  let i = 0;
  let line = 1;
  let fence = "";
  while (i < text.length) {
    if (text[i] === "\n") {
      line += 1;
      i += 1;
      continue;
    }
    const atLineStart = i === 0 || text[i - 1] === "\n";
    if (fence) {
      if (atLineStart && text.startsWith(fence, i)) {
        fence = "";
        const end = lineEnd(text, i);
        i = end;
        continue;
      }
      i += 1;
      continue;
    }
    if (atLineStart) {
      let j = i;
      while (text[j] === " " || text[j] === "\t") j += 1;
      if (text.startsWith("```", j) || text.startsWith("~~~", j)) {
        fence = text.slice(j, j + 3);
        const end = lineEnd(text, j);
        i = end;
        continue;
      }
    }
    if (text[i] === "`") {
      i += 1;
      while (i < text.length && text[i] !== "`" && text[i] !== "\n") i += 1;
      if (text[i] === "`") i += 1;
      continue;
    }
    if (text.startsWith("<!--", i) || text.startsWith("{/*", i)) {
      hits.push(line);
      const end = lineEnd(text, i);
      i = end;
      continue;
    }
    i += 1;
  }
  return hits;
}

function lineAt(text = "", offset = 0) {
  let line = 1;
  const stop = Math.min(offset, text.length);
  for (let i = 0; i < stop; i += 1) if (text[i] === "\n") line += 1;
  return line;
}

function scanSlice(text = "", start = 0, end = 0, report = (line = 0) => { void line; }, scriptKind = ts.ScriptKind.TS) {
  if (end < start) return;
  const slice = text.slice(start, end);
  const line = lineAt(text, start);
  scanCode(slice, { i: 0, line }, report, false);
  for (const hit of assertionLines(slice, scriptKind, line)) report(hit);
}

function stringField(node: object, key: string): string | undefined {
  if (!Object.hasOwn(node, key)) return undefined;
  const value = Object.getOwnPropertyDescriptor(node, key)?.value;
  return typeof value === "string" ? value : undefined;
}

function numberField(node: object, key: string): number | undefined {
  if (!Object.hasOwn(node, key)) return undefined;
  const value = Object.getOwnPropertyDescriptor(node, key)?.value;
  return typeof value === "number" ? value : undefined;
}

function objectField(node: object, key: string): object | undefined {
  if (!Object.hasOwn(node, key)) return undefined;
  const value = Object.getOwnPropertyDescriptor(node, key)?.value;
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  return value;
}

function walkAst(node: object | null | undefined, visit: (node: object) => void): void {
  if (!node || Array.isArray(node)) return;
  if (typeof stringField(node, "type") === "string") visit(node);
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) {
      for (const child of value) {
        if (child && typeof child === "object") walkAst(child, visit);
      }
    } else if (value && typeof value === "object") walkAst(value, visit);
  }
}

const knownAstroKinds = new Set([
  "ArrayExpression",
  "ArrayPattern",
  "ArrowFunctionExpression",
  "AssignmentExpression",
  "AssignmentPattern",
  "AstroComment",
  "AstroDoctype",
  "AstroFrontmatter",
  "AstroRoot",
  "AstroScript",
  "AwaitExpression",
  "BinaryExpression",
  "Block",
  "BlockStatement",
  "BreakStatement",
  "CallExpression",
  "CatchClause",
  "ChainExpression",
  "ClassBody",
  "ClassDeclaration",
  "ClassExpression",
  "ConditionalExpression",
  "ContinueStatement",
  "DebuggerStatement",
  "Decorator",
  "DoWhileStatement",
  "EmptyStatement",
  "ExportAllDeclaration",
  "ExportDefaultDeclaration",
  "ExportNamedDeclaration",
  "ExportSpecifier",
  "ExpressionStatement",
  "ForInStatement",
  "ForOfStatement",
  "ForStatement",
  "FunctionDeclaration",
  "FunctionExpression",
  "Identifier",
  "IfStatement",
  "ImportDeclaration",
  "ImportDefaultSpecifier",
  "ImportExpression",
  "ImportNamespaceSpecifier",
  "ImportSpecifier",
  "JSXAttribute",
  "JSXClosingElement",
  "JSXClosingFragment",
  "JSXElement",
  "JSXEmptyExpression",
  "JSXExpressionContainer",
  "JSXFragment",
  "JSXIdentifier",
  "JSXMemberExpression",
  "JSXNamespacedName",
  "JSXOpeningElement",
  "JSXOpeningFragment",
  "JSXSpreadAttribute",
  "JSXSpreadChild",
  "JSXText",
  "LabeledStatement",
  "Line",
  "Literal",
  "LogicalExpression",
  "MemberExpression",
  "MetaProperty",
  "MethodDefinition",
  "NewExpression",
  "ObjectExpression",
  "ObjectPattern",
  "ParenthesizedExpression",
  "PrivateIdentifier",
  "Program",
  "Property",
  "PropertyDefinition",
  "RestElement",
  "ReturnStatement",
  "SequenceExpression",
  "SpreadElement",
  "StaticBlock",
  "Super",
  "SwitchCase",
  "SwitchStatement",
  "TSAnyKeyword",
  "TSArrayType",
  "TSAsExpression",
  "TSBigIntKeyword",
  "TSBooleanKeyword",
  "TSCallSignatureDeclaration",
  "TSConditionalType",
  "TSConstructorType",
  "TSConstructSignatureDeclaration",
  "TSEnumBody",
  "TSEnumDeclaration",
  "TSEnumMember",
  "TSFunctionType",
  "TSImportType",
  "TSIndexedAccessType",
  "TSIndexSignature",
  "TSInferType",
  "TSInstantiationExpression",
  "TSInterfaceBody",
  "TSInterfaceDeclaration",
  "TSIntersectionType",
  "TSIntrinsicKeyword",
  "TSLiteralType",
  "TSMappedType",
  "TSMethodSignature",
  "TSModuleBlock",
  "TSModuleDeclaration",
  "TSNamedTupleMember",
  "TSNeverKeyword",
  "TSNonNullExpression",
  "TSNullKeyword",
  "TSNumberKeyword",
  "TSObjectKeyword",
  "TSOptionalType",
  "TSParameterProperty",
  "TSPropertySignature",
  "TSQualifiedName",
  "TSRestType",
  "TSSatisfiesExpression",
  "TSStringKeyword",
  "TSSymbolKeyword",
  "TSTemplateLiteralType",
  "TSThisType",
  "TSTupleType",
  "TSTypeAliasDeclaration",
  "TSTypeAnnotation",
  "TSTypeAssertion",
  "TSTypeLiteral",
  "TSTypeOperator",
  "TSTypeParameter",
  "TSTypeParameterDeclaration",
  "TSTypeParameterInstantiation",
  "TSTypePredicate",
  "TSTypeQuery",
  "TSTypeReference",
  "TSUndefinedKeyword",
  "TSUnionType",
  "TSUnknownKeyword",
  "TSVoidKeyword",
  "TaggedTemplateExpression",
  "TemplateElement",
  "TemplateLiteral",
  "ThisExpression",
  "ThrowStatement",
  "TryStatement",
  "UnaryExpression",
  "UpdateExpression",
  "VariableDeclaration",
  "VariableDeclarator",
  "WhileStatement",
  "YieldExpression",
]);

function reportAt(text: string, node: object, report: (line: number) => void) {
  const start = numberField(node, "start");
  report(start === undefined ? 1 : lineAt(text, start));
}

function isConstAssertion(node: object): boolean {
  const typeAnnotation = objectField(node, "typeAnnotation");
  if (!typeAnnotation || stringField(typeAnnotation, "type") !== "TSTypeReference") return false;
  const typeName = objectField(typeAnnotation, "typeName");
  if (!typeName || stringField(typeName, "name") !== "const") return false;
  if (!Object.hasOwn(typeAnnotation, "typeArguments")) return false;
  const args = Object.getOwnPropertyDescriptor(typeAnnotation, "typeArguments")?.value;
  return args === null || args === undefined;
}

function scanCssComments(text: string, start: number, end: number, report: (line: number) => void) {
  let i = start;
  let line = lineAt(text, start);
  let quote = "";
  while (i < end) {
    const c = text[i];
    if (c === "\n") {
      line += 1;
      i += 1;
      continue;
    }
    if (quote) {
      if (c === "\\" && quote === "\"") {
        i += 2;
        continue;
      }
      if (c === quote) quote = "";
      i += 1;
      continue;
    }
    if (c === "\"" || c === "'") {
      quote = c;
      i += 1;
      continue;
    }
    if (c === "/" && text[i + 1] === "*") {
      report(line);
      i += 2;
      while (i < end && !(text[i] === "*" && text[i + 1] === "/")) {
        if (text[i] === "\n") line += 1;
        i += 1;
      }
      i += i < end ? 2 : 0;
      continue;
    }
    if (text.startsWith("<!--", i)) {
      report(line);
      const stop = text.indexOf("-->", i + 4);
      const limit = stop === -1 || stop > end ? end : stop + 3;
      while (i < limit) {
        if (text[i] === "\n") line += 1;
        i += 1;
      }
      continue;
    }
    i += 1;
  }
}

export function reportAstroNode(text: string, node: object, report: (line: number) => void) {
  const type = stringField(node, "type");
  if (type === undefined || knownAstroKinds.has(type) === false) {
    reportAt(text, node, report);
    return;
  }
  if (type === "Line") {
    reportAt(text, node, report);
    return;
  }
  if (type === "Block") {
    reportAt(text, node, report);
    return;
  }
  if (type === "AstroComment") {
    reportAt(text, node, report);
    return;
  }
  if (type === "TSTypeAssertion") {
    reportAt(text, node, report);
    return;
  }
  if (type === "TSNonNullExpression") {
    reportAt(text, node, report);
    return;
  }
  if (type === "TSAnyKeyword") {
    reportAt(text, node, report);
    return;
  }
  if (type === "TSAsExpression") {
    if (isConstAssertion(node) === false) reportAt(text, node, report);
    return;
  }
  if (type === "JSXExpressionContainer" || type === "JSXSpreadAttribute" || type === "JSXSpreadChild") {
    const start = numberField(node, "start");
    const end = numberField(node, "end");
    if (start !== undefined && end !== undefined) scanSlice(text, start, end, (line = 0) => report(line), ts.ScriptKind.TSX);
    return;
  }
  if (type === "JSXElement") {
    const opening = objectField(node, "openingElement");
    const nameNode = opening && objectField(opening, "name");
    const tag = nameNode && stringField(nameNode, "name");
    const openStart = opening && numberField(opening, "start");
    const openEnd = opening && numberField(opening, "end");
    const closing = objectField(node, "closingElement");
    const closeStart = closing && numberField(closing, "start");
    const raw = openStart !== undefined && openEnd !== undefined ? text.slice(openStart, openEnd) : "";
    if (openEnd !== undefined && closeStart !== undefined && closeStart >= openEnd) {
      if (tag === "style") scanCssComments(text, openEnd, closeStart, report);
      if (raw.includes("is:raw")) {
        const body = text.slice(openEnd, closeStart);
        const at = body.indexOf("<!--");
        if (at >= 0) report(lineAt(text, openEnd + at));
      }
    }
    return;
  }
  if (type === "JSXAttribute") {
    const nameNode = objectField(node, "name");
    const attr = nameNode && stringField(nameNode, "name");
    const start = numberField(node, "start");
    const end = numberField(node, "end");
    if (attr === "set:html" && start !== undefined && end !== undefined) {
      const value = text.slice(start, end);
      const at = value.indexOf("<!--");
      if (at >= 0) report(lineAt(text, start + at));
    }
  }
}

function scanAstro(text = "", report = (line = 0) => { void line; }) {
  let parsed;
  try {
    parsed = parse(text);
  } catch {
    report(1);
    return;
  }
  for (const diagnostic of parsed.diagnostics) {
    if (diagnostic.severity === "error") {
      const label = diagnostic.labels[0];
      report(label && typeof label.line === "number" ? label.line : 1);
    }
  }
  walkAst(parsed.ast, (node) => {
    reportAstroNode(text, node, report);
  });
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

function prepareCode(text = "") {
  if (!text.startsWith("#!")) return { text, line: 1, offset: 0 };
  const nl = text.indexOf("\n");
  if (nl === -1) return { text: "", line: 2, offset: text.length };
  return { text: text.slice(nl + 1), line: 2, offset: nl + 1 };
}

function scanFile(file = "", text = "", bytes: Buffer = Buffer.from(text)) {
  const kind = kindOf(file);
  if (kind === "unknown") return [1];
  if (kind === "binary") return isRealBinary(bytes) ? [] : [1];
  if (kind === "data") return [];
  const lines = new Set<number>();
  const report = (line = 0) => {
    lines.add(line);
  };
  if (kind === "hash") scanHash(text, report);
  else if (kind === "html") scanMarkup(text, { i: 0, line: 1 }, report);
  else if (kind === "json") {
    for (const hit of jsonCommentLines(text)) report(hit);
  } else if (kind === "markdown") {
    for (const hit of markdownCommentLines(text)) report(hit);
  } else if (kind === "astro") scanAstro(text, report);
  else {
    const prepared = prepareCode(text);
    scanCode(prepared.text, { i: 0, line: prepared.line }, report, false);
    if (kind === "code") {
      const ext = path.extname(file).toLowerCase();
      for (const hit of assertionLines(prepared.text, scriptKindForExt(ext), prepared.line)) report(hit);
    }
  }
  return [...lines].sort((a, b) => a - b);
}

function runningAsScript() {
  const entry = process.argv[1];
  if (!entry) return false;
  return import.meta.url === pathToFileURL(path.resolve(entry)).href;
}

export function fileKind(file: string) {
  return kindOf(file);
}

if (runningAsScript()) {
  const files = process.argv.slice(2);
  const list = files.length ? files : trackedFiles();
  let failed = false;
  for (const file of list) {
    let bytes;
    try {
      bytes = readFileSync(file);
    } catch {
      continue;
    }
    for (const line of scanFile(file, bytes.toString("utf8"), bytes)) {
      console.error(`${file}:${line}`);
      failed = true;
    }
  }
  if (failed) process.exit(1);
}
