-- 4103 Sales Returns (مرتجع مبيعات): credit notes debit this instead of the
-- sales account, so net revenue is readable instead of returns hiding inside it.
INSERT INTO "Account" (
  "id", "companyId", "code", "name", "type", "subType", "parentId", "description",
  "isActive", "isSystemAccount", "currency", "currentBalance", "reconcile",
  "allowManualEntries", "deprecated", "createdAt", "updatedAt"
)
SELECT
  'acc-returns-' || c."id",
  c."id",
  '4103',
  'مرتجع مبيعات',
  'INCOME',
  'operating',
  (SELECT a."id" FROM "Account" a
     WHERE a."companyId" = c."id" AND a."deletedAt" IS NULL AND a."code" IN ('4100', '4101', '4110')
     ORDER BY a."code" LIMIT 1),
  '',
  true, true,
  COALESCE(
    (SELECT a."currency" FROM "Account" a WHERE a."companyId" = c."id" AND a."code" = '4101' LIMIT 1),
    c."defaultCurrency",
    'SAR'
  ),
  0, false, true, false, now(), now()
FROM "Company" c
WHERE EXISTS (
  SELECT 1 FROM "Account" a
  WHERE a."companyId" = c."id" AND a."deletedAt" IS NULL AND a."code" IN ('4100', '4101', '4110')
)
AND NOT EXISTS (
  SELECT 1 FROM "Account" x WHERE x."companyId" = c."id" AND x."code" = '4103'
);
