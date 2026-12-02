import { Module } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service";
import { EntitlementsModule } from "../entitlements/entitlements.module";
import { InvoicesController } from "./invoices.controller";
import { InvoicesService } from "./invoices.service";
import { InvoicePaymentsController } from "./invoice-payments.controller";
import { InvoicePaymentsService } from "./invoice-payments.service";

@Module({
  imports: [EntitlementsModule],
  controllers: [InvoicesController, InvoicePaymentsController],
  providers: [InvoicesService, InvoicePaymentsService, PrismaService],
  exports: [InvoicesService, InvoicePaymentsService],
})
export class FinanceModule {}
