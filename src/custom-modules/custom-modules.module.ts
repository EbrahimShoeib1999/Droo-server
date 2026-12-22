import { Module } from "@nestjs/common";
import { AuditModule } from "../audit/audit.module.js";
import { EntitlementsModule } from "../entitlements/entitlements.module.js";
import { CustomModulesController } from "./custom-modules.controller.js";
import { CustomModulesService } from "./custom-modules.service.js";

@Module({
  imports: [AuditModule, EntitlementsModule],
  controllers: [CustomModulesController],
  providers: [CustomModulesService],
  exports: [CustomModulesService],
})
export class CustomModulesModule {}
