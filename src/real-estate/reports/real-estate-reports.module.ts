import { Module } from "@nestjs/common";
import { PrismaService } from "../../common/prisma.service.js";
import { EntitlementsModule } from "../../entitlements/entitlements.module.js";
import { RealEstateReportsController } from "./real-estate-reports.controller.js";
import { RealEstateReportsService } from "./real-estate-reports.service.js";

/**
 * The reports slice owns its own module so it can be registered without
 * touching the module files the other real-estate slices are editing.
 */
@Module({
  imports: [EntitlementsModule],
  controllers: [RealEstateReportsController],
  providers: [RealEstateReportsService, PrismaService],
  exports: [RealEstateReportsService],
})
export class RealEstateReportsModule {}
