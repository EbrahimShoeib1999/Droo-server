-- The project form sends more than the table held: slug, category, activity
-- preset, custom fields, budget and currency, and the CRM links it was created
-- from. They were dropped silently on create, so the screen showed blanks.
ALTER TABLE "Project" ADD COLUMN "slug" TEXT;
ALTER TABLE "Project" ADD COLUMN "category" TEXT;
ALTER TABLE "Project" ADD COLUMN "activityType" TEXT;
ALTER TABLE "Project" ADD COLUMN "budget" INTEGER;
ALTER TABLE "Project" ADD COLUMN "currency" TEXT;
ALTER TABLE "Project" ADD COLUMN "customFields" JSONB;
ALTER TABLE "Project" ADD COLUMN "contactId" TEXT;
ALTER TABLE "Project" ADD COLUMN "dealId" TEXT;
ALTER TABLE "Project" ADD COLUMN "contractId" TEXT;
CREATE INDEX "Project_companyId_slug_idx" ON "Project"("companyId", "slug");
CREATE INDEX "Project_contactId_idx" ON "Project"("contactId");
CREATE INDEX "Project_dealId_idx" ON "Project"("dealId");
CREATE INDEX "Project_contractId_idx" ON "Project"("contractId");
