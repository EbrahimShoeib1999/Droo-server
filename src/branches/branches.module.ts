import { Module } from "@nestjs/common";
import { BranchesController } from "./branches.controller.js";
import { BranchesService } from "./branches.service.js";
import { AuditModule } from "../audit/audit.module.js";
import { EntitlementsModule } from "../entitlements/entitlements.module.js";

@Module({
  imports: [AuditModule, EntitlementsModule],
  controllers: [BranchesController],
  providers: [BranchesService],
  exports: [BranchesService],
})
export class BranchesModule {}
