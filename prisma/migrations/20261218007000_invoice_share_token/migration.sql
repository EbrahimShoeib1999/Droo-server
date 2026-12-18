-- The screen has always sent a share token and a PDF url with the invoice, but
-- the table had nowhere to keep them, so the public link could not survive a
-- reload. Both are nullable: existing invoices simply have no public link yet.
ALTER TABLE "Invoice" ADD COLUMN "shareToken" TEXT;
ALTER TABLE "Invoice" ADD COLUMN "pdfUrl" TEXT;
CREATE UNIQUE INDEX "Invoice_shareToken_key" ON "Invoice"("shareToken");
