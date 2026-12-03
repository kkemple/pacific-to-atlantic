import assert from "node:assert/strict";
import { test } from "node:test";
import { normalizePath } from "../src/server/path";

test("normalizePath decodes, collapses, resolves dots, and lowercases", () => {
  assert.equal(normalizePath("/%61dmin"), "/admin");
  assert.equal(normalizePath("/admin%2Froute"), "/admin/route");
  assert.equal(normalizePath("/%2e%2e/admin"), "/admin");
  assert.equal(normalizePath("/foo/../admin"), "/admin");
  assert.equal(normalizePath("/admin/./route"), "/admin/route");
  assert.equal(normalizePath("//admin"), "/admin");
  assert.equal(normalizePath("/ADMIN"), "/admin");
  assert.equal(normalizePath("/admin/"), "/admin");
  assert.equal(normalizePath("/%61dmin/import"), "/admin/import");
});
