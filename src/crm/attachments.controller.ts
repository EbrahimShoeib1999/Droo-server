import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import type { Response } from "express";
import { IsString, IsOptional, IsNumber } from "class-validator";
import { AttachmentsService } from "./attachments.service.js";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "../auth/guards/permissions.guard.js";
import { EntitlementGuard } from "../entitlements/entitlement.guard.js";
import { RequireModule } from "../entitlements/require-module.decorator.js";
import { RequirePermission } from "../auth/decorators/require-permission.decorator.js";
import { CurrentUser } from "../auth/decorators/current-user.decorator.js";
import { ResponseMessage } from "../common/decorators/response-message.decorator.js";

export class CreateAttachmentBody {
  @IsString()
  entityType!: string;

  @IsString()
  entityId!: string;

  @IsString()
  fileName!: string;

  @IsString()
  fileUrl!: string;

  @IsOptional()
  @IsString()
  mimeType?: string;

  @IsOptional()
  @IsNumber()
  sizeBytes?: number;

  @IsOptional()
  @IsString()
  storageKey?: string;

  @IsOptional()
  @IsString()
  uploadedBy?: string;
}

export class UpdateAttachmentBody {
  @IsOptional()
  @IsString()
  fileName?: string;

  @IsOptional()
  @IsString()
  mimeType?: string;

  @IsOptional()
  @IsNumber()
  sizeBytes?: number;

}

export class UploadAttachmentBody {
  @IsString()
  entityType!: string;

  @IsString()
  entityId!: string;
}

@Controller("crm/attachments")
@UseGuards(JwtAuthGuard, EntitlementGuard, PermissionsGuard)
@RequireModule("crm")
export class AttachmentsController {
  constructor(private readonly attachmentsService: AttachmentsService) {}

  private getUserId(user: { id?: string; sub?: string }): string {
    const userId = user.id || user.sub;
    if (!userId) {
      throw new ForbiddenException("Authenticated user identity is required");
    }
    return userId;
  }

  @Get()
  @RequirePermission("crm.view")
  @ResponseMessage("Attachments fetched successfully")
  async findAll(
    @CurrentUser() user: { companyId: string; id?: string; sub?: string },
    @Query("entityType") entityType?: string,
    @Query("entityId") entityId?: string,
    @Query("uploadedBy") uploadedBy?: string
  ) {
    return this.attachmentsService.findAll(user.companyId, this.getUserId(user), {
      entityType,
      entityId,
      uploadedBy,
    });
  }

  @Post("upload")
  @RequirePermission("crm.manage_contacts")
  @UseInterceptors(
    FileInterceptor("file", {
      limits: { fileSize: 10 * 1024 * 1024 },
    })
  )
  @ResponseMessage("Attachment uploaded successfully")
  async upload(
    @CurrentUser() user: { companyId: string; sub?: string; id?: string },
    @Body() body: UploadAttachmentBody,
    @UploadedFile() file: Express.Multer.File
  ) {
    const userId = this.getUserId(user);
    return this.attachmentsService.uploadAttachment(
      user.companyId,
      userId,
      body.entityType,
      body.entityId,
      file
    );
  }

  @Get(":id/content")
  @RequirePermission("crm.view")
  async getContent(
    @CurrentUser() user: { companyId: string; id?: string; sub?: string },
    @Param("id") id: string,
    @Res() res: Response
  ) {
    const content = await this.attachmentsService.getAttachmentContent(
      user.companyId,
      this.getUserId(user),
      id
    );

    res.set({
      "Content-Type": content.mimeType,
      "Content-Length": content.sizeBytes,
      "Content-Disposition": `inline; filename="${encodeURIComponent(content.fileName)}"`,
      "Cache-Control": "private, max-age=3600",
    });

    if (content.type === "stream" && content.stream) {
      content.stream.pipe(res);
    } else if (content.type === "buffer" && content.buffer) {
      res.end(content.buffer);
    } else {
      res.status(404).end();
    }
  }

  @Get(":id")
  @RequirePermission("crm.view")
  @ResponseMessage("Attachment fetched successfully")
  async findById(
    @CurrentUser() user: { companyId: string; id?: string; sub?: string },
    @Param("id") id: string
  ) {
    return this.attachmentsService.findById(user.companyId, this.getUserId(user), id);
  }

  @Post()
  @RequirePermission("crm.manage_contacts")
  @ResponseMessage("Attachment created successfully")
  async create(
    @CurrentUser() user: { companyId: string; sub?: string; id?: string },
    @Body() body: CreateAttachmentBody
  ) {
    const userId = this.getUserId(user);
    return this.attachmentsService.create(user.companyId, userId, body);
  }

  @Put(":id")
  @RequirePermission("crm.manage_contacts")
  @ResponseMessage("Attachment updated successfully")
  async update(
    @CurrentUser() user: { companyId: string; id?: string; sub?: string },
    @Param("id") id: string,
    @Body() body: UpdateAttachmentBody
  ) {
    return this.attachmentsService.update(user.companyId, this.getUserId(user), id, body);
  }

  @Patch(":id")
  @RequirePermission("crm.manage_contacts")
  @ResponseMessage("Attachment updated successfully")
  async patch(
    @CurrentUser() user: { companyId: string; id?: string; sub?: string },
    @Param("id") id: string,
    @Body() body: UpdateAttachmentBody
  ) {
    return this.attachmentsService.update(user.companyId, this.getUserId(user), id, body);
  }

  @Delete(":id")
  @RequirePermission("crm.delete")
  @ResponseMessage("Attachment deleted successfully")
  async remove(
    @CurrentUser() user: { companyId: string; id?: string; sub?: string },
    @Param("id") id: string
  ) {
    await this.attachmentsService.remove(user.companyId, this.getUserId(user), id);
    return { success: true };
  }
}
