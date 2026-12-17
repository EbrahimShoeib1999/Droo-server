import { Module } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { EntitlementsModule } from "../entitlements/entitlements.module.js";
import { NotificationsModule } from "../notifications/notifications.module.js";
import { AuditModule } from "../audit/audit.module.js";
import { InvoicesController } from "./invoices.controller.js";
import { InvoicesService } from "./invoices.service.js";
import { InvoicePaymentsController } from "./invoice-payments.controller.js";
import { InvoicePaymentsService } from "./invoice-payments.service.js";
import { AccountsController } from "./accounts.controller.js";
import { AccountsService } from "./accounts.service.js";
import { JournalsController } from "./journals.controller.js";
import { JournalsService, JournalEntriesService } from "./journals.service.js";
import { BillsController } from "./bills.controller.js";
import { BillsService } from "./bills.service.js";
import { PaymentsController } from "./payments.controller.js";
import { PaymentsService } from "./payments.service.js";
import { CreditNotesController } from "./credit-notes.controller.js";
import { CreditNotesService } from "./credit-notes.service.js";
import { VouchersController } from "./vouchers.controller.js";
import { VouchersService } from "./vouchers.service.js";
import { ProductsController } from "./products.controller.js";
import { ProductsService } from "./products.service.js";
import { TaxRatesController } from "./tax-rates.controller.js";
import { TaxRatesService } from "./tax-rates.service.js";
import { CostCentersController } from "./cost-centers.controller.js";
import { CostCentersService } from "./cost-centers.service.js";
import { BankAccountsController } from "./bank-accounts.controller.js";
import { BankAccountsService } from "./bank-accounts.service.js";
import { BankReconciliationController } from "./bank-reconciliation.controller.js";
import { BankReconciliationService } from "./bank-reconciliation.service.js";
import { FixedAssetsController } from "./fixed-assets.controller.js";
import { FixedAssetsService } from "./fixed-assets.service.js";
import { ZakatController } from "./zakat.controller.js";
import { ZakatService } from "./zakat.service.js";
import { DocumentAccountingController } from "./document-accounting.controller.js";
import { DocumentAccountingService } from "./document-accounting.service.js";
import { FinancialReportsController } from "./financial-reports.controller.js";
import { FinancialReportsService } from "./financial-reports.service.js";
import { FiscalPeriodsController } from "./fiscal-periods.controller.js";
import { FiscalPeriodsService, BillingSettingsService, DocumentSequencesService } from "./fiscal-periods.service.js";
import { AccountingEngineService } from "./accounting-engine.service.js";
import { FinanceCompatController } from "./finance-compat.controller.js";
import { VendorsController } from "./vendors.controller.js";
import { VendorsService } from "./vendors.service.js";

@Module({
  imports: [EntitlementsModule, AuditModule, NotificationsModule],
  controllers: [
    FinanceCompatController,
    VendorsController,
    InvoicesController,
    InvoicePaymentsController,
    AccountsController,
    JournalsController,
    BillsController,
    PaymentsController,
    CreditNotesController,
    VouchersController,
    ProductsController,
    TaxRatesController,
    CostCentersController,
    BankAccountsController,
    BankReconciliationController,
    FixedAssetsController,
    ZakatController,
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
    BillsService,
    PaymentsService,
    CreditNotesService,
    VouchersService,
    ProductsService,
    TaxRatesService,
    CostCentersService,
    BankAccountsService,
    BankReconciliationService,
    FixedAssetsService,
    ZakatService,
    DocumentAccountingService,
    VendorsService,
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
    BillsService,
    PaymentsService,
    CreditNotesService,
    VouchersService,
    ProductsService,
    TaxRatesService,
    CostCentersService,
    BankAccountsService,
    BankReconciliationService,
    FixedAssetsService,
    ZakatService,
    DocumentAccountingService,
    FinancialReportsService,
    FiscalPeriodsService,
    BillingSettingsService,
    DocumentSequencesService,
    AccountingEngineService,
  ],
})
export class FinanceModule {}