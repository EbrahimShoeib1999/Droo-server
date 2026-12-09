-- Reviewed non-destructive additive migration for:
-- Auth password reset, Communication (Notifications, Chat, Presence, Meetings),
-- Real Estate (rem_*), Facilities (fm_*), Agency (mkt_*), Automation, Custom Modules.

CREATE TABLE "PasswordResetToken" (
    "id" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PasswordResetToken_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PasswordResetToken_tokenHash_key" ON "PasswordResetToken"("tokenHash");
CREATE INDEX "PasswordResetToken_userId_idx" ON "PasswordResetToken"("userId");
CREATE INDEX "PasswordResetToken_expiresAt_idx" ON "PasswordResetToken"("expiresAt");
ALTER TABLE "PasswordResetToken" ADD CONSTRAINT "PasswordResetToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "AppNotification" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'general',
    "isRead" BOOLEAN NOT NULL DEFAULT false,
    "readAt" TIMESTAMP(3),
    "link" TEXT,
    "titleKey" TEXT,
    "bodyKey" TEXT,
    "params" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AppNotification_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AppNotification_companyId_userId_isRead_idx" ON "AppNotification"("companyId", "userId", "isRead");
CREATE INDEX "AppNotification_companyId_userId_createdAt_idx" ON "AppNotification"("companyId", "userId", "createdAt");
ALTER TABLE "AppNotification" ADD CONSTRAINT "AppNotification_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "NotificationPreference" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "emailEnabled" BOOLEAN NOT NULL DEFAULT true,
    "pushEnabled" BOOLEAN NOT NULL DEFAULT true,
    "inAppEnabled" BOOLEAN NOT NULL DEFAULT true,
    "chatMentionsOnly" BOOLEAN NOT NULL DEFAULT false,
    "mutedTypes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "NotificationPreference_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "NotificationPreference_companyId_userId_key" ON "NotificationPreference"("companyId", "userId");
CREATE INDEX "NotificationPreference_companyId_userId_idx" ON "NotificationPreference"("companyId", "userId");
ALTER TABLE "NotificationPreference" ADD CONSTRAINT "NotificationPreference_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "ChatConversation" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'dm',
    "participantKey" TEXT NOT NULL DEFAULT '',
    "name" TEXT,
    "slug" TEXT,
    "topic" TEXT,
    "visibility" TEXT NOT NULL DEFAULT 'public',
    "readOnly" BOOLEAN NOT NULL DEFAULT false,
    "lastMessageAt" TIMESTAMP(3),
    "lastMessagePreview" TEXT NOT NULL DEFAULT '',
    "createdBy" TEXT NOT NULL,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ChatConversation_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ChatConversation_companyId_type_idx" ON "ChatConversation"("companyId", "type");
CREATE INDEX "ChatConversation_companyId_participantKey_idx" ON "ChatConversation"("companyId", "participantKey");
CREATE INDEX "ChatConversation_companyId_lastMessageAt_idx" ON "ChatConversation"("companyId", "lastMessageAt");
ALTER TABLE "ChatConversation" ADD CONSTRAINT "ChatConversation_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "ChatParticipant" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'member',
    "lastReadAt" TIMESTAMP(3),
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ChatParticipant_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ChatParticipant_conversationId_userId_key" ON "ChatParticipant"("conversationId", "userId");
CREATE INDEX "ChatParticipant_userId_idx" ON "ChatParticipant"("userId");
ALTER TABLE "ChatParticipant" ADD CONSTRAINT "ChatParticipant_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "ChatConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "ChatMessage" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "senderId" TEXT NOT NULL,
    "body" TEXT NOT NULL DEFAULT '',
    "messageType" TEXT NOT NULL DEFAULT 'text',
    "attachments" JSONB,
    "mentionedUserIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "mentionsEveryone" BOOLEAN NOT NULL DEFAULT false,
    "parentMessageId" TEXT,
    "replyCount" INTEGER NOT NULL DEFAULT 0,
    "lastReplyAt" TIMESTAMP(3),
    "editedAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ChatMessage_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ChatMessage_conversationId_createdAt_idx" ON "ChatMessage"("conversationId", "createdAt");
CREATE INDEX "ChatMessage_parentMessageId_idx" ON "ChatMessage"("parentMessageId");
ALTER TABLE "ChatMessage" ADD CONSTRAINT "ChatMessage_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "ChatConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "UserPresence" (
    "userId" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'offline',
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "UserPresence_pkey" PRIMARY KEY ("userId")
);
CREATE INDEX "UserPresence_companyId_status_idx" ON "UserPresence"("companyId", "status");
ALTER TABLE "UserPresence" ADD CONSTRAINT "UserPresence_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "Meeting" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "team" TEXT NOT NULL DEFAULT '',
    "agenda" TEXT NOT NULL DEFAULT '',
    "startAt" TIMESTAMP(3) NOT NULL,
    "durationMinutes" INTEGER NOT NULL DEFAULT 30,
    "location" TEXT NOT NULL DEFAULT '',
    "organizerId" TEXT,
    "attendeeIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "reminderMinutesBefore" INTEGER NOT NULL DEFAULT 15,
    "remindedUserIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "status" TEXT NOT NULL DEFAULT 'scheduled',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Meeting_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "Meeting_companyId_startAt_idx" ON "Meeting"("companyId", "startAt");
CREATE INDEX "Meeting_companyId_status_idx" ON "Meeting"("companyId", "status");
ALTER TABLE "Meeting" ADD CONSTRAINT "Meeting_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "RemProperty" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "nameEn" TEXT NOT NULL,
    "nameAr" TEXT,
    "propertyType" TEXT NOT NULL DEFAULT 'residential',
    "status" TEXT NOT NULL DEFAULT 'active',
    "country" TEXT,
    "city" TEXT,
    "district" TEXT,
    "street" TEXT,
    "buildingAddress" TEXT,
    "postalCode" TEXT,
    "lat" DOUBLE PRECISION,
    "lng" DOUBLE PRECISION,
    "acquisitionDate" TIMESTAMP(3),
    "acquisitionPrice" DECIMAL(14,2),
    "valuation" DECIMAL(14,2),
    "valuationDate" TIMESTAMP(3),
    "currency" TEXT NOT NULL DEFAULT 'SAR',
    "totalArea" DOUBLE PRECISION,
    "commonArea" DOUBLE PRECISION,
    "areaUnit" TEXT NOT NULL DEFAULT 'm2',
    "managerId" TEXT,
    "notes" TEXT,
    "documents" JSONB NOT NULL DEFAULT '[]',
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "RemProperty_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "RemProperty_companyId_code_key" ON "RemProperty"("companyId", "code");
CREATE INDEX "RemProperty_companyId_status_archived_idx" ON "RemProperty"("companyId", "status", "archived");
ALTER TABLE "RemProperty" ADD CONSTRAINT "RemProperty_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "RemBuilding" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "nameEn" TEXT NOT NULL,
    "nameAr" TEXT,
    "locationNote" TEXT,
    "floors" JSONB NOT NULL DEFAULT '[]',
    "sharedFacilities" TEXT,
    "notes" TEXT,
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "RemBuilding_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "RemBuilding_companyId_code_key" ON "RemBuilding"("companyId", "code");
CREATE INDEX "RemBuilding_companyId_propertyId_idx" ON "RemBuilding"("companyId", "propertyId");
ALTER TABLE "RemBuilding" ADD CONSTRAINT "RemBuilding_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RemBuilding" ADD CONSTRAINT "RemBuilding_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "RemProperty"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "RemUnit" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "buildingId" TEXT,
    "floorId" TEXT,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameAr" TEXT,
    "unitType" TEXT NOT NULL DEFAULT 'apartment',
    "usageClassification" TEXT,
    "area" DOUBLE PRECISION,
    "areaUnit" TEXT NOT NULL DEFAULT 'm2',
    "bedrooms" INTEGER,
    "bathrooms" INTEGER,
    "roomsCount" INTEGER,
    "parkingSpaces" INTEGER,
    "layoutNote" TEXT,
    "finishingCondition" TEXT,
    "furnished" BOOLEAN NOT NULL DEFAULT false,
    "amenities" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "operationalStatus" TEXT NOT NULL DEFAULT 'active',
    "maintenanceHold" BOOLEAN NOT NULL DEFAULT false,
    "occupancyStatus" TEXT NOT NULL DEFAULT 'vacant',
    "askingRent" DECIMAL(14,2),
    "suggestedSalePrice" DECIMAL(14,2),
    "currency" TEXT NOT NULL DEFAULT 'SAR',
    "availabilityDate" TIMESTAMP(3),
    "availabilityNote" TEXT,
    "meters" JSONB NOT NULL DEFAULT '[]',
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "RemUnit_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "RemUnit_companyId_propertyId_code_key" ON "RemUnit"("companyId", "propertyId", "code");
CREATE INDEX "RemUnit_companyId_occupancyStatus_idx" ON "RemUnit"("companyId", "occupancyStatus");
ALTER TABLE "RemUnit" ADD CONSTRAINT "RemUnit_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RemUnit" ADD CONSTRAINT "RemUnit_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "RemProperty"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RemUnit" ADD CONSTRAINT "RemUnit_buildingId_fkey" FOREIGN KEY ("buildingId") REFERENCES "RemBuilding"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "RemOwnership" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "ownerName" TEXT NOT NULL,
    "ownerType" TEXT NOT NULL DEFAULT 'individual',
    "sharePercent" DOUBLE PRECISION NOT NULL DEFAULT 100,
    "nationalIdOrCr" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "bankAccount" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "RemOwnership_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "RemOwnership_companyId_propertyId_idx" ON "RemOwnership"("companyId", "propertyId");
ALTER TABLE "RemOwnership" ADD CONSTRAINT "RemOwnership_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RemOwnership" ADD CONSTRAINT "RemOwnership_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "RemProperty"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "RemLease" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "unitId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "tenantName" TEXT NOT NULL,
    "tenantCustomerId" TEXT,
    "tenantPhone" TEXT,
    "tenantEmail" TEXT,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "startDate" TIMESTAMP(3) NOT NULL,
    "endDate" TIMESTAMP(3) NOT NULL,
    "annualRent" DECIMAL(14,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'SAR',
    "paymentFrequency" TEXT NOT NULL DEFAULT 'monthly',
    "depositAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "terms" TEXT,
    "activatedAt" TIMESTAMP(3),
    "terminatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "RemLease_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "RemLease_companyId_code_key" ON "RemLease"("companyId", "code");
CREATE INDEX "RemLease_companyId_unitId_status_idx" ON "RemLease"("companyId", "unitId", "status");
ALTER TABLE "RemLease" ADD CONSTRAINT "RemLease_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RemLease" ADD CONSTRAINT "RemLease_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "RemProperty"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RemLease" ADD CONSTRAINT "RemLease_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "RemUnit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "RemInstallment" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "leaseId" TEXT NOT NULL,
    "sequenceNo" INTEGER NOT NULL,
    "dueDate" TIMESTAMP(3) NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "paidAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "RemInstallment_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "RemInstallment_leaseId_sequenceNo_key" ON "RemInstallment"("leaseId", "sequenceNo");
CREATE INDEX "RemInstallment_companyId_leaseId_status_idx" ON "RemInstallment"("companyId", "leaseId", "status");
ALTER TABLE "RemInstallment" ADD CONSTRAINT "RemInstallment_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RemInstallment" ADD CONSTRAINT "RemInstallment_leaseId_fkey" FOREIGN KEY ("leaseId") REFERENCES "RemLease"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "RemPayment" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "leaseId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "method" TEXT NOT NULL DEFAULT 'bank_transfer',
    "reference" TEXT,
    "paidAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "allocations" JSONB NOT NULL DEFAULT '[]',
    "status" TEXT NOT NULL DEFAULT 'posted',
    "idempotencyKey" TEXT,
    "recordedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RemPayment_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "RemPayment_companyId_code_key" ON "RemPayment"("companyId", "code");
CREATE UNIQUE INDEX "RemPayment_companyId_idempotencyKey_key" ON "RemPayment"("companyId", "idempotencyKey");
CREATE INDEX "RemPayment_companyId_leaseId_idx" ON "RemPayment"("companyId", "leaseId");
ALTER TABLE "RemPayment" ADD CONSTRAINT "RemPayment_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RemPayment" ADD CONSTRAINT "RemPayment_leaseId_fkey" FOREIGN KEY ("leaseId") REFERENCES "RemLease"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "RemDeposit" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "leaseId" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "heldAmount" DECIMAL(14,2) NOT NULL,
    "deductions" JSONB NOT NULL DEFAULT '[]',
    "status" TEXT NOT NULL DEFAULT 'held',
    "refundedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "RemDeposit_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "RemDeposit_companyId_leaseId_idx" ON "RemDeposit"("companyId", "leaseId");
ALTER TABLE "RemDeposit" ADD CONSTRAINT "RemDeposit_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RemDeposit" ADD CONSTRAINT "RemDeposit_leaseId_fkey" FOREIGN KEY ("leaseId") REFERENCES "RemLease"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "RemExpense" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "unitId" TEXT,
    "category" TEXT NOT NULL DEFAULT 'maintenance',
    "description" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'SAR',
    "expenseDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "approvedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "RemExpense_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "RemExpense_companyId_propertyId_status_idx" ON "RemExpense"("companyId", "propertyId", "status");
ALTER TABLE "RemExpense" ADD CONSTRAINT "RemExpense_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RemExpense" ADD CONSTRAINT "RemExpense_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "RemProperty"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "RemInspection" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "unitId" TEXT NOT NULL,
    "leaseId" TEXT,
    "inspectionType" TEXT NOT NULL DEFAULT 'move_in',
    "inspectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "inspectorId" TEXT,
    "checklist" JSONB NOT NULL DEFAULT '[]',
    "meterReadings" JSONB NOT NULL DEFAULT '[]',
    "issues" JSONB NOT NULL DEFAULT '[]',
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "RemInspection_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "RemInspection_companyId_unitId_idx" ON "RemInspection"("companyId", "unitId");
ALTER TABLE "RemInspection" ADD CONSTRAINT "RemInspection_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RemInspection" ADD CONSTRAINT "RemInspection_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "RemProperty"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RemInspection" ADD CONSTRAINT "RemInspection_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "RemUnit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "FmFacility" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'building',
    "location" TEXT,
    "area" DOUBLE PRECISION,
    "status" TEXT NOT NULL DEFAULT 'operational',
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "FmFacility_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "FmFacility_companyId_status_idx" ON "FmFacility"("companyId", "status");
ALTER TABLE "FmFacility" ADD CONSTRAINT "FmFacility_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "FmAsset" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "tag" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'other',
    "facilityId" TEXT,
    "location" TEXT,
    "condition" TEXT NOT NULL DEFAULT 'good',
    "lifecycle" TEXT NOT NULL DEFAULT 'active',
    "purchaseDate" TIMESTAMP(3),
    "purchaseCost" DECIMAL(14,2),
    "currency" TEXT NOT NULL DEFAULT 'SAR',
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "FmAsset_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "FmAsset_companyId_tag_key" ON "FmAsset"("companyId", "tag");
CREATE INDEX "FmAsset_companyId_facilityId_idx" ON "FmAsset"("companyId", "facilityId");
ALTER TABLE "FmAsset" ADD CONSTRAINT "FmAsset_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FmAsset" ADD CONSTRAINT "FmAsset_facilityId_fkey" FOREIGN KEY ("facilityId") REFERENCES "FmFacility"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "FmVendor" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "specialty" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "notes" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "FmVendor_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "FmVendor_companyId_active_idx" ON "FmVendor"("companyId", "active");
ALTER TABLE "FmVendor" ADD CONSTRAINT "FmVendor_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "FmPmSchedule" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "assetId" TEXT,
    "facilityId" TEXT,
    "intervalDays" INTEGER NOT NULL DEFAULT 30,
    "lastDoneDate" TIMESTAMP(3),
    "nextDueDate" TIMESTAMP(3) NOT NULL,
    "assigneeId" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "FmPmSchedule_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "FmPmSchedule_companyId_nextDueDate_active_idx" ON "FmPmSchedule"("companyId", "nextDueDate", "active");
ALTER TABLE "FmPmSchedule" ADD CONSTRAINT "FmPmSchedule_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FmPmSchedule" ADD CONSTRAINT "FmPmSchedule_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "FmAsset"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "FmPmSchedule" ADD CONSTRAINT "FmPmSchedule_facilityId_fkey" FOREIGN KEY ("facilityId") REFERENCES "FmFacility"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "FmWorkOrder" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "facilityId" TEXT,
    "assetId" TEXT,
    "vendorId" TEXT,
    "assigneeId" TEXT,
    "scheduleId" TEXT,
    "priority" TEXT NOT NULL DEFAULT 'medium',
    "status" TEXT NOT NULL DEFAULT 'requested',
    "dueDate" TIMESTAMP(3),
    "requestedBy" TEXT NOT NULL,
    "partsCost" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "laborCost" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "currency" TEXT NOT NULL DEFAULT 'SAR',
    "completionNote" TEXT,
    "completedAt" TIMESTAMP(3),
    "statusHistory" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "FmWorkOrder_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "FmWorkOrder_companyId_code_key" ON "FmWorkOrder"("companyId", "code");
CREATE INDEX "FmWorkOrder_companyId_status_priority_idx" ON "FmWorkOrder"("companyId", "status", "priority");
ALTER TABLE "FmWorkOrder" ADD CONSTRAINT "FmWorkOrder_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FmWorkOrder" ADD CONSTRAINT "FmWorkOrder_facilityId_fkey" FOREIGN KEY ("facilityId") REFERENCES "FmFacility"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "FmWorkOrder" ADD CONSTRAINT "FmWorkOrder_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "FmAsset"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "FmWorkOrder" ADD CONSTRAINT "FmWorkOrder_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "FmVendor"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "FmWorkOrder" ADD CONSTRAINT "FmWorkOrder_scheduleId_fkey" FOREIGN KEY ("scheduleId") REFERENCES "FmPmSchedule"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "MktCampaign" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "objective" TEXT,
    "clientId" TEXT NOT NULL,
    "contractId" TEXT,
    "channels" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "ownerUserId" TEXT,
    "startDate" TIMESTAMP(3),
    "endDate" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'draft',
    "budgetAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "currency" TEXT NOT NULL DEFAULT 'SAR',
    "budgetRevisions" JSONB NOT NULL DEFAULT '[]',
    "statusHistory" JSONB NOT NULL DEFAULT '[]',
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "MktCampaign_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MktCampaign_companyId_code_key" ON "MktCampaign"("companyId", "code");
CREATE INDEX "MktCampaign_companyId_status_idx" ON "MktCampaign"("companyId", "status");
ALTER TABLE "MktCampaign" ADD CONSTRAINT "MktCampaign_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "MktExpense" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'media_spend',
    "description" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'SAR',
    "expenseDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" TEXT NOT NULL DEFAULT 'recorded',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "MktExpense_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "MktExpense_companyId_campaignId_idx" ON "MktExpense"("companyId", "campaignId");
ALTER TABLE "MktExpense" ADD CONSTRAINT "MktExpense_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MktExpense" ADD CONSTRAINT "MktExpense_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "MktCampaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "MktDeliverable" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "channel" TEXT NOT NULL DEFAULT 'social',
    "status" TEXT NOT NULL DEFAULT 'pending',
    "dueDate" TIMESTAMP(3),
    "assigneeId" TEXT,
    "url" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "MktDeliverable_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "MktDeliverable_companyId_campaignId_status_idx" ON "MktDeliverable"("companyId", "campaignId", "status");
ALTER TABLE "MktDeliverable" ADD CONSTRAINT "MktDeliverable_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MktDeliverable" ADD CONSTRAINT "MktDeliverable_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "MktCampaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "AutomationEvent" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "eventKey" TEXT NOT NULL,
    "ruleId" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "firedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "outcome" TEXT NOT NULL DEFAULT 'notified',
    "notifiedCount" INTEGER NOT NULL DEFAULT 0,
    "errorMessage" TEXT,
    CONSTRAINT "AutomationEvent_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AutomationEvent_companyId_eventKey_key" ON "AutomationEvent"("companyId", "eventKey");
CREATE INDEX "AutomationEvent_companyId_ruleId_firedAt_idx" ON "AutomationEvent"("companyId", "ruleId", "firedAt");
ALTER TABLE "AutomationEvent" ADD CONSTRAINT "AutomationEvent_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "CustomModuleDefinition" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "activity" TEXT NOT NULL DEFAULT 'CUSTOM',
    "nameEn" TEXT NOT NULL,
    "nameAr" TEXT NOT NULL,
    "fields" JSONB NOT NULL DEFAULT '[]',
    "stages" JSONB NOT NULL DEFAULT '[]',
    "roleGrants" JSONB NOT NULL DEFAULT '{}',
    "listConfig" JSONB NOT NULL DEFAULT '{}',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CustomModuleDefinition_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CustomModuleDefinition_companyId_key_key" ON "CustomModuleDefinition"("companyId", "key");
CREATE INDEX "CustomModuleDefinition_companyId_active_idx" ON "CustomModuleDefinition"("companyId", "active");
ALTER TABLE "CustomModuleDefinition" ADD CONSTRAINT "CustomModuleDefinition_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "CustomModuleRecord" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "moduleKey" TEXT NOT NULL,
    "stage" TEXT NOT NULL DEFAULT 'draft',
    "data" JSONB NOT NULL DEFAULT '{}',
    "createdBy" TEXT NOT NULL,
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CustomModuleRecord_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CustomModuleRecord_companyId_moduleKey_archived_idx" ON "CustomModuleRecord"("companyId", "moduleKey", "archived");
ALTER TABLE "CustomModuleRecord" ADD CONSTRAINT "CustomModuleRecord_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
