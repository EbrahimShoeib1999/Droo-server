import { Module } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service";
import { EntitlementsModule } from "../entitlements/entitlements.module";
import { InvoicesController } from "./invoices.controller";
import { InvoicesService } from "./invoices.service";

@Module({
  imports: [EntitlementsModule],
  controllers: [InvoicesController],
  providers: [InvoicesService, PrismaService],
  exports: [InvoicesService],
})
export class FinanceModule {}
