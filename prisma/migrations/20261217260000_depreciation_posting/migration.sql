-- Depreciation was computed and stored but never reached the ledger, so the
-- income statement showed no depreciation expense and the asset never lost
-- value in the books. The accounts and the link column make it postable.
ALTER TABLE "FixedAssetDepreciation" ADD COLUMN "journalEntryId" TEXT;
CREATE INDEX "FixedAssetDepreciation_journalEntryId_idx" ON "FixedAssetDepreciation"("journalEntryId");
ALTER TABLE "FixedAssetDepreciation" ADD CONSTRAINT "FixedAssetDepreciation_journalEntryId_fkey"
  FOREIGN KEY ("journalEntryId") REFERENCES "JournalEntry"("id") ON DELETE SET NULL ON UPDATE CASCADE;

INSERT INTO "Account" (
  "id", "companyId", "code", "name", "type", "subType", "parentId", "description",
  "isActive", "isSystemAccount", "currency", "currentBalance", "reconcile",
  "allowManualEntries", "deprecated", "createdAt", "updatedAt"
)
SELECT
  'acc-dep-exp-' || c."id", c."id", '5201', 'مصروف الإهلاك', 'EXPENSE', 'operating',
  (SELECT a."id" FROM "Account" a WHERE a."companyId" = c."id" AND a."code" = '6000' AND a."deletedAt" IS NULL LIMIT 1),
  '', true, true,
  COALESCE((SELECT a."currency" FROM "Account" a WHERE a."companyId" = c."id" AND a."code" = '4101' LIMIT 1), c."defaultCurrency", 'EGP'),
  0, false, true, false, now(), now()
FROM "Company" c
WHERE NOT EXISTS (SELECT 1 FROM "Account" x WHERE x."companyId" = c."id" AND x."code" = '5201');

INSERT INTO "Account" (
  "id", "companyId", "code", "name", "type", "subType", "parentId", "description",
  "isActive", "isSystemAccount", "currency", "currentBalance", "reconcile",
  "allowManualEntries", "deprecated", "createdAt", "updatedAt"
)
SELECT
  'acc-dep-acc-' || c."id", c."id", '1290', 'مجمع إهلاك الأصول الثابتة', 'ASSET', 'non_current',
  (SELECT a."id" FROM "Account" a WHERE a."companyId" = c."id" AND a."code" = '1500' AND a."deletedAt" IS NULL LIMIT 1),
  '', true, true,
  COALESCE((SELECT a."currency" FROM "Account" a WHERE a."companyId" = c."id" AND a."code" = '4101' LIMIT 1), c."defaultCurrency", 'EGP'),
  0, false, true, false, now(), now()
FROM "Company" c
WHERE NOT EXISTS (SELECT 1 FROM "Account" x WHERE x."companyId" = c."id" AND x."code" = '1290');
