-- AlterTable
ALTER TABLE "RemInspection" ALTER COLUMN "propertyId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "RemLease" ALTER COLUMN "propertyId" DROP NOT NULL;
