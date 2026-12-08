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
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { StorageService } from "./storage.service.js";
import { Readable } from "node:stream";

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

@Controller("storage")
@UseGuards(JwtAuthGuard)
export class StorageController {
  constructor(private readonly storage: StorageService) {}

  @Post("upload")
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

    const key = this.storage.generateKey(
      user.companyId,
      entityType || "general",
      entityId || "unscoped",
      file.originalname,
    );
    await this.storage.saveFile(key, file.buffer, file.mimetype);

    return {
      key,
      url: `/api/v1/storage/download?path=${encodeURIComponent(key)}`,
      sizeBytes: file.size,
      mimeType: file.mimetype,
      name: file.originalname,
    };
  }

  @Get("download")
  async download(
    @CurrentUser() user: any,
    @Query("path") key: string,
  ) {
    if (!key) throw new BadRequestException("Storage path is required");
    if (!key.includes(`/crm/${user.companyId}/`) && !key.includes(`/${user.companyId}/`)) {
      throw new ForbiddenException("File is outside the authenticated company");
    }
    const buffer = await this.storage.getFileBuffer(key);
    return new StreamableFile(Readable.from(buffer));
  }

  @Delete("download")
  async remove(
    @CurrentUser() user: any,
    @Query("path") key: string,
  ) {
    if (!key) throw new BadRequestException("Storage path is required");
    if (!key.includes(`/crm/${user.companyId}/`) && !key.includes(`/${user.companyId}/`)) {
      throw new ForbiddenException("File is outside the authenticated company");
    }
    await this.storage.deleteFile(key);
    return { deleted: true };
  }
}
