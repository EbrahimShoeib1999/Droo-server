-- ZATCA phase 1: the seller's registration on the company, the QR on the
-- invoice, and Saudi defaults for a company that has not chosen otherwise.

ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "vatNumber" TEXT;
ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "commercialRegister" TEXT;
ALTER TABLE "Company" ALTER COLUMN "defaultCurrency" SET DEFAULT 'SAR';
ALTER TABLE "Company" ALTER COLUMN "timezone" SET DEFAULT 'Asia/Riyadh';

ALTER TABLE "Invoice" ADD COLUMN IF NOT EXISTS "invoiceType" TEXT;
ALTER TABLE "Invoice" ADD COLUMN IF NOT EXISTS "qrCode" TEXT;
ALTER TABLE "Invoice" ADD COLUMN IF NOT EXISTS "qrIssuedAt" TIMESTAMP(3);
ALTER TABLE "Invoice" ADD COLUMN IF NOT EXISTS "sellerName" TEXT;
ALTER TABLE "Invoice" ADD COLUMN IF NOT EXISTS "sellerVatNumber" TEXT;
