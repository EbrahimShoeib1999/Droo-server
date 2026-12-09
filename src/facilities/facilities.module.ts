import { Module } from "@nestjs/common";
import { AuditModule } from "../audit/audit.module.js";
import { PrismaService } from "../common/prisma.service.js";
import { FacilitiesController } from "./facilities.controller.js";
import { FacilitiesService } from "./facilities.service.js";

@Module({
  imports: [AuditModule],
  controllers: [FacilitiesController],
  providers: [FacilitiesService, PrismaService],
  exports: [FacilitiesService],
})
export class FacilitiesModule {}
