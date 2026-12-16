import { Module } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { AuditModule } from "../audit/audit.module.js";
import { PayrollController } from "./payroll.controller.js";
import { PayrollService } from "./payroll.service.js";

@Module({
  imports: [AuditModule],
  controllers: [PayrollController],
  providers: [PayrollService, PrismaService],
  exports: [PayrollService],
})
export class PayrollModule {}
