-- a meeting is about a project, a customer, or both
ALTER TABLE "Meeting"
  ADD COLUMN IF NOT EXISTS "projectId" TEXT,
  ADD COLUMN IF NOT EXISTS "customerId" TEXT;

CREATE INDEX IF NOT EXISTS "Meeting_companyId_projectId_idx" ON "Meeting"("companyId", "projectId");
CREATE INDEX IF NOT EXISTS "Meeting_companyId_customerId_idx" ON "Meeting"("companyId", "customerId");

-- existing meetings that point at a customer through the generic entity link
UPDATE "Meeting" SET "customerId" = "entityId"
WHERE "customerId" IS NULL AND "entityType" = 'customer' AND "entityId" IS NOT NULL;
