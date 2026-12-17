-- Each tenant numbers its own books: two companies can both have a PAY-0001.
ALTER TABLE "JournalEntry" DROP CONSTRAINT IF EXISTS "JournalEntry_journalNumber_key";
DROP INDEX IF EXISTS "JournalEntry_journalNumber_key";
CREATE UNIQUE INDEX IF NOT EXISTS "JournalEntry_companyId_journalNumber_key"
  ON "JournalEntry"("companyId", "journalNumber");
