// Migrations have to be applied before the new code serves a request: a
// deployed function against a schema that is one migration behind answers 500
// on the first query it makes. Vercel runs this in the build, after the client
// is generated and before the compile.
//
// Neon hands out two connection strings: a pooled one for the app and a direct
// one for migrations. When DIRECT_URL is set it is used here, so a migration
// never runs through the pooler.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

// the build has real environment variables; a laptop has .env, which prisma
// reads for itself but this wrapper checks before prisma runs
function fromDotEnv(key) {
  if (process.env[key]) return process.env[key];
  try {
    const line = readFileSync(new URL("../.env", import.meta.url), "utf8")
      .split("\n")
      .find((row) => row.trim().startsWith(`${key}=`));
    if (!line) return undefined;
    return line.slice(line.indexOf("=") + 1).trim().replace(/^["']|["']$/g, "");
  } catch {
    return undefined;
  }
}

const url = fromDotEnv("DIRECT_URL") || fromDotEnv("DATABASE_URL");
if (!url) {
  console.error(
    "[migrate] DATABASE_URL is not set for this build. Add it to the project's " +
      "environment variables with the Build scope enabled (and DIRECT_URL with the " +
      "direct, non-pooled string) so `prisma migrate deploy` can reach the database.",
  );
  process.exit(1);
}

const result = spawnSync("npx", ["prisma", "migrate", "deploy"], {
  stdio: "inherit",
  env: { ...process.env, DATABASE_URL: url },
});
if (result.status !== 0) {
  console.error("[migrate] prisma migrate deploy failed; the build stops here so a " +
    "schema behind the code never reaches production.");
  process.exit(result.status ?? 1);
}
