import {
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
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { PrismaService } from "../common/prisma.service.js";
import { StorageService } from "../storage/storage.service.js";
import { AuditService } from "../audit/audit.service.js";
import { validateUploadedFile } from "../crm/utils/file-validation.js";

const MAX_PROJECT_FILE_SIZE = 10 * 1024 * 1024; // 10 MB

@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("projects")
@Controller("projects")
export class ProjectAttachmentsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
  ) {}

  @Post(":projectId/attachments")
  @RequirePermission("projects.manage")
  @UseInterceptors(
    FileInterceptor("file", { limits: { fileSize: MAX_PROJECT_FILE_SIZE } }),
  )
  async upload(
    @CurrentUser() user: any,
    @Param("projectId") projectId: string,
    @UploadedFile() file: Express.Multer.File,
  ) {
    if (!file) throw new BadRequestException("No file provided");

    const project = await this.prisma.project.findFirst({
      where: { id: projectId, companyId: user.companyId, deletedAt: null },
    });
    if (!project) throw new NotFoundException("Project not found");

    const validation = validateUploadedFile(file);
    if (!validation.valid) throw new BadRequestException(validation.error);

    const storageKey = this.storage.generateKey(
      user.companyId,
      "projects",
      projectId,
      file.originalname,
    );
    await this.storage.saveFile(storageKey, file.buffer, file.mimetype);

    const attachment = await this.prisma.projectAttachment.create({
      data: {
        companyId: user.companyId,
        projectId,
        storageKey,
        fileName: file.originalname,
        fileSize: file.size,
        mimeType: file.mimetype,
        uploadedById: user.id,
      },
    });

    await this.audit.record(user.companyId, user.id, {
      action: "PROJECT_ATTACHMENT_ADDED",
      resourceType: "ProjectAttachment",
      resourceId: attachment.id,
      after: { fileName: file.originalname, projectId },
    });

    return {
      id: attachment.id,
      projectId: attachment.projectId,
      fileName: attachment.fileName,
      fileSize: attachment.fileSize,
      mimeType: attachment.mimeType,
      url: `/api/projects/attachments/${attachment.id}/download`,
      createdAt: attachment.createdAt.toISOString(),
    };
  }

  @Get("attachments/:id/download")
  @RequirePermission("projects.view")
  async download(
    @CurrentUser() user: any,
    @Param("id") id: string,
    @Res() res: Response,
  ) {
    const attachment = await this.prisma.projectAttachment.findFirst({
      where: { id, companyId: user.companyId },
    });
    if (!attachment) throw new NotFoundException("Attachment not found");

    const exists = await this.storage.fileExists(attachment.storageKey);
    if (!exists) throw new NotFoundException("File binary not found on storage");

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
  @RequirePermission("projects.manage")
  async remove(@CurrentUser() user: any, @Param("id") id: string) {
    const attachment = await this.prisma.projectAttachment.findFirst({
      where: { id, companyId: user.companyId },
    });
    if (!attachment) throw new NotFoundException("Attachment not found");

    await this.storage.deleteFile(attachment.storageKey);
    await this.prisma.projectAttachment.delete({ where: { id } });
    await this.audit.record(user.companyId, user.id, {
      action: "PROJECT_ATTACHMENT_REMOVED",
      resourceType: "ProjectAttachment",
      resourceId: id,
    });
    return { success: true };
  }
}