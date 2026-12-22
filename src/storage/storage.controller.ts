import {
  BadRequestException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Post,
  Query,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
  Body,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { StorageService } from "./storage.service.js";
import { Readable } from "node:stream";

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

@Controller("storage")
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class StorageController {
  constructor(private readonly storage: StorageService) {}

  @Post("upload")
  // Uploading into the tenant's storage is a working-member action: a read-only
  // role does not write files. company.manage would also lock out employees
  // attaching their own documents, which is real work.
  @RequirePermission("tasks.edit")
  @UseInterceptors(FileInterceptor("file"))
  async upload(
    @CurrentUser() user: any,
    @UploadedFile() file: Express.Multer.File,
    @Body("entityType") entityType?: string,
    @Body("entityId") entityId?: string,
  ) {
    if (!file) throw new BadRequestException("File is required");
    if (file.size <= 0) throw new BadRequestException("File is empty");
    if (file.size > MAX_UPLOAD_BYTES) throw new BadRequestException("File exceeds 25MB");
    if (!user.companyId) throw new ForbiddenException("Company context is required");

    // The quota is checked before a byte is written, against the bytes already
    // stored for this company, not against what a screen last showed.
    await this.storage.assertStorageAvailable(user.companyId, file.size);

    const key = this.storage.generateKey(
      user.companyId,
      entityType || "general",
      entityId || "unscoped",
      file.originalname,
    );
    await this.storage.saveFile(key, file.buffer, file.mimetype);
    await this.storage.recordStoredFile(user.companyId, key, file.size);

    return {
      key,
      url: `/api/v1/storage/download?path=${encodeURIComponent(key)}`,
      sizeBytes: file.size,
      mimeType: file.mimetype,
      name: file.originalname,
    };
  }

  @Get("download")
  @RequirePermission("tasks.view")
  async download(
    @CurrentUser() user: any,
    @Query("path") key: string,
  ) {
    if (!key) throw new BadRequestException("Storage path is required");
    const authorizedKey = await this.storage.requireTenantFile(user.companyId, key);
    const buffer = await this.storage.getFileBuffer(authorizedKey);
    return new StreamableFile(Readable.from(buffer));
  }

  @Delete("download")
  @RequirePermission("tasks.edit")
  async remove(
    @CurrentUser() user: any,
    @Query("path") key: string,
  ) {
    if (!key) throw new BadRequestException("Storage path is required");
    const authorizedKey = await this.storage.requireTenantFile(user.companyId, key);
    await this.storage.deleteFile(authorizedKey);
    await this.storage.releaseStoredFile(user.companyId, authorizedKey);
    return { deleted: true };
  }
}
