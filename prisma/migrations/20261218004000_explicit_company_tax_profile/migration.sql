CREATE TYPE "TaxProfile" AS ENUM ('GENERIC', 'SA_ZATCA_PHASE1');

ALTER TABLE "Company" ADD COLUMN "taxProfile" "TaxProfile";

-- Every company that existed before this column gets the commercial profile: it
-- is the one that claims no tax integration, so no old tenant suddenly prints a
-- tax invoice it was never set up to issue. NULL would have made every existing
-- company unable to post any invoice.
UPDATE "Company" SET "taxProfile" = 'GENERIC' WHERE "taxProfile" IS NULL;
ALTER TABLE "Company" ALTER COLUMN "taxProfile" SET DEFAULT 'GENERIC';
ALTER TABLE "Company" ALTER COLUMN "taxProfile" SET NOT NULL;

ALTER TABLE "Invoice" ADD COLUMN "taxProfile" "TaxProfile";
