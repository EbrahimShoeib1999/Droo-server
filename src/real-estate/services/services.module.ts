import { Module } from "@nestjs/common";
import { AuditModule } from "../../audit/audit.module.js";
import { PrismaService } from "../../common/prisma.service.js";
import { EntitlementsModule } from "../../entitlements/entitlements.module.js";
import { MeterReadingsController } from "./meter-readings.controller.js";
import { MeterReadingsService } from "./meter-readings.service.js";
import { MetersController } from "./meters.controller.js";
import { MetersService } from "./meters.service.js";
import { ServiceChargesController } from "./service-charges.controller.js";
import { ServiceChargesService } from "./service-charges.service.js";

/**
 * Slice S2 — services: what a unit costs to run. Service charges raised on a property or a unit,
 * the meters attached to units, and the readings whose consumption becomes a charge.
 */
@Module({
  imports: [AuditModule, EntitlementsModule],
  controllers: [ServiceChargesController, MetersController, MeterReadingsController],
  providers: [PrismaService, ServiceChargesService, MetersService, MeterReadingsService],
  exports: [ServiceChargesService, MetersService, MeterReadingsService],
})
export class RealEstateServicesModule {}
