-- ============================================================================
-- D-ARROW SAAS FOUNDATION — WP-SaaS-01 MIGRATION ARTIFACT
-- Migration: 20261121154000_saas_schema_foundation
-- Status: UNEXECUTED ARTIFACT — STRICT STATIC REVIEW ONLY
-- Target: PostgreSQL (Additive, Non-Destructive Extension)
-- Reconciled: TrialClaim Concurrency Protection & SubscriptionHistory Delete Restriction
-- ============================================================================
-- SAFETY NOTICE:
-- This migration script is generated as an unexecuted artifact.
-- The live development database environment was provisioned via prisma db push
-- and lacks historical _prisma_migrations baseline registration.
-- DO NOT EXECUTE THIS MIGRATION DIRECTLY VIA PRISMA MIGRATE DEV OR PRISMA DB PUSH.
-- Execution requires isolated test database validation and formal baseline resolution.
-- ============================================================================

-- CreateEnum
CREATE TYPE "CompanyStatus" AS ENUM ('PROVISIONING', 'PENDING_SETUP', 'ACTIVE', 'SUSPENDED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "SubscriptionStatus" AS ENUM ('TRIALING', 'ACTIVE', 'PAST_DUE', 'GRACE_PERIOD', 'SUSPENDED', 'CANCELLED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "BillingInterval" AS ENUM ('MONTHLY', 'YEARLY');

-- CreateEnum
CREATE TYPE "PlatformOverrideType" AS ENUM ('GRANT', 'DENY');

-- CreateEnum
CREATE TYPE "TrialClaimStatus" AS ENUM ('ACTIVE', 'EXPIRED', 'CONVERTED', 'DISQUALIFIED');

-- AlterTable: Add nullable Company extensions (Zero default on status, preserving legacy rows as NULL)
ALTER TABLE "Company" ADD COLUMN     "code" TEXT,
ADD COLUMN     "status" "CompanyStatus";

-- CreateTable: Global Module Catalog (Tier 1)
CREATE TABLE "ModuleCatalog" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameAr" TEXT NOT NULL DEFAULT '',
    "description" TEXT NOT NULL DEFAULT '',
    "category" TEXT NOT NULL DEFAULT 'CORE',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ModuleCatalog_pkey" PRIMARY KEY ("id")
);

-- CreateTable: Commercial & Grandfathered Subscription Plans
CREATE TABLE "SubscriptionPlan" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameAr" TEXT NOT NULL DEFAULT '',
    "description" TEXT NOT NULL DEFAULT '',
    "currency" TEXT NOT NULL DEFAULT 'SAR',
    "priceMonthly" INTEGER NOT NULL DEFAULT 0,
    "priceYearly" INTEGER NOT NULL DEFAULT 0,
    "maxUsers" INTEGER NOT NULL DEFAULT 10,
    "maxBranches" INTEGER NOT NULL DEFAULT 2,
    "storageQuotaMb" INTEGER NOT NULL DEFAULT 10240,
    "trialDays" INTEGER NOT NULL DEFAULT 14,
    "isPublic" BOOLEAN NOT NULL DEFAULT true,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SubscriptionPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable: Plan-to-Module Entitlements (Tier 2)
CREATE TABLE "PlanEntitlement" (
    "id" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "moduleKey" TEXT NOT NULL,
    "isIncluded" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlanEntitlement_pkey" PRIMARY KEY ("id")
);

-- CreateTable: Tenant Subscriptions
CREATE TABLE "Subscription" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "status" "SubscriptionStatus" NOT NULL DEFAULT 'TRIALING',
    "billingInterval" "BillingInterval" NOT NULL DEFAULT 'MONTHLY',
    "currentPeriodStart" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "currentPeriodEnd" TIMESTAMP(3) NOT NULL,
    "trialStartedAt" TIMESTAMP(3),
    "trialEndsAt" TIMESTAMP(3),
    "graceEndsAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "suspendedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Subscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable: Subscription Lifecycle History Ledger
CREATE TABLE "SubscriptionHistory" (
    "id" TEXT NOT NULL,
    "subscriptionId" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "oldPlanId" TEXT,
    "newPlanId" TEXT NOT NULL,
    "oldStatus" "SubscriptionStatus",
    "newStatus" "SubscriptionStatus" NOT NULL,
    "reason" TEXT NOT NULL DEFAULT '',
    "actorUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SubscriptionHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable: Platform Module Overrides (Tier 3: Explicit GRANT / DENY)
CREATE TABLE "PlatformModuleOverride" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "moduleKey" TEXT NOT NULL,
    "overrideType" "PlatformOverrideType" NOT NULL,
    "reason" TEXT NOT NULL DEFAULT '',
    "actorUserId" TEXT,
    "startsAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlatformModuleOverride_pkey" PRIMARY KEY ("id")
);

-- CreateTable: Tenant Operational Module Toggles (Tier 4: Tenant Admin isEnabled)
CREATE TABLE "CompanyModule" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "moduleKey" TEXT NOT NULL,
    "isEnabled" BOOLEAN NOT NULL DEFAULT true,
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CompanyModule_pkey" PRIMARY KEY ("id")
);

-- CreateTable: Atomic Pre-Upload Storage Reservations
CREATE TABLE "StorageReservation" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "uploadId" TEXT NOT NULL,
    "sizeBytes" BIGINT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "finalizedAttachmentId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StorageReservation_pkey" PRIMARY KEY ("id")
);

-- CreateTable: Stateful Support Impersonation Sessions
CREATE TABLE "ImpersonationSession" (
    "id" TEXT NOT NULL,
    "platformAdminId" TEXT NOT NULL,
    "targetCompanyId" TEXT NOT NULL,
    "targetUserId" TEXT,
    "reason" TEXT NOT NULL,
    "sessionTokenHash" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "revocationReason" TEXT,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ImpersonationSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable: Immutable Platform Audit Trail
CREATE TABLE "PlatformAuditLog" (
    "id" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "actorEmail" TEXT NOT NULL,
    "effectiveUserId" TEXT,
    "targetTenant" TEXT,
    "targetEntity" TEXT,
    "targetId" TEXT,
    "correlationId" TEXT,
    "details" JSONB,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "timestamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlatformAuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable: Concurrency-Guarded Trial Claims (One Trial per Company)
CREATE TABLE "TrialClaim" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "claimedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "claimedByUserId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "status" "TrialClaimStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TrialClaim_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ModuleCatalog_key_key" ON "ModuleCatalog"("key");
CREATE INDEX "ModuleCatalog_isActive_idx" ON "ModuleCatalog"("isActive");

-- CreateIndex
CREATE UNIQUE INDEX "SubscriptionPlan_code_key" ON "SubscriptionPlan"("code");
CREATE INDEX "SubscriptionPlan_isActive_isPublic_idx" ON "SubscriptionPlan"("isActive", "isPublic");

-- CreateIndex
CREATE INDEX "PlanEntitlement_planId_idx" ON "PlanEntitlement"("planId");
CREATE INDEX "PlanEntitlement_moduleKey_idx" ON "PlanEntitlement"("moduleKey");
CREATE UNIQUE INDEX "PlanEntitlement_planId_moduleKey_key" ON "PlanEntitlement"("planId", "moduleKey");

-- CreateIndex
CREATE UNIQUE INDEX "Subscription_companyId_key" ON "Subscription"("companyId");
CREATE INDEX "Subscription_companyId_status_idx" ON "Subscription"("companyId", "status");
CREATE INDEX "Subscription_planId_idx" ON "Subscription"("planId");
CREATE INDEX "Subscription_status_idx" ON "Subscription"("status");

-- CreateIndex
CREATE INDEX "SubscriptionHistory_companyId_createdAt_idx" ON "SubscriptionHistory"("companyId", "createdAt");
CREATE INDEX "SubscriptionHistory_subscriptionId_idx" ON "SubscriptionHistory"("subscriptionId");

-- CreateIndex
CREATE INDEX "PlatformModuleOverride_companyId_overrideType_idx" ON "PlatformModuleOverride"("companyId", "overrideType");
CREATE INDEX "PlatformModuleOverride_moduleKey_idx" ON "PlatformModuleOverride"("moduleKey");
CREATE INDEX "PlatformModuleOverride_expiresAt_idx" ON "PlatformModuleOverride"("expiresAt");
CREATE UNIQUE INDEX "PlatformModuleOverride_companyId_moduleKey_key" ON "PlatformModuleOverride"("companyId", "moduleKey");

-- CreateIndex
CREATE INDEX "CompanyModule_companyId_isEnabled_idx" ON "CompanyModule"("companyId", "isEnabled");
CREATE INDEX "CompanyModule_moduleKey_idx" ON "CompanyModule"("moduleKey");
CREATE UNIQUE INDEX "CompanyModule_companyId_moduleKey_key" ON "CompanyModule"("companyId", "moduleKey");

-- CreateIndex
CREATE UNIQUE INDEX "StorageReservation_uploadId_key" ON "StorageReservation"("uploadId");
CREATE INDEX "StorageReservation_companyId_status_idx" ON "StorageReservation"("companyId", "status");
CREATE INDEX "StorageReservation_expiresAt_idx" ON "StorageReservation"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "ImpersonationSession_sessionTokenHash_key" ON "ImpersonationSession"("sessionTokenHash");
CREATE INDEX "ImpersonationSession_targetCompanyId_startedAt_idx" ON "ImpersonationSession"("targetCompanyId", "startedAt");
CREATE INDEX "ImpersonationSession_platformAdminId_idx" ON "ImpersonationSession"("platformAdminId");
CREATE INDEX "ImpersonationSession_expiresAt_idx" ON "ImpersonationSession"("expiresAt");
CREATE INDEX "ImpersonationSession_revokedAt_idx" ON "ImpersonationSession"("revokedAt");

-- CreateIndex
CREATE INDEX "PlatformAuditLog_action_timestamp_idx" ON "PlatformAuditLog"("action", "timestamp");
CREATE INDEX "PlatformAuditLog_targetTenant_idx" ON "PlatformAuditLog"("targetTenant");
CREATE INDEX "PlatformAuditLog_actorId_idx" ON "PlatformAuditLog"("actorId");
CREATE INDEX "PlatformAuditLog_category_idx" ON "PlatformAuditLog"("category");
CREATE INDEX "PlatformAuditLog_correlationId_idx" ON "PlatformAuditLog"("correlationId");

-- CreateIndex: Physical 1-to-1 Unique Constraint on Company Trial Claim (Concurrency Defense)
CREATE UNIQUE INDEX "TrialClaim_companyId_key" ON "TrialClaim"("companyId");
CREATE INDEX "TrialClaim_companyId_status_idx" ON "TrialClaim"("companyId", "status");
CREATE INDEX "TrialClaim_expiresAt_idx" ON "TrialClaim"("expiresAt");

-- CreateIndex: Nullable unique company code (PostgreSQL allows multiple NULLs in unique index)
CREATE UNIQUE INDEX "Company_code_key" ON "Company"("code");

-- AddForeignKey
ALTER TABLE "PlanEntitlement" ADD CONSTRAINT "PlanEntitlement_planId_fkey" FOREIGN KEY ("planId") REFERENCES "SubscriptionPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PlanEntitlement" ADD CONSTRAINT "PlanEntitlement_moduleKey_fkey" FOREIGN KEY ("moduleKey") REFERENCES "ModuleCatalog"("key") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_planId_fkey" FOREIGN KEY ("planId") REFERENCES "SubscriptionPlan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey: Restrict deletion of Subscription and Company while historical audit records exist
ALTER TABLE "SubscriptionHistory" ADD CONSTRAINT "SubscriptionHistory_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "Subscription"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SubscriptionHistory" ADD CONSTRAINT "SubscriptionHistory_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlatformModuleOverride" ADD CONSTRAINT "PlatformModuleOverride_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PlatformModuleOverride" ADD CONSTRAINT "PlatformModuleOverride_moduleKey_fkey" FOREIGN KEY ("moduleKey") REFERENCES "ModuleCatalog"("key") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompanyModule" ADD CONSTRAINT "CompanyModule_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CompanyModule" ADD CONSTRAINT "CompanyModule_moduleKey_fkey" FOREIGN KEY ("moduleKey") REFERENCES "ModuleCatalog"("key") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StorageReservation" ADD CONSTRAINT "StorageReservation_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImpersonationSession" ADD CONSTRAINT "ImpersonationSession_platformAdminId_fkey" FOREIGN KEY ("platformAdminId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ImpersonationSession" ADD CONSTRAINT "ImpersonationSession_targetCompanyId_fkey" FOREIGN KEY ("targetCompanyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TrialClaim" ADD CONSTRAINT "TrialClaim_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
