-- Owner payouts (how the money actually left), property-level shares linked to
-- the owner record, and the lease renewal link.

ALTER TABLE "RemOwnership" ADD COLUMN IF NOT EXISTS "ownerId" TEXT;

CREATE INDEX IF NOT EXISTS "RemOwnership_ownerId_idx" ON "RemOwnership" ("ownerId");

DO $$ BEGIN
  ALTER TABLE "RemOwnership"
    ADD CONSTRAINT "RemOwnership_ownerId_fkey"
    FOREIGN KEY ("ownerId") REFERENCES "RemOwner"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE "RemLease" ADD COLUMN IF NOT EXISTS "renewedFromId" TEXT;

CREATE INDEX IF NOT EXISTS "RemLease_renewedFromId_idx" ON "RemLease" ("renewedFromId");

DO $$ BEGIN
  ALTER TABLE "RemLease"
    ADD CONSTRAINT "RemLease_renewedFromId_fkey"
    FOREIGN KEY ("renewedFromId") REFERENCES "RemLease"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "RemOwnerPayout" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "ownerId" TEXT NOT NULL,
  "statementId" TEXT,
  "amount" DECIMAL(14,2) NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'SAR',
  "method" TEXT NOT NULL DEFAULT 'bank_transfer',
  "reference" TEXT,
  "paidAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "notes" TEXT,
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "RemOwnerPayout_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "RemOwnerPayout_companyId_ownerId_paidAt_idx" ON "RemOwnerPayout" ("companyId", "ownerId", "paidAt");
CREATE INDEX IF NOT EXISTS "RemOwnerPayout_statementId_idx" ON "RemOwnerPayout" ("statementId");

DO $$ BEGIN
  ALTER TABLE "RemOwnerPayout"
    ADD CONSTRAINT "RemOwnerPayout_companyId_fkey"
    FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "RemOwnerPayout"
    ADD CONSTRAINT "RemOwnerPayout_ownerId_fkey"
    FOREIGN KEY ("ownerId") REFERENCES "RemOwner"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "RemOwnerPayout"
    ADD CONSTRAINT "RemOwnerPayout_statementId_fkey"
    FOREIGN KEY ("statementId") REFERENCES "RemOwnerStatement"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
