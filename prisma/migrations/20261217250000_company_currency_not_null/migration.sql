-- A company without a currency shows "—" on the tenants table and makes every
-- money screen guess. Backfill from the platform default (else EGP), then keep
-- the column non-null with a default so it cannot come back empty.
UPDATE "Company"
SET "defaultCurrency" = COALESCE(
  (SELECT UPPER("value") FROM "PlatformSetting" WHERE "key" = 'defaultCurrency'),
  'EGP'
)
WHERE "defaultCurrency" IS NULL OR BTRIM("defaultCurrency") = '';

ALTER TABLE "Company" ALTER COLUMN "defaultCurrency" SET DEFAULT 'EGP';
ALTER TABLE "Company" ALTER COLUMN "defaultCurrency" SET NOT NULL;
