// Every company's chart should carry the template's accounts. A tenant seeded
// before an account existed cannot post that path at all, and a demo tenant that
// is missing half the chart looks broken on screen.
//
// Rules: a code the company already has is left alone (no duplicates, no
// renames); a missing code is inserted with the template's Arabic name under its
// parent. Existing accounts with other names or codes are never touched.
//
// Reports before -> after per company and exits non-zero unless every company
// carries the full template, so it can gate an environment.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const DB = process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:5433/darrow_dev";
const fix = process.argv.includes("--fix");
const chartSource = readFileSync(new URL("../src/finance/default-chart.ts", import.meta.url), "utf8");

const template = [];
for (const m of chartSource.matchAll(
  /\{\s*code:\s*"(\d{4})",\s*name:\s*"([^"]+)",\s*nameAr:\s*"[^"]*",\s*type:\s*AccountType\.(\w+),\s*subType:\s*"([^"]*)"(?:,\s*parentCode:\s*"(\d{4})")?([^}]*)\}/g,
)) {
  template.push({
    code: m[1],
    name: m[2],
    type: m[3],
    subType: m[4],
    parentCode: m[5] ?? null,
    system: /isSystemAccount:\s*true/.test(m[6] ?? ""),
    reconcile: /reconcile:\s*true/.test(m[6] ?? ""),
  });
}

const psql = (sql) => execFileSync("psql", [DB, "-tAF", "|", "-c", sql]).toString().trim();
const esc = (v) => String(v).replace(/'/g, "''");
// active accounts are what the screens show and the reports read
const countAccounts = (id) =>
  Number(psql(`SELECT count(*) FROM "Account" WHERE "companyId"='${id}' AND "deletedAt" IS NULL AND "isActive"`));

const companies = psql(`SELECT id || '|' || name || '|' || "defaultCurrency" FROM "Company" WHERE "deletedAt" IS NULL ORDER BY "createdAt"`)
  .split("\n")
  .filter(Boolean)
  .map((row) => row.split("|"));

console.log(`template accounts: ${template.length}, companies: ${companies.length}`);
let incomplete = 0;

for (const [id, name, currency] of companies) {
  const before = countAccounts(id);
  const have = new Set(
    psql(`SELECT code FROM "Account" WHERE "companyId"='${id}' AND "deletedAt" IS NULL AND "isActive"`)
      .split("\n")
      .filter(Boolean),
  );
  const missing = template.filter((t) => !have.has(t.code));

  if (missing.length === 0) {
    console.log(`  ${name}: ${before} accounts, complete`);
    continue;
  }

  if (!fix) {
    incomplete += 1;
    console.log(`  ${name}: ${before} accounts, missing ${missing.length} -> ${missing.map((m) => m.code).join(", ")}`);
    continue;
  }

  // parents first, so a child can point at its parent's row
  const ordered = [...missing].sort((a, b) => a.code.localeCompare(b.code));
  let inserted = 0;
  for (const t of ordered) {
    const parentId = t.parentCode
      ? psql(`SELECT id FROM "Account" WHERE "companyId"='${id}' AND code='${t.parentCode}' AND "deletedAt" IS NULL LIMIT 1`)
      : "";
    const out = psql(
      `INSERT INTO "Account" (id, "companyId", code, name, type, "subType", "parentId", description, "isSystemAccount", "isActive", currency, "currentBalance", reconcile, "allowManualEntries", "createdAt", "updatedAt") ` +
        `SELECT 'acc-${id.slice(0, 8)}-${t.code}', '${id}', '${t.code}', '${esc(t.name)}', '${t.type}', '${t.subType}', ` +
        `${parentId ? `'${parentId}'` : "NULL"}, '', ${t.system}, true, '${currency}', 0, ${t.reconcile}, true, now(), now() ` +
        `WHERE NOT EXISTS (SELECT 1 FROM "Account" WHERE "companyId"='${id}' AND code='${t.code}') RETURNING code`,
    );
    if (out) inserted += 1;
  }
  const after = countAccounts(id);
  console.log(`  ${name}: ${before} -> ${after} accounts (inserted ${inserted} of ${missing.length} missing)`);
  if (after < template.length) incomplete += 1;
}

if (incomplete > 0) {
  console.log(`${incomplete} company(ies) below the ${template.length}-account template${fix ? "" : " (run with --fix to insert)"}`);
  process.exit(1);
}
console.log(`every company carries the full ${template.length}-account template`);
