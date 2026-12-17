-- A posted credit note carries the journal entry that reduced revenue and
-- receivables; the column is what lets a caller see the note is in the ledger.
ALTER TABLE "CreditNote" ADD COLUMN "journalEntryId" TEXT;
CREATE INDEX "CreditNote_journalEntryId_idx" ON "CreditNote"("journalEntryId");
ALTER TABLE "CreditNote" ADD CONSTRAINT "CreditNote_journalEntryId_fkey" FOREIGN KEY ("journalEntryId") REFERENCES "JournalEntry"("id") ON DELETE SET NULL ON UPDATE CASCADE;
