-- A plan can carry features and limits per module, and a tenant can ask the
-- platform for a change it is not allowed to make itself.
--
-- Additive only: no column is dropped or rewritten, and every statement is
-- safe to run on a database that already holds production data. Nothing here
-- changes the value of an existing row: features default to an empty array and
-- limits default to NULL, which the resolver reads as "not configured".

ALTER TABLE "PlanEntitlement" ADD COLUMN IF NOT EXISTS "features" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "PlanEntitlement" ADD COLUMN IF NOT EXISTS "limits" JSONB;

DO $$ BEGIN
  CREATE TYPE "SubscriptionRequestKind" AS ENUM ('RENEW', 'UPGRADE', 'DOWNGRADE', 'ADD_MODULE');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "SubscriptionRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "SubscriptionRequest" (
  "id"                TEXT NOT NULL,
  "companyId"         TEXT NOT NULL,
  "kind"              "SubscriptionRequestKind" NOT NULL,
  "status"            "SubscriptionRequestStatus" NOT NULL DEFAULT 'PENDING',
  "targetPlanId"      TEXT,
  "moduleKey"         TEXT,
  "periods"           INTEGER,
  "note"              TEXT NOT NULL DEFAULT '',
  "requestedByUserId" TEXT,
  "decidedByUserId"   TEXT,
  "decidedAt"         TIMESTAMP(3),
  "decisionNote"      TEXT NOT NULL DEFAULT '',
  "createdAt"         TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"         TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SubscriptionRequest_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "SubscriptionRequest_companyId_status_idx" ON "SubscriptionRequest"("companyId", "status");
CREATE INDEX IF NOT EXISTS "SubscriptionRequest_status_createdAt_idx" ON "SubscriptionRequest"("status", "createdAt");

DO $$ BEGIN
  ALTER TABLE "SubscriptionRequest"
    ADD CONSTRAINT "SubscriptionRequest_companyId_fkey"
    FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
