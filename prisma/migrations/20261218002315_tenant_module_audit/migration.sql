-- CreateTable
CREATE TABLE "TenantModuleAudit" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "moduleKey" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "actorUserId" TEXT,
    "actorRole" TEXT,
    "before" JSONB,
    "after" JSONB,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TenantModuleAudit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TenantModuleAudit_companyId_createdAt_idx" ON "TenantModuleAudit"("companyId", "createdAt");

-- CreateIndex
CREATE INDEX "TenantModuleAudit_companyId_moduleKey_createdAt_idx" ON "TenantModuleAudit"("companyId", "moduleKey", "createdAt");
