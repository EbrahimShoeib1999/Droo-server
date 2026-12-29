// Runs before any E2E suite is loaded. Several suites write as soon as they
// boot, and a developer's .env may point at the shared database, so the target
// is checked here once for all of them.
const { existsSync, readFileSync } = require("node:fs");
const { resolve } = require("node:path");

function fromDotEnv(key) {
  const file = resolve(__dirname, "../../.env");
  if (!existsSync(file)) return undefined;
  const rows = readFileSync(file, "utf8")
    .split(/\r?\n/)
    .filter((row) => new RegExp(`^\\s*${key}\\s*=`).test(row));
  const last = rows[rows.length - 1];
  return last?.slice(last.indexOf("=") + 1).trim().replace(/^["']|["']$/g, "");
}

module.exports = async () => {
  for (const key of ["DATABASE_URL", "DIRECT_URL"]) {
    const url = process.env[key] || fromDotEnv(key);
    if (!url) continue;
    let name;
    try {
      name = decodeURIComponent(new URL(url).pathname.slice(1)).toLowerCase();
    } catch {
      throw new Error(`Refusing to run E2E tests: ${key} is not a valid URL`);
    }
    if (name === "neondb") {
      throw new Error(
        `Refusing to run E2E tests: ${key} points at the shared database 'neondb'. ` +
          "Set DATABASE_URL and DIRECT_URL to a disposable local database.",
      );
    }
  }
};
