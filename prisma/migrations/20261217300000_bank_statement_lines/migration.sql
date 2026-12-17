CREATE TABLE IF NOT EXISTS "BankStatementLine" (
  "id" TEXT PRIMARY KEY,
  "companyId" TEXT NOT NULL,
  "bankAccountId" TEXT NOT NULL,
  "reconciliationId" TEXT,
  "statementDate" TIMESTAMP(3) NOT NULL,
  "valueDate" TIMESTAMP(3),
  "amount" INTEGER NOT NULL,
  "direction" TEXT NOT NULL DEFAULT 'in',
  "reference" TEXT,
  "description" TEXT,
  "importedFrom" TEXT,
  "matchJournalEntryId" TEXT,
  "matchJournalItemId" TEXT,
  "matchPaymentId" TEXT,
  "matchedAt" TIMESTAMP(3),
  "matchedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BankStatementLine_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "BankStatementLine_bankAccountId_fkey" FOREIGN KEY ("bankAccountId") REFERENCES "BankAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "BankStatementLine_reconciliationId_fkey" FOREIGN KEY ("reconciliationId") REFERENCES "BankReconciliation"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "BankStatementLine_companyId_bankAccountId_statementDate_idx" ON "BankStatementLine"("companyId", "bankAccountId", "statementDate");
CREATE INDEX IF NOT EXISTS "BankStatementLine_reconciliationId_idx" ON "BankStatementLine"("reconciliationId");
CREATE INDEX IF NOT EXISTS "BankStatementLine_companyId_matchedAt_idx" ON "BankStatementLine"("companyId", "matchedAt");
