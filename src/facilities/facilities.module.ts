import { EntitlementsModule } from "../entitlements/entitlements.module.js";
import { Module } from "@nestjs/common";
import { AuditModule } from "../audit/audit.module.js";
import { FacilitiesController } from "./facilities.controller.js";
import { FacilitiesService } from "./facilities.service.js";

@Module({
  imports: [AuditModule, EntitlementsModule],
  controllers: [FacilitiesController],
  providers: [FacilitiesService],
  exports: [FacilitiesService],
})
export class FacilitiesModule {}
