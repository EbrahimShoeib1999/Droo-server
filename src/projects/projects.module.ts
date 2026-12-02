import { Module } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service";
import { StorageModule } from "../storage/storage.module";
import { AuditModule } from "../audit/audit.module";
import { EntitlementsModule } from "../entitlements/entitlements.module";
import { ProjectsController } from "./projects.controller";
import { ProjectAttachmentsController } from "./project-attachments.controller";
import { ProjectsService } from "./projects.service";

@Module({
  imports: [StorageModule, AuditModule, EntitlementsModule],
  controllers: [ProjectsController, ProjectAttachmentsController],
  providers: [ProjectsService, PrismaService],
  exports: [ProjectsService],
})
export class ProjectsModule {}