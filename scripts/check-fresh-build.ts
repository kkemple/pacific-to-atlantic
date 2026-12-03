import path from "node:path";
import { stalePage } from "../src/server/fresh-build.ts";

const stale = stalePage(path.resolve("src/pages"), path.resolve("dist"));
if (stale) {
  console.error(`dist/ is older than ${path.relative(process.cwd(), stale)}. Run npm run build before npm test.`);
  process.exit(1);
}
