-- a draft invoice has no number: "DRAFT" is not a number, it is the absence of one
ALTER TABLE "Invoice" ALTER COLUMN "invoiceNumber" DROP NOT NULL;

UPDATE "Invoice"
SET "invoiceNumber" = NULL
WHERE "invoiceNumber" IS NOT NULL
  AND upper(trim("invoiceNumber")) IN ('DRAFT', 'TBD', 'N/A', 'NEW')
   OR "invoiceNumber" = 'مسودة';

-- numbers come from a per-company sequence, so uniqueness is per company
DROP INDEX IF EXISTS "Invoice_invoiceNumber_key";
CREATE UNIQUE INDEX IF NOT EXISTS "Invoice_companyId_invoiceNumber_key"
  ON "Invoice"("companyId", "invoiceNumber");
