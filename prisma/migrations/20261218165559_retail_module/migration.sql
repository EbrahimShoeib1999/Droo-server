-- CreateEnum
CREATE TYPE "RetailMovementKind" AS ENUM ('RECEIPT', 'SALE', 'RETURN', 'TRANSFER_OUT', 'TRANSFER_IN', 'ADJUSTMENT', 'COUNT');

-- CreateEnum
CREATE TYPE "RetailTransferStatus" AS ENUM ('DRAFT', 'SENT', 'RECEIVED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "RetailShiftStatus" AS ENUM ('OPEN', 'CLOSED');

-- CreateEnum
CREATE TYPE "RetailSaleStatus" AS ENUM ('COMPLETED', 'PARTIALLY_RETURNED', 'RETURNED');

-- CreateEnum
CREATE TYPE "RetailCountStatus" AS ENUM ('DRAFT', 'APPLIED', 'CANCELLED');

-- CreateTable
CREATE TABLE "RetailProduct" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameAr" TEXT NOT NULL DEFAULT '',
    "category" TEXT,
    "taxRateId" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RetailProduct_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RetailVariant" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "size" TEXT NOT NULL DEFAULT '',
    "color" TEXT NOT NULL DEFAULT '',
    "barcode" TEXT NOT NULL,
    "salePrice" INTEGER NOT NULL DEFAULT 0,
    "purchasePrice" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RetailVariant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RetailWarehouse" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "branchId" TEXT,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RetailWarehouse_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RetailStockBalance" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RetailStockBalance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RetailStockMovement" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "kind" "RetailMovementKind" NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unitCost" INTEGER,
    "refType" TEXT,
    "refId" TEXT,
    "note" TEXT,
    "createdById" TEXT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RetailStockMovement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RetailTransfer" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "fromWarehouseId" TEXT NOT NULL,
    "toWarehouseId" TEXT NOT NULL,
    "status" "RetailTransferStatus" NOT NULL DEFAULT 'DRAFT',
    "note" TEXT,
    "createdById" TEXT NOT NULL,
    "sentAt" TIMESTAMP(3),
    "receivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RetailTransfer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RetailTransferLine" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "transferId" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,

    CONSTRAINT "RetailTransferLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RetailStockCount" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "status" "RetailCountStatus" NOT NULL DEFAULT 'DRAFT',
    "note" TEXT,
    "createdById" TEXT NOT NULL,
    "appliedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RetailStockCount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RetailStockCountLine" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "countId" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "systemQty" INTEGER NOT NULL,
    "countedQty" INTEGER NOT NULL,

    CONSTRAINT "RetailStockCountLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RetailShift" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "cashierId" TEXT NOT NULL,
    "status" "RetailShiftStatus" NOT NULL DEFAULT 'OPEN',
    "openingCash" INTEGER NOT NULL DEFAULT 0,
    "closingCash" INTEGER,
    "expectedCash" INTEGER,
    "difference" INTEGER,
    "note" TEXT,
    "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMP(3),

    CONSTRAINT "RetailShift_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RetailSale" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "shiftId" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "status" "RetailSaleStatus" NOT NULL DEFAULT 'COMPLETED',
    "customerName" TEXT,
    "subtotal" INTEGER NOT NULL DEFAULT 0,
    "discount" INTEGER NOT NULL DEFAULT 0,
    "tax" INTEGER NOT NULL DEFAULT 0,
    "total" INTEGER NOT NULL DEFAULT 0,
    "cashPaid" INTEGER NOT NULL DEFAULT 0,
    "cardPaid" INTEGER NOT NULL DEFAULT 0,
    "changeDue" INTEGER NOT NULL DEFAULT 0,
    "journalEntryId" TEXT,
    "createdById" TEXT NOT NULL,
    "soldAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RetailSale_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RetailSaleLine" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "saleId" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "size" TEXT NOT NULL DEFAULT '',
    "color" TEXT NOT NULL DEFAULT '',
    "barcode" TEXT NOT NULL DEFAULT '',
    "quantity" INTEGER NOT NULL,
    "unitPrice" INTEGER NOT NULL,
    "lineTotal" INTEGER NOT NULL,
    "unitCost" INTEGER NOT NULL DEFAULT 0,
    "taxRate" INTEGER NOT NULL DEFAULT 0,
    "lineTax" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "RetailSaleLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RetailReturn" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "saleId" TEXT NOT NULL,
    "shiftId" TEXT,
    "number" TEXT NOT NULL,
    "subtotal" INTEGER NOT NULL DEFAULT 0,
    "tax" INTEGER NOT NULL DEFAULT 0,
    "total" INTEGER NOT NULL DEFAULT 0,
    "cashRefund" INTEGER NOT NULL DEFAULT 0,
    "cardRefund" INTEGER NOT NULL DEFAULT 0,
    "reason" TEXT,
    "journalEntryId" TEXT,
    "createdById" TEXT NOT NULL,
    "returnedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RetailReturn_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RetailReturnLine" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "returnId" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unitPrice" INTEGER NOT NULL,
    "lineTotal" INTEGER NOT NULL,
    "unitCost" INTEGER NOT NULL DEFAULT 0,
    "lineTax" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "RetailReturnLine_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RetailProduct_companyId_isActive_idx" ON "RetailProduct"("companyId", "isActive");

-- CreateIndex
CREATE INDEX "RetailProduct_companyId_name_idx" ON "RetailProduct"("companyId", "name");

-- CreateIndex
CREATE INDEX "RetailVariant_companyId_productId_idx" ON "RetailVariant"("companyId", "productId");

-- CreateIndex
CREATE UNIQUE INDEX "RetailVariant_companyId_barcode_key" ON "RetailVariant"("companyId", "barcode");

-- CreateIndex
CREATE INDEX "RetailWarehouse_companyId_isActive_idx" ON "RetailWarehouse"("companyId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "RetailWarehouse_companyId_code_key" ON "RetailWarehouse"("companyId", "code");

-- CreateIndex
CREATE INDEX "RetailStockBalance_companyId_variantId_idx" ON "RetailStockBalance"("companyId", "variantId");

-- CreateIndex
CREATE UNIQUE INDEX "RetailStockBalance_warehouseId_variantId_key" ON "RetailStockBalance"("warehouseId", "variantId");

-- CreateIndex
CREATE INDEX "RetailStockMovement_companyId_occurredAt_idx" ON "RetailStockMovement"("companyId", "occurredAt");

-- CreateIndex
CREATE INDEX "RetailStockMovement_warehouseId_variantId_occurredAt_idx" ON "RetailStockMovement"("warehouseId", "variantId", "occurredAt");

-- CreateIndex
CREATE INDEX "RetailStockMovement_refType_refId_idx" ON "RetailStockMovement"("refType", "refId");

-- CreateIndex
CREATE INDEX "RetailTransfer_companyId_status_idx" ON "RetailTransfer"("companyId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "RetailTransfer_companyId_code_key" ON "RetailTransfer"("companyId", "code");

-- CreateIndex
CREATE INDEX "RetailTransferLine_transferId_idx" ON "RetailTransferLine"("transferId");

-- CreateIndex
CREATE INDEX "RetailStockCount_companyId_warehouseId_status_idx" ON "RetailStockCount"("companyId", "warehouseId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "RetailStockCount_companyId_code_key" ON "RetailStockCount"("companyId", "code");

-- CreateIndex
CREATE INDEX "RetailStockCountLine_countId_idx" ON "RetailStockCountLine"("countId");

-- CreateIndex
CREATE INDEX "RetailShift_companyId_status_idx" ON "RetailShift"("companyId", "status");

-- CreateIndex
CREATE INDEX "RetailShift_companyId_cashierId_status_idx" ON "RetailShift"("companyId", "cashierId", "status");

-- CreateIndex
CREATE INDEX "RetailSale_companyId_soldAt_idx" ON "RetailSale"("companyId", "soldAt");

-- CreateIndex
CREATE INDEX "RetailSale_shiftId_idx" ON "RetailSale"("shiftId");

-- CreateIndex
CREATE UNIQUE INDEX "RetailSale_companyId_number_key" ON "RetailSale"("companyId", "number");

-- CreateIndex
CREATE INDEX "RetailSaleLine_saleId_idx" ON "RetailSaleLine"("saleId");

-- CreateIndex
CREATE INDEX "RetailSaleLine_companyId_variantId_idx" ON "RetailSaleLine"("companyId", "variantId");

-- CreateIndex
CREATE INDEX "RetailReturn_companyId_returnedAt_idx" ON "RetailReturn"("companyId", "returnedAt");

-- CreateIndex
CREATE UNIQUE INDEX "RetailReturn_companyId_number_key" ON "RetailReturn"("companyId", "number");

-- CreateIndex
CREATE INDEX "RetailReturnLine_returnId_idx" ON "RetailReturnLine"("returnId");

-- AddForeignKey
ALTER TABLE "RetailProduct" ADD CONSTRAINT "RetailProduct_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RetailVariant" ADD CONSTRAINT "RetailVariant_productId_fkey" FOREIGN KEY ("productId") REFERENCES "RetailProduct"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RetailWarehouse" ADD CONSTRAINT "RetailWarehouse_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RetailStockBalance" ADD CONSTRAINT "RetailStockBalance_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "RetailWarehouse"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RetailStockBalance" ADD CONSTRAINT "RetailStockBalance_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "RetailVariant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RetailStockMovement" ADD CONSTRAINT "RetailStockMovement_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RetailStockMovement" ADD CONSTRAINT "RetailStockMovement_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "RetailWarehouse"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RetailStockMovement" ADD CONSTRAINT "RetailStockMovement_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "RetailVariant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RetailTransfer" ADD CONSTRAINT "RetailTransfer_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RetailTransferLine" ADD CONSTRAINT "RetailTransferLine_transferId_fkey" FOREIGN KEY ("transferId") REFERENCES "RetailTransfer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RetailStockCount" ADD CONSTRAINT "RetailStockCount_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RetailStockCountLine" ADD CONSTRAINT "RetailStockCountLine_countId_fkey" FOREIGN KEY ("countId") REFERENCES "RetailStockCount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RetailShift" ADD CONSTRAINT "RetailShift_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RetailSale" ADD CONSTRAINT "RetailSale_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RetailSale" ADD CONSTRAINT "RetailSale_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "RetailShift"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RetailSaleLine" ADD CONSTRAINT "RetailSaleLine_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "RetailSale"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RetailReturn" ADD CONSTRAINT "RetailReturn_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RetailReturn" ADD CONSTRAINT "RetailReturn_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "RetailSale"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RetailReturnLine" ADD CONSTRAINT "RetailReturnLine_returnId_fkey" FOREIGN KEY ("returnId") REFERENCES "RetailReturn"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- The stock invariants live in the database, not only in the service: a
-- balance can never go below zero and a movement is never a no-op. A bug in a
-- future caller then fails loudly instead of quietly corrupting the stock.
ALTER TABLE "RetailStockBalance"
  ADD CONSTRAINT "RetailStockBalance_quantity_non_negative" CHECK ("quantity" >= 0);

ALTER TABLE "RetailStockMovement"
  ADD CONSTRAINT "RetailStockMovement_quantity_not_zero" CHECK ("quantity" <> 0);

ALTER TABLE "RetailSaleLine"
  ADD CONSTRAINT "RetailSaleLine_quantity_positive" CHECK ("quantity" > 0);

ALTER TABLE "RetailTransferLine"
  ADD CONSTRAINT "RetailTransferLine_quantity_positive" CHECK ("quantity" > 0);
