-- RBAC Phase 1: custom roles, per-resource scopes and branch access.
-- Additive only: no existing column or table is changed or dropped.

-- CreateEnum
CREATE TYPE "ScopeLevel" AS ENUM ('OWN', 'TEAM', 'DEPARTMENT', 'BRANCH', 'COMPANY');

CREATE TABLE "CompanyRole" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "nameAr" TEXT NOT NULL,
    "nameEn" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "templateKey" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdByUserId" TEXT,
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "CompanyRole_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CompanyRole_id_companyId_key" ON "CompanyRole"("id", "companyId");
CREATE INDEX "CompanyRole_companyId_deletedAt_idx" ON "CompanyRole"("companyId", "deletedAt");
-- Names are unique among live roles only, so a deleted name can be reused.
CREATE UNIQUE INDEX "CompanyRole_live_nameEn_key" ON "CompanyRole"("companyId", lower("nameEn")) WHERE "deletedAt" IS NULL;
CREATE UNIQUE INDEX "CompanyRole_live_nameAr_key" ON "CompanyRole"("companyId", lower("nameAr")) WHERE "deletedAt" IS NULL;

CREATE TABLE "CompanyRolePermission" (
    "roleId" TEXT NOT NULL,
    "atom" TEXT NOT NULL,
    CONSTRAINT "CompanyRolePermission_pkey" PRIMARY KEY ("roleId", "atom")
);
CREATE INDEX "CompanyRolePermission_atom_idx" ON "CompanyRolePermission"("atom");

CREATE TABLE "CompanyRoleScope" (
    "roleId" TEXT NOT NULL,
    "resource" TEXT NOT NULL,
    "level" "ScopeLevel" NOT NULL,
    CONSTRAINT "CompanyRoleScope_pkey" PRIMARY KEY ("roleId", "resource")
);

CREATE TABLE "MembershipBranchAccess" (
    "membershipId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MembershipBranchAccess_pkey" PRIMARY KEY ("membershipId", "branchId")
);
CREATE INDEX "MembershipBranchAccess_branchId_idx" ON "MembershipBranchAccess"("branchId");

ALTER TABLE "CompanyMembership" ADD COLUMN "customRoleId" TEXT;
CREATE INDEX "CompanyMembership_customRoleId_idx" ON "CompanyMembership"("customRoleId");

ALTER TABLE "CompanyRole" ADD CONSTRAINT "CompanyRole_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CompanyRolePermission" ADD CONSTRAINT "CompanyRolePermission_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "CompanyRole"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CompanyRoleScope" ADD CONSTRAINT "CompanyRoleScope_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "CompanyRole"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MembershipBranchAccess" ADD CONSTRAINT "MembershipBranchAccess_membershipId_fkey" FOREIGN KEY ("membershipId") REFERENCES "CompanyMembership"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MembershipBranchAccess" ADD CONSTRAINT "MembershipBranchAccess_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CompanyMembership" ADD CONSTRAINT "CompanyMembership_customRoleId_companyId_fkey" FOREIGN KEY ("customRoleId", "companyId") REFERENCES "CompanyRole"("id", "companyId") ON DELETE RESTRICT ON UPDATE RESTRICT;
