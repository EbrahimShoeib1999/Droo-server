-- AlterTable
ALTER TABLE "Deal" ADD COLUMN "convertedToCustomer" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "convertedToProject" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "convertedAt" TIMESTAMP(3),
ADD COLUMN "convertedById" TEXT,
ADD COLUMN "convertedProjectId" TEXT;

-- AddForeignKey
ALTER TABLE "Deal" ADD CONSTRAINT "Deal_convertedById_fkey" FOREIGN KEY ("convertedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Deal" ADD CONSTRAINT "Deal_convertedProjectId_fkey" FOREIGN KEY ("convertedProjectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CreateIndex
CREATE INDEX "Deal_convertedToCustomer_idx" ON "Deal"("convertedToCustomer");

CREATE INDEX "Deal_convertedToProject_idx" ON "Deal"("convertedToProject");
