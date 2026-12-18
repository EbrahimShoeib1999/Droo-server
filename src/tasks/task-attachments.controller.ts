import { ForbiddenException,
  BadRequestException,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  Post,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import type { Response } from "express";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { PrismaService } from "../common/prisma.service.js";
import { StorageService } from "../storage/storage.service.js";
import { validateUploadedFile } from "../crm/utils/file-validation.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";

const MAX_TASK_FILE_SIZE = 10 * 1024 * 1024; // 10 MB

@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("tasks")
@Controller("tasks")
export class TaskAttachmentsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService
  ) {}

  @Post(":taskId/attachments")
  @RequirePermission("tasks.edit")
  @UseInterceptors(
    FileInterceptor("file", {
      limits: { fileSize: MAX_TASK_FILE_SIZE },
    })
  )
  async uploadAttachment(
    @CurrentUser() user: any,
    @Param("taskId") taskId: string,
    @UploadedFile() file: Express.Multer.File
  ) {
    if (!file) {
      throw new BadRequestException("No file provided");
    }

    const task = await this.prisma.departmentTask.findFirst({
      where: { id: taskId, companyId: user.companyId, deletedAt: null },
    });
    if (!task) {
      throw new NotFoundException("Task not found");
    }

    const validation = validateUploadedFile(file);
    if (!validation.valid) {
      throw new BadRequestException(validation.error);
    }

    const storageKey = this.storage.generateKey(
      user.companyId,
      "tasks",
      taskId,
      file.originalname
    );

    await this.storage.saveFile(storageKey, file.buffer, file.mimetype);

    const attachment = await this.prisma.taskAttachment.create({
      data: {
        companyId: user.companyId,
        taskId,
        storageKey,
        fileName: file.originalname,
        fileSize: file.size,
        mimeType: file.mimetype,
        uploadedById: user.id,
      },
    });

    await this.prisma.taskHistory.create({
      data: {
        companyId: user.companyId,
        taskId,
        action: "attachment_added",
        field: "attachments",
        newValue: file.originalname,
        userId: user.id,
      },
    });

    return {
      id: attachment.id,
      taskId: attachment.taskId,
      fileName: attachment.fileName,
      fileSize: attachment.fileSize,
      mimeType: attachment.mimeType,
      url: `/api/tasks/attachments/${attachment.id}/download`,
      createdAt: attachment.createdAt.toISOString(),
    };
  }

  @Get("attachments/:id/download")
  @RequirePermission("tasks.view")
  async downloadAttachment(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Res() res: Response
  ) {
    const attachment = await this.prisma.taskAttachment.findFirst({
      where: { id, companyId: user.companyId },
    });
    if (!attachment) {
      throw new NotFoundException("Attachment not found");
    }

    const exists = await this.storage.fileExists(attachment.storageKey);
    if (!exists) {
      throw new NotFoundException("File binary not found on storage");
    }

    const stream = await this.storage.getFileStream(attachment.storageKey);

    res.set({
      "Content-Type": attachment.mimeType || "application/octet-stream",
      "Content-Length": attachment.fileSize,
      "Content-Disposition": `inline; filename="${encodeURIComponent(attachment.fileName)}"`,
      "Cache-Control": "private, max-age=3600",
    });

    (stream as any).pipe(res);
  }

  @Delete("attachments/:id")
  // The uploader or an administrator may remove a file; anyone else may not.
  // A plain company.manage guard blocked the uploader from removing their own
  // file, which is the one case the screen actually offers.
  @RequirePermission("tasks.edit")
  async deleteAttachment(@CurrentUser() user: any, @Param("id") id: string) {
    const attachment = await this.prisma.taskAttachment.findFirst({
      where: { id, companyId: user.companyId },
    });
    if (!attachment) {
      throw new NotFoundException("Attachment not found");
    }

    const permissions: string[] = Array.isArray(user?.permissions) ? user.permissions : [];
    const isUploader = attachment.uploadedById === (user.userId ?? user.id);
    const isAdmin = permissions.includes("company.manage");
    if (!isUploader && !isAdmin) {
      throw new ForbiddenException({
        message: "المرفق ده مش بتاعك. اللي رفعه أو الأدمن بس يقدر يمسحه",
        code: "NOT_ATTACHMENT_OWNER",
      });
    }

    await this.storage.deleteFile(attachment.storageKey);
    await this.prisma.taskAttachment.delete({ where: { id } });

    return { success: true };
  }
}
