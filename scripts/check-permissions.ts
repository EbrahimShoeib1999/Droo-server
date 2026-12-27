import { readFileSync } from "node:fs";
import { buildGenerated } from "./generate-permissions.js";

const expected = JSON.stringify(buildGenerated(), null, 2) + "\n";
let actual = "";
try {
  actual = readFileSync("permissions.generated.json", "utf8");
} catch {
  console.error("[permissions:check] permissions.generated.json is missing — run `npm run permissions:generate`.");
  process.exit(1);
}

if (actual !== expected) {
  console.error("[permissions:check] permissions.generated.json is stale — re-run `npm run permissions:generate` and commit the result.");
  process.exit(1);
}
console.log("[permissions:check] permissions.generated.json is up to date.");
