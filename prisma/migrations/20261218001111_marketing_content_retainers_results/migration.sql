-- CreateTable
CREATE TABLE "MktContentItem" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "titleAr" TEXT,
    "clientId" TEXT,
    "campaignId" TEXT,
    "projectId" TEXT,
    "kind" TEXT NOT NULL DEFAULT 'post',
    "channel" TEXT NOT NULL DEFAULT 'instagram',
    "status" TEXT NOT NULL DEFAULT 'idea',
    "brief" TEXT,
    "assigneeId" TEXT,
    "dueAt" TIMESTAMP(3),
    "scheduledAt" TIMESTAMP(3),
    "publishedAt" TIMESTAMP(3),
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MktContentItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MktContentVersion" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "contentItemId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "body" TEXT,
    "mediaUrls" JSONB NOT NULL DEFAULT '[]',
    "notes" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MktContentVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MktApproval" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "contentItemId" TEXT NOT NULL,
    "versionId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "requestedById" TEXT,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "dueAt" TIMESTAMP(3),
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MktApproval_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MktApprovalComment" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "approvalId" TEXT NOT NULL,
    "authorId" TEXT,
    "authorName" TEXT,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MktApprovalComment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MktTimeEntry" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "projectId" TEXT,
    "taskId" TEXT,
    "contentItemId" TEXT,
    "userId" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3),
    "minutes" INTEGER NOT NULL DEFAULT 0,
    "billable" BOOLEAN NOT NULL DEFAULT true,
    "hourlyRate" DECIMAL(12,2),
    "currency" TEXT NOT NULL DEFAULT 'SAR',
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MktTimeEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MktRetainer" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "contractId" TEXT,
    "monthlyAmount" DECIMAL(14,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'SAR',
    "billingDay" INTEGER NOT NULL DEFAULT 1,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'active',
    "autoInvoice" BOOLEAN NOT NULL DEFAULT true,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MktRetainer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MktRetainerRun" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "retainerId" TEXT NOT NULL,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'SAR',
    "status" TEXT NOT NULL DEFAULT 'pending',
    "invoiceId" TEXT,
    "generatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MktRetainerRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MktCampaignResult" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
    "metric" TEXT NOT NULL,
    "value" DECIMAL(16,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'SAR',
    "source" TEXT NOT NULL DEFAULT 'manual',
    "notes" TEXT,
    "recordedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MktCampaignResult_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MktContentItem_companyId_status_dueAt_idx" ON "MktContentItem"("companyId", "status", "dueAt");

-- CreateIndex
CREATE INDEX "MktContentItem_companyId_campaignId_idx" ON "MktContentItem"("companyId", "campaignId");

-- CreateIndex
CREATE UNIQUE INDEX "MktContentItem_companyId_code_key" ON "MktContentItem"("companyId", "code");

-- CreateIndex
CREATE INDEX "MktContentVersion_companyId_contentItemId_idx" ON "MktContentVersion"("companyId", "contentItemId");

-- CreateIndex
CREATE UNIQUE INDEX "MktContentVersion_contentItemId_version_key" ON "MktContentVersion"("contentItemId", "version");

-- CreateIndex
CREATE INDEX "MktApproval_companyId_status_dueAt_idx" ON "MktApproval"("companyId", "status", "dueAt");

-- CreateIndex
CREATE INDEX "MktApproval_companyId_contentItemId_idx" ON "MktApproval"("companyId", "contentItemId");

-- CreateIndex
CREATE INDEX "MktApprovalComment_companyId_approvalId_idx" ON "MktApprovalComment"("companyId", "approvalId");

-- CreateIndex
CREATE INDEX "MktTimeEntry_companyId_userId_startedAt_idx" ON "MktTimeEntry"("companyId", "userId", "startedAt");

-- CreateIndex
CREATE INDEX "MktTimeEntry_companyId_projectId_idx" ON "MktTimeEntry"("companyId", "projectId");

-- CreateIndex
CREATE INDEX "MktRetainer_companyId_status_clientId_idx" ON "MktRetainer"("companyId", "status", "clientId");

-- CreateIndex
CREATE UNIQUE INDEX "MktRetainer_companyId_code_key" ON "MktRetainer"("companyId", "code");

-- CreateIndex
CREATE INDEX "MktRetainerRun_companyId_status_idx" ON "MktRetainerRun"("companyId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "MktRetainerRun_retainerId_periodStart_key" ON "MktRetainerRun"("retainerId", "periodStart");

-- CreateIndex
CREATE INDEX "MktCampaignResult_companyId_campaignId_periodStart_idx" ON "MktCampaignResult"("companyId", "campaignId", "periodStart");

-- CreateIndex
CREATE UNIQUE INDEX "MktCampaignResult_campaignId_metric_periodStart_key" ON "MktCampaignResult"("campaignId", "metric", "periodStart");

-- AddForeignKey
ALTER TABLE "MktContentItem" ADD CONSTRAINT "MktContentItem_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MktContentVersion" ADD CONSTRAINT "MktContentVersion_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MktContentVersion" ADD CONSTRAINT "MktContentVersion_contentItemId_fkey" FOREIGN KEY ("contentItemId") REFERENCES "MktContentItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MktApproval" ADD CONSTRAINT "MktApproval_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MktApproval" ADD CONSTRAINT "MktApproval_contentItemId_fkey" FOREIGN KEY ("contentItemId") REFERENCES "MktContentItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MktApprovalComment" ADD CONSTRAINT "MktApprovalComment_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MktApprovalComment" ADD CONSTRAINT "MktApprovalComment_approvalId_fkey" FOREIGN KEY ("approvalId") REFERENCES "MktApproval"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MktTimeEntry" ADD CONSTRAINT "MktTimeEntry_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MktTimeEntry" ADD CONSTRAINT "MktTimeEntry_contentItemId_fkey" FOREIGN KEY ("contentItemId") REFERENCES "MktContentItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MktRetainer" ADD CONSTRAINT "MktRetainer_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MktRetainerRun" ADD CONSTRAINT "MktRetainerRun_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MktRetainerRun" ADD CONSTRAINT "MktRetainerRun_retainerId_fkey" FOREIGN KEY ("retainerId") REFERENCES "MktRetainer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MktCampaignResult" ADD CONSTRAINT "MktCampaignResult_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MktCampaignResult" ADD CONSTRAINT "MktCampaignResult_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "MktCampaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;
