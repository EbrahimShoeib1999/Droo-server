import { Module } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { EntitlementsModule } from "../entitlements/entitlements.module.js";
import { AuditModule } from "../audit/audit.module.js";
import { InvoicesController } from "./invoices.controller.js";
import { InvoicesService } from "./invoices.service.js";
import { InvoicePaymentsController } from "./invoice-payments.controller.js";
import { InvoicePaymentsService } from "./invoice-payments.service.js";

@Module({
  imports: [EntitlementsModule, AuditModule],
  controllers: [InvoicesController, InvoicePaymentsController],
  providers: [InvoicesService, InvoicePaymentsService, PrismaService],
  exports: [InvoicesService, InvoicePaymentsService],
})
export class FinanceModule {}
