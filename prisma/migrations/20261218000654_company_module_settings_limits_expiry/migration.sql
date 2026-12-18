-- AlterTable
ALTER TABLE "CompanyModule" ADD COLUMN     "enabledAt" TIMESTAMP(3),
ADD COLUMN     "expiresAt" TIMESTAMP(3),
ADD COLUMN     "limits" JSONB,
ADD COLUMN     "settings" JSONB;
