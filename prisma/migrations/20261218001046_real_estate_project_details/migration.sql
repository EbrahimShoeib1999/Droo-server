-- AlterTable
ALTER TABLE "RemExpense" ADD COLUMN     "projectId" TEXT,
ALTER COLUMN "propertyId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "RemProject" ADD COLUMN     "documents" JSONB NOT NULL DEFAULT '[]';

-- AlterTable
ALTER TABLE "RemUnit" ADD COLUMN     "images" JSONB NOT NULL DEFAULT '[]';

-- CreateTable
CREATE TABLE "RemProjectMilestone" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameAr" TEXT,
    "dueDate" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "weight" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "notes" TEXT,
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RemProjectMilestone_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RemProjectContractor" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "scope" TEXT,
    "contactName" TEXT,
    "phone" TEXT,
    "contractValue" DECIMAL(14,2),
    "currency" TEXT NOT NULL DEFAULT 'SAR',
    "status" TEXT NOT NULL DEFAULT 'active',
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RemProjectContractor_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RemProjectMilestone_companyId_projectId_idx" ON "RemProjectMilestone"("companyId", "projectId");

-- CreateIndex
CREATE INDEX "RemProjectMilestone_companyId_status_idx" ON "RemProjectMilestone"("companyId", "status");

-- CreateIndex
CREATE INDEX "RemProjectContractor_companyId_projectId_idx" ON "RemProjectContractor"("companyId", "projectId");

-- CreateIndex
CREATE INDEX "RemExpense_companyId_projectId_status_idx" ON "RemExpense"("companyId", "projectId", "status");

-- AddForeignKey
ALTER TABLE "RemExpense" ADD CONSTRAINT "RemExpense_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "RemProject"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemProjectMilestone" ADD CONSTRAINT "RemProjectMilestone_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemProjectMilestone" ADD CONSTRAINT "RemProjectMilestone_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "RemProject"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemProjectContractor" ADD CONSTRAINT "RemProjectContractor_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemProjectContractor" ADD CONSTRAINT "RemProjectContractor_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "RemProject"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Project-path units have no propertyId, so the property-scoped unique key does
-- not cover them: a code is unique per building for the live (non-archived) rows.
CREATE UNIQUE INDEX "RemUnit_company_building_code_key"
  ON "RemUnit" ("companyId", "buildingId", "code")
  WHERE "archived" = false AND "buildingId" IS NOT NULL;
