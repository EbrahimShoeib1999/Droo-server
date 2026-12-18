-- AlterTable
ALTER TABLE "RemReceipt" ADD COLUMN     "voidReason" TEXT,
ADD COLUMN     "voidedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "RemSaleInstallment" ADD COLUMN     "isDownPayment" BOOLEAN NOT NULL DEFAULT false;

-- AddForeignKey
ALTER TABLE "RemCommission" ADD CONSTRAINT "RemCommission_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "RemSaleContract"("id") ON DELETE SET NULL ON UPDATE CASCADE;
