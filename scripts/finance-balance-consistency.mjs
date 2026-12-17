// Compares every account's stored currentBalance with the balance its posted
// journal lines add up to. Prints the differences and exits non-zero when any
// account disagrees, so it can gate a fresh environment.
import { execFileSync } from "node:child_process";

const DB = process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:5433/darrow_dev";
const rows = execFileSync("psql", [DB, "-tAF", "|", "-c", `
  SELECT a."companyId", a.code, a.name, a."currentBalance",
         COALESCE(SUM(ji.debit - ji.credit) FILTER (WHERE je.status = 'POSTED' AND je."deletedAt" IS NULL), 0) AS ledger
  FROM "Account" a
  LEFT JOIN "JournalItem" ji ON ji."accountId" = a.id
  LEFT JOIN "JournalEntry" je ON je.id = ji."entryId"
  WHERE a."deletedAt" IS NULL
  GROUP BY a."companyId", a.code, a.name, a."currentBalance"
  HAVING a."currentBalance" <> COALESCE(SUM(ji.debit - ji.credit) FILTER (WHERE je.status = 'POSTED' AND je."deletedAt" IS NULL), 0)
  ORDER BY a."companyId", a.code
`]).toString().trim();

if (!rows) {
  console.log("consistent: every account matches its posted journal lines");
  process.exit(0);
}
const lines = rows.split("\n").map((l) => l.split("|"));
console.log(`inconsistent accounts: ${lines.length}`);
for (const [companyId, code, name, stored, ledger] of lines.slice(0, 40)) {
  console.log(`  ${companyId} ${code} ${name}: stored ${stored} | ledger ${ledger} | diff ${Number(stored) - Number(ledger)}`);
}
process.exit(1);
