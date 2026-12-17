// Moves a tenant's old chart onto the template's codes without touching the
// rows: one adjusting entry per pair carries the balance from the old account to
// its template counterpart, and the old account is deactivated, not deleted.
//
// Dry run by default (prints the plan); --apply posts the entry and deactivates.
// The pairs below are the approved mapping for Nakheel Trading's chart.
import { execFileSync } from "node:child_process";

const DB = process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:5433/darrow_dev";
const apply = process.argv.includes("--apply");
const companyId = process.env.COMPANY_ID ?? "cmp-nakheel";

const MAPPING = [
  { from: "1101", to: "1110" }, // cash on hand
  { from: "1102", to: "1120" }, // bank account
  { from: "1201", to: "1210" }, // receivables
  { from: "1301", to: "1300" }, // inventory
  { from: "2101", to: "2110" }, // payables
  { from: "2102", to: "2300" }, // VAT payable
  { from: "3101", to: "3100" }, // capital
  { from: "4101", to: "4110" }, // sales revenue
  { from: "4102", to: "4120" }, // service revenue
  { from: "5101", to: "6100" }, // salaries expense
  { from: "5102", to: "6200" }, // rent expense
  { from: null, to: null, deactivateOnly: ["98789108"] }, // stray probe account
];

const psql = (sql) => execFileSync("psql", [DB, "-tAF", "|", "-c", sql]).toString().trim();
const num = (v) => Number(v || 0);

const account = (code) => {
  const row = psql(
    `SELECT id || '|' || name || '|' || "currentBalance" || '|' || "isActive" FROM "Account" WHERE "companyId"='${companyId}' AND code='${code}' AND "deletedAt" IS NULL LIMIT 1`,
  );
  if (!row) return null;
  const [id, name, balance, active] = row.split("|");
  return { id, name, balance: num(balance), active: active === "t" };
};

console.log(`company ${companyId} | ${apply ? "APPLY" : "dry run"}`);
let lines = 0;
const transfers = [];
for (const pair of MAPPING) {
  if (pair.deactivateOnly) {
    for (const code of pair.deactivateOnly) {
      const old = account(code);
      if (!old) continue;
      console.log(`  ${code} ${old.name}: no counterpart, balance ${old.balance} -> deactivate`);
      if (apply) psql(`UPDATE "Account" SET "isActive"=false, "updatedAt"=now() WHERE id='${old.id}'`);
    }
    continue;
  }
  const from = account(pair.from);
  const to = account(pair.to);
  if (!from) {
    console.log(`  ${pair.from} -> ${pair.to}: old account absent, nothing to move`);
    continue;
  }
  if (!to) {
    console.log(`  ${pair.from} -> ${pair.to}: TARGET MISSING, skipped`);
    continue;
  }
  if (from.balance === 0) {
    console.log(`  ${pair.from} ${from.name} -> ${pair.to} ${to.name}: zero balance, deactivate only`);
    if (apply) psql(`UPDATE "Account" SET "isActive"=false, "updatedAt"=now() WHERE id='${from.id}'`);
    continue;
  }
  const amount = Math.abs(from.balance);
  const oldWasDebit = from.balance > 0;
  transfers.push({ from, to, amount, oldWasDebit });
  lines += 2;
  console.log(
    `  ${pair.from} ${from.name} (${from.balance}) -> ${pair.to} ${to.name}: ` +
      `debit ${oldWasDebit ? to.name : from.name} / credit ${oldWasDebit ? from.name : to.name} ${amount}`,
  );
}

if (!apply) {
  console.log(`plan: ${transfers.length} transfers, ${lines} journal lines. Re-run with --apply.`);
  process.exit(0);
}

// one entry, one journal, posted: the reports then read only the new accounts
// the adjustment entry needs a journal: GEN when the tenant has one, the first
// active journal otherwise, and a GEN journal is created when there is none
let journal = psql(`SELECT id FROM "Journal" WHERE "companyId"='${companyId}' AND code='GEN' LIMIT 1`);
if (!journal) journal = psql(`SELECT id FROM "Journal" WHERE "companyId"='${companyId}' AND "isActive" ORDER BY code LIMIT 1`);
if (!journal) {
  journal = `jrn-gen-${companyId.slice(0, 8)}`;
  psql(`INSERT INTO "Journal" (id, "companyId", code, name, description, "isActive", "createdAt", "updatedAt") VALUES ('${journal}', '${companyId}', 'GEN', 'يومية عامة', 'القيود والسندات الأخرى', true, now(), now())`);
  console.log(`created the missing GEN journal (${journal})`);
}
// journal entries carry a real author: the FK is a user, not a name
const actorId =
  psql(`SELECT "ownerId" FROM "Company" WHERE id='${companyId}'`) ||
  psql(`SELECT id FROM "User" WHERE email='harness.owner@droo.local'`);
const currency = psql(`SELECT "defaultCurrency" FROM "Company" WHERE id='${companyId}'`);
const entryId = `je-legacy-chart-${Date.now()}`;
const entryNumber = `LEGACY-CHART-${new Date().toISOString().slice(0, 10)}`;
const total = transfers.reduce((sum, t) => sum + t.amount, 0);
const itemRows = [];
let line = 1;
for (const t of transfers) {
  const debitAccount = t.oldWasDebit ? t.to : t.from;
  const creditAccount = t.oldWasDebit ? t.from : t.to;
  const debitLine = line++;
  const creditLine = line++;
  itemRows.push(
    `('${entryId}-${debitLine}', '${companyId}', '${entryId}', '${debitAccount.id}', 'نقل رصيد إلى كود التمبلت', ${t.amount}, 0, ${debitLine})`,
    `('${entryId}-${creditLine}', '${companyId}', '${entryId}', '${creditAccount.id}', 'نقل رصيد من الكود القديم', 0, ${t.amount}, ${creditLine})`,
  );
}

psql(
  `BEGIN;
   INSERT INTO "JournalEntry" (id, "companyId", "journalId", "journalNumber", date, reference, memo, status, "createdById", "postedById", "postedAt", "totalDebit", "totalCredit", currency, "sourceType", "createdAt", "updatedAt")
   VALUES ('${entryId}', '${companyId}', '${journal}', '${entryNumber}', now(), '${entryNumber}',
           'نقل أرصدة الشجرة القديمة إلى أكواد التمبلت', 'POSTED', '${actorId}', '${actorId}', now(), ${total}, ${total}, '${currency}', 'ChartMigration', now(), now());
   INSERT INTO "JournalItem" (id, "companyId", "entryId", "accountId", description, debit, credit, "lineNumber")
   VALUES ${itemRows.join(",")};
   COMMIT;`,
);

// balances follow the ledger, and the old accounts step aside
for (const t of transfers) {
  const delta = t.amount;
  const toDelta = t.oldWasDebit ? delta : -delta;
  const fromDelta = -toDelta;
  psql(`UPDATE "Account" SET "currentBalance" = "currentBalance" + ${toDelta}, "updatedAt"=now() WHERE id='${t.to.id}'`);
  psql(`UPDATE "Account" SET "currentBalance" = "currentBalance" + ${fromDelta}, "updatedAt"=now() WHERE id='${t.from.id}'`);
  psql(`UPDATE "Account" SET "isActive"=false, "updatedAt"=now() WHERE id='${t.from.id}'`);
}
for (const pair of MAPPING.filter((p) => p.deactivateOnly)) {
  for (const code of pair.deactivateOnly) {
    psql(`UPDATE "Account" SET "isActive"=false, "updatedAt"=now() WHERE "companyId"='${companyId}' AND code='${code}'`);
  }
}
psql(
  `INSERT INTO "AuditLog" (id, "companyId", action, "resourceType", "resourceId", after, "createdAt")
   VALUES ('audit-legacy-chart-${Date.now()}', '${companyId}', 'CHART_MIGRATED_TO_TEMPLATE', 'Account', '${entryId}',
           '{"entry":"${entryNumber}","transfers":${transfers.length}}'::jsonb, now())`,
);
console.log(`posted ${entryNumber}: ${transfers.length} transfers, ${lines} lines, total ${total}`);
