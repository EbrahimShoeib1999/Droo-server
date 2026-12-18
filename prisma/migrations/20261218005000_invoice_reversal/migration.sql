ALTER TABLE "Invoice" ADD COLUMN "reversalJournalEntryId" TEXT;
ALTER TABLE "Invoice" ADD COLUMN "reversedAt" TIMESTAMP(3);
ALTER TABLE "Invoice" ADD COLUMN "cancelReason" TEXT;
