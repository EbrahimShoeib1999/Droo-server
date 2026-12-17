// A company's chart should carry every account the template defines: a tenant
// seeded before an account was added cannot post that path at all. Reports the
// missing codes per company, and with --fix inserts them under their parents.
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

const companies = psql(`SELECT id || '|' || name FROM "Company" WHERE "deletedAt" IS NULL ORDER BY "createdAt"`)
  .split("\n")
  .filter(Boolean)
  .map((row) => row.split("|"));

console.log(`template accounts: ${template.length}, companies: ${companies.length}`);
let missingTotal = 0;
for (const [id, name] of companies) {
  const have = new Set(
    psql(`SELECT code FROM "Account" WHERE "companyId"='${id}' AND "deletedAt" IS NULL`)
      .split("\n")
      .filter(Boolean),
  );
  const missing = template.filter((t) => !have.has(t.code));
  if (missing.length === 0) continue;
  missingTotal += missing.length;
  console.log(`  ${name} (${id}): ${missing.length} missing -> ${missing.map((m) => m.code).join(", ")}`);
  if (!fix) continue;
  // parents first so a child can point at its parent's id
  for (const t of missing) {
    const parentId = t.parentCode
      ? psql(`SELECT id FROM "Account" WHERE "companyId"='${id}' AND code='${t.parentCode}' AND "deletedAt" IS NULL LIMIT 1`)
      : "";
    const currency = psql(`SELECT "defaultCurrency" FROM "Company" WHERE id='${id}'`) || "EGP";
    psql(
      `INSERT INTO "Account" (id, "companyId", code, name, type, "subType", "parentId", description, "isSystemAccount", "isActive", currency, "currentBalance", reconcile, "allowManualEntries", "createdAt", "updatedAt") ` +
        `VALUES ('acc-${id.slice(0, 8)}-${t.code}', '${id}', '${t.code}', '${esc(t.name)}', '${t.type}', '${t.subType}', ` +
        `${parentId ? `'${parentId}'` : "NULL"}, '', ${t.system}, true, '${currency}', 0, ${t.reconcile}, true, now(), now()) ` +
        `ON CONFLICT DO NOTHING`,
    );
  }
  console.log(`    inserted ${missing.length}`);
}
if (missingTotal === 0) console.log("every company carries the full template");
else if (!fix) {
  console.log(`total missing: ${missingTotal} (re-run with --fix to insert)`);
  process.exit(1);
}
