ALTER TABLE "CrmContract" ADD COLUMN IF NOT EXISTS "currency" TEXT NOT NULL DEFAULT 'SAR';
-- a contract follows its company's currency unless it was set explicitly
UPDATE "CrmContract" c
SET "currency" = coalesce(NULLIF(co."defaultCurrency", ''), 'SAR')
FROM "Company" co
WHERE co.id = c."companyId" AND c."currency" = 'SAR' AND coalesce(co."defaultCurrency", 'SAR') <> 'SAR';
