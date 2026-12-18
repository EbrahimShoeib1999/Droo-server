-- AlterTable
ALTER TABLE "RemBuilding" ADD COLUMN     "phaseId" TEXT,
ADD COLUMN     "projectId" TEXT,
ALTER COLUMN "propertyId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "RemPayment" ADD COLUMN     "saleContractId" TEXT,
ALTER COLUMN "leaseId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "RemUnit" ADD COLUMN     "phaseId" TEXT,
ADD COLUMN     "projectId" TEXT,
ALTER COLUMN "propertyId" DROP NOT NULL;

-- CreateTable
CREATE TABLE "RemProject" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "nameEn" TEXT NOT NULL,
    "nameAr" TEXT,
    "description" TEXT,
    "status" TEXT NOT NULL DEFAULT 'planning',
    "country" TEXT,
    "city" TEXT,
    "district" TEXT,
    "address" TEXT,
    "lat" DOUBLE PRECISION,
    "lng" DOUBLE PRECISION,
    "startDate" TIMESTAMP(3),
    "expectedEndDate" TIMESTAMP(3),
    "actualEndDate" TIMESTAMP(3),
    "budgetAmount" DECIMAL(14,2),
    "actualCost" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "currency" TEXT NOT NULL DEFAULT 'SAR',
    "progressPercent" INTEGER NOT NULL DEFAULT 0,
    "projectManagerId" TEXT,
    "notes" TEXT,
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RemProject_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RemPhase" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "nameEn" TEXT NOT NULL,
    "nameAr" TEXT,
    "sequence" INTEGER NOT NULL DEFAULT 1,
    "status" TEXT NOT NULL DEFAULT 'planning',
    "startDate" TIMESTAMP(3),
    "endDate" TIMESTAMP(3),
    "budgetAmount" DECIMAL(14,2),
    "progressPercent" INTEGER NOT NULL DEFAULT 0,
    "notes" TEXT,
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RemPhase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RemFloor" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "buildingId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameAr" TEXT,
    "level" INTEGER NOT NULL DEFAULT 0,
    "notes" TEXT,
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RemFloor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RemOwner" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "ownerType" TEXT NOT NULL DEFAULT 'individual',
    "nameEn" TEXT NOT NULL,
    "nameAr" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "nationalIdOrCr" TEXT,
    "vatNumber" TEXT,
    "address" TEXT,
    "bankAccount" TEXT,
    "iban" TEXT,
    "userId" TEXT,
    "notes" TEXT,
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RemOwner_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RemManagementAgreement" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "propertyId" TEXT,
    "scope" TEXT NOT NULL DEFAULT 'property',
    "unitId" TEXT,
    "feePercent" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "feeFixed" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "currency" TEXT NOT NULL DEFAULT 'SAR',
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'active',
    "terms" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RemManagementAgreement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RemUnitOwnership" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "unitId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "sharePercent" DECIMAL(5,2) NOT NULL DEFAULT 100,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RemUnitOwnership_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RemOwnerStatement" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
    "grossCollected" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "managementFees" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "expenses" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "netPayout" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "currency" TEXT NOT NULL DEFAULT 'SAR',
    "status" TEXT NOT NULL DEFAULT 'draft',
    "paidAt" TIMESTAMP(3),
    "lines" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RemOwnerStatement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RemLead" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameAr" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "source" TEXT,
    "stage" TEXT NOT NULL DEFAULT 'new',
    "assignedToId" TEXT,
    "budgetMin" DECIMAL(14,2),
    "budgetMax" DECIMAL(14,2),
    "currency" TEXT NOT NULL DEFAULT 'SAR',
    "projectId" TEXT,
    "unitId" TEXT,
    "notes" TEXT,
    "lostReason" TEXT,
    "customerId" TEXT,
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RemLead_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RemViewing" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "unitId" TEXT NOT NULL,
    "agentId" TEXT,
    "scheduledAt" TIMESTAMP(3) NOT NULL,
    "completedAt" TIMESTAMP(3),
    "outcome" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RemViewing_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RemOffer" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "unitId" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'SAR',
    "status" TEXT NOT NULL DEFAULT 'pending',
    "validUntil" TIMESTAMP(3),
    "terms" TEXT,
    "createdById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RemOffer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RemReservation" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "unitId" TEXT NOT NULL,
    "leadId" TEXT,
    "customerName" TEXT NOT NULL,
    "customerPhone" TEXT,
    "depositAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "currency" TEXT NOT NULL DEFAULT 'SAR',
    "status" TEXT NOT NULL DEFAULT 'active',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "convertedContractId" TEXT,
    "cancelledReason" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RemReservation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RemSaleContract" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "unitId" TEXT NOT NULL,
    "reservationId" TEXT,
    "buyerName" TEXT NOT NULL,
    "buyerPhone" TEXT,
    "buyerEmail" TEXT,
    "buyerNationalId" TEXT,
    "customerId" TEXT,
    "totalAmount" DECIMAL(14,2) NOT NULL,
    "downPayment" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "currency" TEXT NOT NULL DEFAULT 'SAR',
    "status" TEXT NOT NULL DEFAULT 'draft',
    "signedAt" TIMESTAMP(3),
    "activatedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "cancellationReason" TEXT,
    "commissionAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "commissionAgentId" TEXT,
    "createdById" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RemSaleContract_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RemInstallmentPlan" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "contractId" TEXT NOT NULL,
    "frequency" TEXT NOT NULL DEFAULT 'monthly',
    "installmentsCount" INTEGER NOT NULL,
    "downPayment" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "startDate" TIMESTAMP(3) NOT NULL,
    "totalAmount" DECIMAL(14,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'SAR',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RemInstallmentPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RemSaleInstallment" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "contractId" TEXT NOT NULL,
    "sequenceNo" INTEGER NOT NULL,
    "dueDate" TIMESTAMP(3) NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "paidAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RemSaleInstallment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RemCommission" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "contractId" TEXT,
    "leaseId" TEXT,
    "agentId" TEXT,
    "amount" DECIMAL(14,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'SAR',
    "status" TEXT NOT NULL DEFAULT 'pending',
    "paidAt" TIMESTAMP(3),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RemCommission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RemReceipt" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "paymentId" TEXT,
    "amount" DECIMAL(14,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'SAR',
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "issuedById" TEXT,
    "partyName" TEXT NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RemReceipt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RemLateFeePolicy" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "graceDays" INTEGER NOT NULL DEFAULT 0,
    "feeType" TEXT NOT NULL DEFAULT 'percent',
    "feeValue" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "maxFee" DECIMAL(14,2),
    "appliesTo" TEXT NOT NULL DEFAULT 'both',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RemLateFeePolicy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RemServiceCharge" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "propertyId" TEXT,
    "unitId" TEXT,
    "nameEn" TEXT NOT NULL,
    "nameAr" TEXT,
    "amount" DECIMAL(14,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'SAR',
    "frequency" TEXT NOT NULL DEFAULT 'monthly',
    "dueDate" TIMESTAMP(3),
    "periodStart" TIMESTAMP(3),
    "periodEnd" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'pending',
    "paidAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "invoiceId" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RemServiceCharge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RemMeter" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "unitId" TEXT NOT NULL,
    "meterType" TEXT NOT NULL DEFAULT 'electricity',
    "serialNumber" TEXT NOT NULL,
    "unitPrice" DECIMAL(10,4) NOT NULL DEFAULT 0,
    "currency" TEXT NOT NULL DEFAULT 'SAR',
    "lastReading" DECIMAL(14,3),
    "lastReadingAt" TIMESTAMP(3),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RemMeter_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RemMeterReading" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "meterId" TEXT NOT NULL,
    "readingDate" TIMESTAMP(3) NOT NULL,
    "reading" DECIMAL(14,3) NOT NULL,
    "previousReading" DECIMAL(14,3),
    "consumption" DECIMAL(14,3) NOT NULL,
    "unitPrice" DECIMAL(10,4) NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'SAR',
    "billed" BOOLEAN NOT NULL DEFAULT false,
    "chargeId" TEXT,
    "recordedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RemMeterReading_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RemMaintenanceRequest" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "unitId" TEXT,
    "propertyId" TEXT,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "category" TEXT NOT NULL DEFAULT 'general',
    "priority" TEXT NOT NULL DEFAULT 'normal',
    "status" TEXT NOT NULL DEFAULT 'new',
    "reportedByName" TEXT,
    "reportedByPhone" TEXT,
    "reportedByType" TEXT NOT NULL DEFAULT 'tenant',
    "assignedToId" TEXT,
    "costAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "currency" TEXT NOT NULL DEFAULT 'SAR',
    "paidBy" TEXT NOT NULL DEFAULT 'owner',
    "scheduledAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "resolution" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RemMaintenanceRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RemProject_companyId_status_archived_idx" ON "RemProject"("companyId", "status", "archived");

-- CreateIndex
CREATE UNIQUE INDEX "RemProject_companyId_code_key" ON "RemProject"("companyId", "code");

-- CreateIndex
CREATE INDEX "RemPhase_companyId_status_idx" ON "RemPhase"("companyId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "RemPhase_projectId_code_key" ON "RemPhase"("projectId", "code");

-- CreateIndex
CREATE INDEX "RemFloor_companyId_idx" ON "RemFloor"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "RemFloor_buildingId_level_key" ON "RemFloor"("buildingId", "level");

-- CreateIndex
CREATE INDEX "RemOwner_companyId_archived_idx" ON "RemOwner"("companyId", "archived");

-- CreateIndex
CREATE UNIQUE INDEX "RemOwner_companyId_code_key" ON "RemOwner"("companyId", "code");

-- CreateIndex
CREATE INDEX "RemManagementAgreement_companyId_ownerId_status_idx" ON "RemManagementAgreement"("companyId", "ownerId", "status");

-- CreateIndex
CREATE INDEX "RemManagementAgreement_companyId_propertyId_idx" ON "RemManagementAgreement"("companyId", "propertyId");

-- CreateIndex
CREATE INDEX "RemUnitOwnership_companyId_ownerId_idx" ON "RemUnitOwnership"("companyId", "ownerId");

-- CreateIndex
CREATE UNIQUE INDEX "RemUnitOwnership_unitId_ownerId_key" ON "RemUnitOwnership"("unitId", "ownerId");

-- CreateIndex
CREATE INDEX "RemOwnerStatement_companyId_ownerId_status_idx" ON "RemOwnerStatement"("companyId", "ownerId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "RemOwnerStatement_companyId_code_key" ON "RemOwnerStatement"("companyId", "code");

-- CreateIndex
CREATE INDEX "RemLead_companyId_stage_assignedToId_idx" ON "RemLead"("companyId", "stage", "assignedToId");

-- CreateIndex
CREATE UNIQUE INDEX "RemLead_companyId_code_key" ON "RemLead"("companyId", "code");

-- CreateIndex
CREATE INDEX "RemViewing_companyId_leadId_idx" ON "RemViewing"("companyId", "leadId");

-- CreateIndex
CREATE INDEX "RemViewing_companyId_unitId_scheduledAt_idx" ON "RemViewing"("companyId", "unitId", "scheduledAt");

-- CreateIndex
CREATE INDEX "RemOffer_companyId_unitId_status_idx" ON "RemOffer"("companyId", "unitId", "status");

-- CreateIndex
CREATE INDEX "RemOffer_companyId_leadId_idx" ON "RemOffer"("companyId", "leadId");

-- CreateIndex
CREATE INDEX "RemReservation_companyId_unitId_status_idx" ON "RemReservation"("companyId", "unitId", "status");

-- CreateIndex
CREATE INDEX "RemReservation_status_expiresAt_idx" ON "RemReservation"("status", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "RemReservation_companyId_code_key" ON "RemReservation"("companyId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "RemSaleContract_reservationId_key" ON "RemSaleContract"("reservationId");

-- CreateIndex
CREATE INDEX "RemSaleContract_companyId_unitId_status_idx" ON "RemSaleContract"("companyId", "unitId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "RemSaleContract_companyId_code_key" ON "RemSaleContract"("companyId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "RemInstallmentPlan_contractId_key" ON "RemInstallmentPlan"("contractId");

-- CreateIndex
CREATE INDEX "RemInstallmentPlan_companyId_idx" ON "RemInstallmentPlan"("companyId");

-- CreateIndex
CREATE INDEX "RemSaleInstallment_companyId_status_dueDate_idx" ON "RemSaleInstallment"("companyId", "status", "dueDate");

-- CreateIndex
CREATE UNIQUE INDEX "RemSaleInstallment_contractId_sequenceNo_key" ON "RemSaleInstallment"("contractId", "sequenceNo");

-- CreateIndex
CREATE INDEX "RemCommission_companyId_status_agentId_idx" ON "RemCommission"("companyId", "status", "agentId");

-- CreateIndex
CREATE UNIQUE INDEX "RemReceipt_paymentId_key" ON "RemReceipt"("paymentId");

-- CreateIndex
CREATE INDEX "RemReceipt_companyId_issuedAt_idx" ON "RemReceipt"("companyId", "issuedAt");

-- CreateIndex
CREATE UNIQUE INDEX "RemReceipt_companyId_code_key" ON "RemReceipt"("companyId", "code");

-- CreateIndex
CREATE INDEX "RemLateFeePolicy_companyId_active_idx" ON "RemLateFeePolicy"("companyId", "active");

-- CreateIndex
CREATE INDEX "RemServiceCharge_companyId_status_dueDate_idx" ON "RemServiceCharge"("companyId", "status", "dueDate");

-- CreateIndex
CREATE INDEX "RemServiceCharge_companyId_unitId_idx" ON "RemServiceCharge"("companyId", "unitId");

-- CreateIndex
CREATE UNIQUE INDEX "RemServiceCharge_companyId_code_key" ON "RemServiceCharge"("companyId", "code");

-- CreateIndex
CREATE INDEX "RemMeter_companyId_unitId_idx" ON "RemMeter"("companyId", "unitId");

-- CreateIndex
CREATE UNIQUE INDEX "RemMeter_companyId_serialNumber_key" ON "RemMeter"("companyId", "serialNumber");

-- CreateIndex
CREATE INDEX "RemMeterReading_companyId_billed_idx" ON "RemMeterReading"("companyId", "billed");

-- CreateIndex
CREATE UNIQUE INDEX "RemMeterReading_meterId_readingDate_key" ON "RemMeterReading"("meterId", "readingDate");

-- CreateIndex
CREATE INDEX "RemMaintenanceRequest_companyId_status_priority_idx" ON "RemMaintenanceRequest"("companyId", "status", "priority");

-- CreateIndex
CREATE UNIQUE INDEX "RemMaintenanceRequest_companyId_code_key" ON "RemMaintenanceRequest"("companyId", "code");

-- CreateIndex
CREATE INDEX "RemBuilding_companyId_projectId_idx" ON "RemBuilding"("companyId", "projectId");

-- CreateIndex
CREATE INDEX "RemPayment_companyId_saleContractId_idx" ON "RemPayment"("companyId", "saleContractId");

-- AddForeignKey
ALTER TABLE "RemBuilding" ADD CONSTRAINT "RemBuilding_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "RemProject"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemBuilding" ADD CONSTRAINT "RemBuilding_phaseId_fkey" FOREIGN KEY ("phaseId") REFERENCES "RemPhase"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemUnit" ADD CONSTRAINT "RemUnit_floorId_fkey" FOREIGN KEY ("floorId") REFERENCES "RemFloor"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemUnit" ADD CONSTRAINT "RemUnit_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "RemProject"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemUnit" ADD CONSTRAINT "RemUnit_phaseId_fkey" FOREIGN KEY ("phaseId") REFERENCES "RemPhase"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemPayment" ADD CONSTRAINT "RemPayment_saleContractId_fkey" FOREIGN KEY ("saleContractId") REFERENCES "RemSaleContract"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemProject" ADD CONSTRAINT "RemProject_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemPhase" ADD CONSTRAINT "RemPhase_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemPhase" ADD CONSTRAINT "RemPhase_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "RemProject"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemFloor" ADD CONSTRAINT "RemFloor_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemFloor" ADD CONSTRAINT "RemFloor_buildingId_fkey" FOREIGN KEY ("buildingId") REFERENCES "RemBuilding"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemOwner" ADD CONSTRAINT "RemOwner_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemManagementAgreement" ADD CONSTRAINT "RemManagementAgreement_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemManagementAgreement" ADD CONSTRAINT "RemManagementAgreement_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "RemOwner"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemUnitOwnership" ADD CONSTRAINT "RemUnitOwnership_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemUnitOwnership" ADD CONSTRAINT "RemUnitOwnership_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "RemUnit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemUnitOwnership" ADD CONSTRAINT "RemUnitOwnership_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "RemOwner"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemOwnerStatement" ADD CONSTRAINT "RemOwnerStatement_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemOwnerStatement" ADD CONSTRAINT "RemOwnerStatement_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "RemOwner"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemLead" ADD CONSTRAINT "RemLead_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemLead" ADD CONSTRAINT "RemLead_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "RemProject"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemViewing" ADD CONSTRAINT "RemViewing_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemViewing" ADD CONSTRAINT "RemViewing_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "RemLead"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemViewing" ADD CONSTRAINT "RemViewing_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "RemUnit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemOffer" ADD CONSTRAINT "RemOffer_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemOffer" ADD CONSTRAINT "RemOffer_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "RemLead"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemOffer" ADD CONSTRAINT "RemOffer_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "RemUnit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemReservation" ADD CONSTRAINT "RemReservation_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemReservation" ADD CONSTRAINT "RemReservation_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "RemUnit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemReservation" ADD CONSTRAINT "RemReservation_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "RemLead"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemSaleContract" ADD CONSTRAINT "RemSaleContract_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemSaleContract" ADD CONSTRAINT "RemSaleContract_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "RemUnit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemSaleContract" ADD CONSTRAINT "RemSaleContract_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "RemReservation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemInstallmentPlan" ADD CONSTRAINT "RemInstallmentPlan_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemInstallmentPlan" ADD CONSTRAINT "RemInstallmentPlan_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "RemSaleContract"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemSaleInstallment" ADD CONSTRAINT "RemSaleInstallment_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemSaleInstallment" ADD CONSTRAINT "RemSaleInstallment_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "RemSaleContract"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemCommission" ADD CONSTRAINT "RemCommission_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemReceipt" ADD CONSTRAINT "RemReceipt_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemLateFeePolicy" ADD CONSTRAINT "RemLateFeePolicy_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemServiceCharge" ADD CONSTRAINT "RemServiceCharge_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemMeter" ADD CONSTRAINT "RemMeter_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemMeter" ADD CONSTRAINT "RemMeter_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "RemUnit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemMeterReading" ADD CONSTRAINT "RemMeterReading_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemMeterReading" ADD CONSTRAINT "RemMeterReading_meterId_fkey" FOREIGN KEY ("meterId") REFERENCES "RemMeter"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemMaintenanceRequest" ADD CONSTRAINT "RemMaintenanceRequest_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemMaintenanceRequest" ADD CONSTRAINT "RemMaintenanceRequest_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "RemUnit"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Real-estate invariants enforced by the database, not only by the service.

ALTER TABLE "RemBuilding"
  ADD CONSTRAINT "RemBuilding_one_parent_chk"
  CHECK (("propertyId" IS NOT NULL AND "projectId" IS NULL)
      OR ("propertyId" IS NULL AND "projectId" IS NOT NULL));

CREATE UNIQUE INDEX "RemLease_one_active_per_unit"
  ON "RemLease" ("unitId")
  WHERE "status" IN ('active', 'renewed');

CREATE UNIQUE INDEX "RemReservation_one_active_per_unit"
  ON "RemReservation" ("unitId")
  WHERE "status" = 'active';

CREATE UNIQUE INDEX "RemSaleContract_one_live_per_unit"
  ON "RemSaleContract" ("unitId")
  WHERE "status" IN ('draft', 'active');
