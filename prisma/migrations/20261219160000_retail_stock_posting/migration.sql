-- Retail stock and the till post their own value movements.
--
-- Until now the shelf moved and the books did not: a receipt of 10 pieces at
-- 75.00 left inventory untouched, so a shop's inventory account drifted to a
-- negative balance the moment anything sold. Each document now carries the
-- entry it posted, and a transfer stays value-neutral (same goods, new place).

ALTER TABLE "RetailStockMovement" ADD COLUMN IF NOT EXISTS "journalEntryId" TEXT;

-- A shift touches the books twice: the counted opening drawer, and the
-- over/short found when it closes.
ALTER TABLE "RetailShift" ADD COLUMN IF NOT EXISTS "openingJournalEntryId" TEXT;
ALTER TABLE "RetailShift" ADD COLUMN IF NOT EXISTS "differenceJournalEntryId" TEXT;

-- Three roles the posting needs and the template did not have yet:
--   3400 opening balances  - the other side of an opening drawer
--   5400 inventory shrinkage - a count that finds less than the books say
--   6900 cash over/short     - a drawer that does not match its own arithmetic
INSERT INTO "Account" (
  "id", "companyId", "code", "name", "type", "subType", "parentId", "description",
  "isActive", "isSystemAccount", "currency", "currentBalance", "reconcile",
  "allowManualEntries", "deprecated", "createdAt", "updatedAt"
)
SELECT
  'acc-opening-' || c."id", c."id", '3400', 'أرصدة افتتاحية', 'EQUITY', 'equity',
  (SELECT a."id" FROM "Account" a
     WHERE a."companyId" = c."id" AND a."deletedAt" IS NULL AND a."code" = '3000' LIMIT 1),
  '', true, true,
  COALESCE((SELECT a."currency" FROM "Account" a WHERE a."companyId" = c."id" AND a."code" = '3100' LIMIT 1),
           c."defaultCurrency", 'SAR'),
  0, false, true, false, now(), now()
FROM "Company" c
WHERE NOT EXISTS (SELECT 1 FROM "Account" x WHERE x."companyId" = c."id" AND x."code" = '3400');

INSERT INTO "Account" (
  "id", "companyId", "code", "name", "type", "subType", "parentId", "description",
  "isActive", "isSystemAccount", "currency", "currentBalance", "reconcile",
  "allowManualEntries", "deprecated", "createdAt", "updatedAt"
)
SELECT
  'acc-shrink-' || c."id", c."id", '5400', 'عجز وتلف المخزون', 'EXPENSE', 'cogs',
  (SELECT a."id" FROM "Account" a
     WHERE a."companyId" = c."id" AND a."deletedAt" IS NULL AND a."code" = '5000' LIMIT 1),
  '', true, true,
  COALESCE((SELECT a."currency" FROM "Account" a WHERE a."companyId" = c."id" AND a."code" = '5000' LIMIT 1),
           c."defaultCurrency", 'SAR'),
  0, false, true, false, now(), now()
FROM "Company" c
WHERE NOT EXISTS (SELECT 1 FROM "Account" x WHERE x."companyId" = c."id" AND x."code" = '5400');

INSERT INTO "Account" (
  "id", "companyId", "code", "name", "type", "subType", "parentId", "description",
  "isActive", "isSystemAccount", "currency", "currentBalance", "reconcile",
  "allowManualEntries", "deprecated", "createdAt", "updatedAt"
)
SELECT
  'acc-cashshort-' || c."id", c."id", '6900', 'عجز نقدي', 'EXPENSE', 'operating',
  (SELECT a."id" FROM "Account" a
     WHERE a."companyId" = c."id" AND a."deletedAt" IS NULL AND a."code" = '6000' LIMIT 1),
  '', true, true,
  COALESCE((SELECT a."currency" FROM "Account" a WHERE a."companyId" = c."id" AND a."code" = '6100' LIMIT 1),
           c."defaultCurrency", 'SAR'),
  0, false, true, false, now(), now()
FROM "Company" c
WHERE NOT EXISTS (SELECT 1 FROM "Account" x WHERE x."companyId" = c."id" AND x."code" = '6900');
