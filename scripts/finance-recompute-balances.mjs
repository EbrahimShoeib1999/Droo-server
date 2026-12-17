// Rebuilds Account.currentBalance from posted journal lines. The ledger is the
// source of truth; the stored balance is a cache that has drifted.
import { execFileSync } from "node:child_process";

const DB = process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:5433/darrow_dev";
const run = (sql) => execFileSync("psql", [DB, "-tAc", sql]).toString().trim();

const before = run(`
  UPDATE "Account" a SET "currentBalance" = COALESCE(sub.balance, 0)
  FROM (
    SELECT a2.id,
           SUM(CASE WHEN je.status = 'POSTED' AND je."deletedAt" IS NULL
                    THEN ji.debit - ji.credit ELSE 0 END) AS balance
    FROM "Account" a2
    LEFT JOIN "JournalItem" ji ON ji."accountId" = a2.id
    LEFT JOIN "JournalEntry" je ON je.id = ji."entryId"
    WHERE a2."deletedAt" IS NULL
    GROUP BY a2.id
  ) sub
  WHERE a.id = sub.id
`);
const after = run(`SELECT count(*) FROM "Account" a WHERE a."deletedAt" IS NULL AND a."currentBalance" <> COALESCE((
  SELECT SUM(ji.debit - ji.credit) FROM "JournalItem" ji
  JOIN "JournalEntry" je ON je.id = ji."entryId"
  WHERE ji."accountId" = a.id AND je.status = 'POSTED' AND je."deletedAt" IS NULL), 0)`);
console.log("accounts out of sync after:", after);
