import { Module } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { EntitlementsModule } from "../entitlements/entitlements.module.js";
import { AuditModule } from "../audit/audit.module.js";
import { InvoicesController } from "./invoices.controller.js";
import { InvoicesService } from "./invoices.service.js";
import { InvoicePaymentsController } from "./invoice-payments.controller.js";
import { InvoicePaymentsService } from "./invoice-payments.service.js";
import { AccountsController } from "./accounts.controller.js";
import { AccountsService } from "./accounts.service.js";
import { JournalsController } from "./journals.controller.js";
import { JournalsService, JournalEntriesService } from "./journals.service.js";
import { DocumentAccountingController } from "./document-accounting.controller.js";
import { DocumentAccountingService } from "./document-accounting.service.js";
import { FinancialReportsController } from "./financial-reports.controller.js";
import { FinancialReportsService } from "./financial-reports.service.js";
import { FiscalPeriodsController } from "./fiscal-periods.controller.js";
import { FiscalPeriodsService, BillingSettingsService, DocumentSequencesService } from "./fiscal-periods.service.js";
import { AccountingEngineService } from "./accounting-engine.service.js";

@Module({
  imports: [EntitlementsModule, AuditModule],
  controllers: [
    InvoicesController,
    InvoicePaymentsController,
    AccountsController,
    JournalsController,
    DocumentAccountingController,
    FinancialReportsController,
    FiscalPeriodsController,
  ],
  providers: [
    InvoicesService,
    InvoicePaymentsService,
    AccountsService,
    JournalsService,
    JournalEntriesService,
    DocumentAccountingService,
    FinancialReportsService,
    FiscalPeriodsService,
    BillingSettingsService,
    DocumentSequencesService,
    AccountingEngineService,
    PrismaService,
  ],
  exports: [
    InvoicesService,
    InvoicePaymentsService,
    AccountsService,
    JournalsService,
    JournalEntriesService,
    DocumentAccountingService,
    FinancialReportsService,
    FiscalPeriodsService,
    BillingSettingsService,
    DocumentSequencesService,
    AccountingEngineService,
  ],
})
export class FinanceModule {}
