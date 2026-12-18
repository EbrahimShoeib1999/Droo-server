-- Companies created before the tax profile existed have no value, and the
-- column is now NOT NULL: backfill first, then tighten. Editing the original
-- migration would never run here (prisma migrate deploy does not re-run an
-- applied migration), which is why this is its own migration.
UPDATE "Company" SET "taxProfile" = 'GENERIC' WHERE "taxProfile" IS NULL;
ALTER TABLE "Company" ALTER COLUMN "taxProfile" SET NOT NULL;
