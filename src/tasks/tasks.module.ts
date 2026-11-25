import { Module } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service";
import { StorageModule } from "../storage/storage.module";
import { AuditModule } from "../audit/audit.module";
import { EntitlementsModule } from "../entitlements/entitlements.module";
import { TasksController } from "./tasks.controller";
import { TasksService } from "./tasks.service";
import { TaskValidationService } from "./tasks-validator.service";
import { CommentsController } from "./comments.controller";
import { SprintsController } from "./sprints.controller";
import { TaskAttachmentsController } from "./task-attachments.controller";

@Module({
  imports: [StorageModule, AuditModule, EntitlementsModule],
  controllers: [
    TasksController,
    CommentsController,
    SprintsController,
    TaskAttachmentsController,
  ],
  providers: [
    TasksService,
    TaskValidationService,
    PrismaService,
  ],
  exports: [TasksService],
})
export class TasksModule {}
