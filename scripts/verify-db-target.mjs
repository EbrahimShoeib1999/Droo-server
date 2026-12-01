// backend/scripts/verify-db-target.mjs
// Fail-closed safety check: refuses to proceed if the database target
// cannot be proven to be the approved local development database.
//
// Usage: node backend/scripts/verify-db-target.mjs
// Exit code 0 = safe (local dev DB confirmed)
// Exit code 1 = unsafe or unverifiable (do NOT proceed)

import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

const APPROVED_HOSTS = ["localhost", "127.0.0.1", "::1"];
const APPROVED_PORTS = ["5432"];
const APPROVED_DATABASES = ["darrow_dev", "darrow_test"];
const APPROVED_PROVIDERS = ["postgresql"];

function fail(reason) {
  console.error(`[DB-SAFETY] FAIL: ${reason}`);
  console.error("[DB-SAFETY] Database operations are BLOCKED.");
  console.error("[DB-SAFETY] Do NOT proceed with any database-changing command.");
  process.exit(1);
}

function main() {
  const envPath = resolve(process.cwd(), "backend", ".env");
  if (!existsSync(envPath)) {
    fail("backend/.env not found. Cannot verify database target.");
  }

  let content;
  try {
    content = readFileSync(envPath, "utf8");
  } catch {
    fail("Cannot read backend/.env.");
  }

  // Parse DATABASE_URL from .env
  let databaseUrl = null;
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed.startsWith("#") || !trimmed) continue;
    const sep = trimmed.indexOf("=");
    if (sep === -1) continue;
    const key = trimmed.slice(0, sep).trim();
    const val = trimmed.slice(sep + 1).trim().replace(/^["']|["']$/g, "");
    if (key === "DATABASE_URL") {
      databaseUrl = val;
      break;
    }
  }

  if (!databaseUrl) {
    fail("DATABASE_URL not found in backend/.env.");
  }

  // Parse the URL
  let parsed;
  try {
    parsed = new URL(databaseUrl);
  } catch {
    fail("DATABASE_URL is not a valid URL.");
  }

  const provider = parsed.protocol.replace(":", "");
  const host = parsed.hostname;
  const port = parsed.port || "5432";
  const dbName = parsed.pathname.replace(/^\//, "").split("?")[0];
  const username = parsed.username;

  // Check provider
  if (!APPROVED_PROVIDERS.includes(provider)) {
    fail(`Database provider '${provider}' is not approved. Expected: ${APPROVED_PROVIDERS.join(", ")}`);
  }

  // Check host
  if (!APPROVED_HOSTS.includes(host)) {
    fail(`Database host '${host}' is not approved. Only localhost connections are permitted.`);
  }

  // Check port
  if (!APPROVED_PORTS.includes(port)) {
    fail(`Database port '${port}' is not approved. Expected: ${APPROVED_PORTS.join(", ")}`);
  }

  // Check database name
  if (!APPROVED_DATABASES.includes(dbName)) {
    fail(`Database name '${dbName}' is not approved. Expected: ${APPROVED_DATABASES.join(", ")}`);
  }

  // Check username (must not be a superuser or production role)
  if (!username || username === "postgres" || username === "root" || username === "admin") {
    fail(`Database user '${username}' is not an approved development role.`);
  }

  // All checks passed
  console.log("[DB-SAFETY] PASS");
  console.log(`[DB-SAFETY] Provider: ${provider}`);
  console.log(`[DB-SAFETY] Host: ${host}`);
  console.log(`[DB-SAFETY] Port: ${port}`);
  console.log(`[DB-SAFETY] Database: ${dbName}`);
  console.log(`[DB-SAFETY] User: ${username}`);
  console.log("[DB-SAFETY] Target: LOCAL DEVELOPMENT — approved for database operations.");
  console.log("[DB-SAFETY] PRODUCTION CONNECTION: PROHIBITED");
  process.exit(0);
}

main();
