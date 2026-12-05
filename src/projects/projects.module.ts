import { Module } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { StorageModule } from "../storage/storage.module.js";
import { AuditModule } from "../audit/audit.module.js";
import { EntitlementsModule } from "../entitlements/entitlements.module.js";
import { ProjectsController } from "./projects.controller.js";
import { ProjectAttachmentsController } from "./project-attachments.controller.js";
import { ProjectsService } from "./projects.service.js";

@Module({
  imports: [StorageModule, AuditModule, EntitlementsModule],
  controllers: [ProjectsController, ProjectAttachmentsController],
  providers: [ProjectsService, PrismaService],
  exports: [ProjectsService],
})
export class ProjectsModule {}