import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { StorageService } from "../storage/storage.service.js";
import { validateUploadedFile } from "./utils/file-validation.js";

export interface CreateAttachmentDto {
  entityType: string;
  entityId: string;
  fileName: string;
  fileUrl: string;
  mimeType?: string;
  sizeBytes?: number;
  storageKey?: string;
  uploadedBy?: string;
}

export interface UpdateAttachmentDto {
  fileName?: string;
  mimeType?: string;
  sizeBytes?: number;
}

export interface AttachmentContentResult {
  type: "stream" | "buffer";
  stream?: NodeJS.ReadableStream;
  buffer?: Buffer;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
}

function mapAttachmentToResponse(a: any) {
  return {
    id: a.id,
    entityType: a.entityType,
    entityId: a.entityId,
    fileName: a.fileName,
    fileUrl: a.fileUrl,
    mimeType: a.mimeType,
    sizeBytes: a.sizeBytes,
    uploadedBy: a.uploadedBy,
    createdAt: a.createdAt instanceof Date ? a.createdAt.toISOString() : a.createdAt,
  };
}

@Injectable()
export class AttachmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storageService: StorageService
  ) {}

  private async validateEntityBelongsToCompany(
    companyId: string,
    entityType: string,
    entityId: string
  ): Promise<void> {
    const normType = entityType.toLowerCase();
    if (normType === "contact" || normType === "customer") {
      const exists = await this.prisma.customer.findFirst({
        where: { id: entityId, companyId, deletedAt: null },
      });
      if (!exists) throw new NotFoundException(`Customer/Contact not found in company`);
    } else if (normType === "lead") {
      const exists = await this.prisma.lead.findFirst({
        where: { id: entityId, companyId, deletedAt: null },
      });
      if (!exists) throw new NotFoundException(`Lead not found in company`);
    } else if (normType === "deal") {
      const exists = await this.prisma.deal.findFirst({
        where: { id: entityId, companyId, deletedAt: null },
      });
      if (!exists) throw new NotFoundException(`Deal not found in company`);
    } else if (normType === "contract") {
      const exists = await this.prisma.crmContract.findFirst({
        where: { id: entityId, companyId, deletedAt: null },
      });
      if (!exists) throw new NotFoundException(`Contract not found in company`);
    }
  }

  private async checkAttachmentAccess(
    companyId: string,
    userId: string,
    attachmentId: string,
    requireOwnership = false
  ) {
    const attachment = await this.prisma.crmAttachment.findFirst({
      where: { id: attachmentId, companyId, deletedAt: null },
    });
    if (!attachment) {
      throw new NotFoundException(`Attachment with ID ${attachmentId} not found`);
    }

    if (requireOwnership && attachment.uploadedBy !== userId) {
      const membership = await this.prisma.companyMembership.findFirst({
        where: { companyId, userId, status: "ACTIVE" },
      });
      const isAdmin = membership?.role === "ADMIN" || membership?.role === "SUPER_ADMIN";
      if (!isAdmin) {
        throw new ForbiddenException("You do not have permission to modify this attachment");
      }
    }

    return attachment;
  }

  async findAll(
    companyId: string,
    userId: string,
    filters?: { entityType?: string; entityId?: string; uploadedBy?: string }
  ) {
    const where: any = { companyId, deletedAt: null };
    if (filters?.entityType) where.entityType = filters.entityType;
    if (filters?.entityId) where.entityId = filters.entityId;
    if (filters?.uploadedBy) where.uploadedBy = filters.uploadedBy;

    const attachments = await this.prisma.crmAttachment.findMany({
      where,
      orderBy: { createdAt: "desc" },
    });
    return attachments.map(mapAttachmentToResponse);
  }

  async findById(companyId: string, userId: string, id: string) {
    await this.checkAttachmentAccess(companyId, userId, id);
    const attachment = await this.prisma.crmAttachment.findFirst({
      where: { id, companyId, deletedAt: null },
    });
    return mapAttachmentToResponse(attachment!);
  }

  async uploadAttachment(
    companyId: string,
    userId: string,
    entityType: string,
    entityId: string,
    file: Express.Multer.File
  ) {
    if (!entityType || !entityId) {
      throw new BadRequestException("entityType and entityId are required");
    }
    if (!file || !file.buffer) {
      throw new BadRequestException("No file uploaded");
    }

    await this.validateEntityBelongsToCompany(companyId, entityType, entityId);

    const valResult = validateUploadedFile(file);
    if (!valResult.valid) {
      throw new BadRequestException(valResult.error || "Invalid file");
    }

    const storageKey = this.storageService.generateKey(
      companyId,
      entityType,
      entityId,
      valResult.sanitizedName
    );

    await this.storageService.saveFile(storageKey, file.buffer, valResult.mimeType);

    let attachment;
    try {
      attachment = await this.prisma.crmAttachment.create({
        data: {
          companyId,
          entityType,
          entityId,
          fileName: valResult.sanitizedName,
          fileUrl: `/crm/attachments/temp/content`,
          mimeType: valResult.mimeType,
          sizeBytes: file.size,
          storageKey,
          uploadedBy: userId,
        },
      });

      attachment = await this.prisma.crmAttachment.update({
        where: { id: attachment.id },
        data: { fileUrl: `/api/v1/crm/attachments/${attachment.id}/content` },
      });
    } catch (dbErr) {
      await this.storageService.deleteFile(storageKey);
      throw dbErr;
    }

    try {
      await this.prisma.crmActivity.create({
        data: {
          companyId,
          type: "NOTE" as any,
          subject: "File uploaded",
          description: valResult.sanitizedName,
          entityType,
          entityId,
          userId,
          occurredAt: new Date(),
        },
      });
    } catch {
    }

    return mapAttachmentToResponse(attachment);
  }

  async getAttachmentContent(companyId: string, userId: string, id: string): Promise<AttachmentContentResult> {
    await this.checkAttachmentAccess(companyId, userId, id);
    const attachment = await this.prisma.crmAttachment.findFirst({
      where: { id, companyId, deletedAt: null },
    });
    if (!attachment) {
      throw new NotFoundException(`Attachment with ID ${id} not found`);
    }

    if (attachment.storageKey) {
      const exists = await this.storageService.fileExists(attachment.storageKey);
      if (!exists) {
        throw new NotFoundException("File binary not found in storage");
      }
      const stream = await this.storageService.getFileStream(attachment.storageKey);
      return {
        type: "stream",
        stream,
        fileName: attachment.fileName,
        mimeType: attachment.mimeType,
        sizeBytes: attachment.sizeBytes,
      };
    }

    if (attachment.fileUrl && attachment.fileUrl.startsWith("data:")) {
      const match = attachment.fileUrl.match(/^data:([^;]+);base64,(.+)$/);
      if (match) {
        const mimeType = match[1] || attachment.mimeType;
        const buffer = Buffer.from(match[2], "base64");
        return {
          type: "buffer",
          buffer,
          fileName: attachment.fileName,
          mimeType,
          sizeBytes: buffer.length,
        };
      }
    }

    throw new NotFoundException("Attachment content is not available locally");
  }

  async create(companyId: string, userId: string, dto: CreateAttachmentDto) {
    if (!dto.entityType || !dto.entityId || !dto.fileName || !dto.fileUrl) {
      throw new BadRequestException("entityType, entityId, fileName, and fileUrl are required");
    }

    await this.validateEntityBelongsToCompany(companyId, dto.entityType, dto.entityId);

    const attachment = await this.prisma.crmAttachment.create({
      data: {
        companyId,
        entityType: dto.entityType,
        entityId: dto.entityId,
        fileName: dto.fileName,
        fileUrl: dto.fileUrl,
        mimeType: dto.mimeType || "application/octet-stream",
        sizeBytes: typeof dto.sizeBytes === "number" ? Math.round(dto.sizeBytes) : 0,
        storageKey: dto.storageKey || null,
        // F-08: never trust a client-supplied uploadedBy — attribute the
        // attachment to the authenticated actor only.
        uploadedBy: userId,
      },
    });

    return mapAttachmentToResponse(attachment);
  }

  async update(companyId: string, userId: string, id: string, dto: UpdateAttachmentDto) {
    await this.checkAttachmentAccess(companyId, userId, id, true);

    const updateData: any = {};
    if (dto.fileName !== undefined) updateData.fileName = dto.fileName;
    if (dto.mimeType !== undefined) updateData.mimeType = dto.mimeType;
    if (dto.sizeBytes !== undefined) updateData.sizeBytes = Math.round(dto.sizeBytes);

    const updated = await this.prisma.crmAttachment.update({
      where: { id },
      data: updateData,
    });

    return mapAttachmentToResponse(updated);
  }

  async remove(companyId: string, userId: string, id: string) {
    await this.checkAttachmentAccess(companyId, userId, id, true);

    const attachment = await this.prisma.crmAttachment.findFirst({
      where: { id, companyId, deletedAt: null },
    });
    if (!attachment) {
      throw new NotFoundException(`Attachment with ID ${id} not found`);
    }

    if (attachment.storageKey) {
      await this.storageService.deleteFile(attachment.storageKey);
    }

    await this.prisma.crmAttachment.update({
      where: { id },
      data: { deletedAt: new Date() },
    });
  }
}