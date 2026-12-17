import { Module } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { StorageModule } from "../storage/storage.module.js";
import { AuditModule } from "../audit/audit.module.js";
import { EntitlementsModule } from "../entitlements/entitlements.module.js";
import { TasksController } from "./tasks.controller.js";
import { TasksService } from "./tasks.service.js";
import { TaskValidationService } from "./tasks-validator.service.js";
import { CommentsController } from "./comments.controller.js";
import { SprintsController } from "./sprints.controller.js";
import { TaskAttachmentsController } from "./task-attachments.controller.js";
import { TasksCompatController } from "./tasks-compat.controller.js";

@Module({
  imports: [StorageModule, AuditModule, EntitlementsModule],
  controllers: [
    TasksCompatController,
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
