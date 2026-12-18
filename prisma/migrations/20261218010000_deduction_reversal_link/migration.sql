-- A reversal of a deduction that a posted payroll already consumed is a NEW
-- negative case in the open period, never an edit of the paid month. The link
-- from the original to its reversal has to be stored, or the ledger shows a
-- reversal nobody can trace.
ALTER TABLE "DeductionCase" ADD COLUMN IF NOT EXISTS "reversedByCaseId" TEXT;
CREATE INDEX IF NOT EXISTS "DeductionCase_reversedByCaseId_idx" ON "DeductionCase" ("reversedByCaseId");
CREATE INDEX IF NOT EXISTS "DeductionCase_journalId_idx" ON "DeductionCase" ("journalId");
