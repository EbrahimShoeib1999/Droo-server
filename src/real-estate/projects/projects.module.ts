import { Module } from "@nestjs/common";
import { AuditModule } from "../../audit/audit.module.js";
import { PrismaService } from "../../common/prisma.service.js";
import { EntitlementsModule } from "../../entitlements/entitlements.module.js";
import { ProjectsController } from "./projects.controller.js";
import { ProjectsService } from "./projects.service.js";

@Module({
  imports: [AuditModule, EntitlementsModule],
  controllers: [ProjectsController],
  providers: [ProjectsService, PrismaService],
  exports: [ProjectsService],
})
export class ProjectsModule {}
