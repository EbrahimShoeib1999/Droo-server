import { Module } from "@nestjs/common";
import { AuditModule } from "../audit/audit.module.js";
import { PrismaService } from "../common/prisma.service.js";
import { CustomModulesController } from "./custom-modules.controller.js";
import { CustomModulesService } from "./custom-modules.service.js";

@Module({
  imports: [AuditModule],
  controllers: [CustomModulesController],
  providers: [CustomModulesService, PrismaService],
  exports: [CustomModulesService],
})
export class CustomModulesModule {}
