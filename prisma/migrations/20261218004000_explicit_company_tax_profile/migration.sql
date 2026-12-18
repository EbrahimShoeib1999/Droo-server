CREATE TYPE "TaxProfile" AS ENUM ('GENERIC', 'SA_ZATCA_PHASE1');
ALTER TABLE "Company" ADD COLUMN "taxProfile" "TaxProfile";
ALTER TABLE "Company" ALTER COLUMN "taxProfile" SET DEFAULT 'GENERIC';
ALTER TABLE "Invoice" ADD COLUMN "taxProfile" "TaxProfile";
