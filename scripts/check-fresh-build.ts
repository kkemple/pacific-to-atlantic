import path from "node:path";
import { projectInputs, staleSource } from "../src/server/fresh-build.ts";

const stale = staleSource(projectInputs(), path.resolve("dist"));
if (stale) {
  console.error(`dist/ is older than ${path.relative(process.cwd(), stale)}. Run npm run build before npm test.`);
  process.exit(1);
}
