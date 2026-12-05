import {
  BadRequestException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";

export interface CreateNoteDto {
  content: string;
  entityType: string;
  entityId: string;
  authorId?: string; // Accepted for legacy compatibility, but ignored in favor of verified authenticated userId
}

export interface UpdateNoteDto {
  content?: string;
  entityType?: string;
  entityId?: string;
}

function mapNoteToResponse(n: any) {
  return {
    id: n.id,
    content: n.content,
    entityType: n.entityType,
    entityId: n.entityId,
    authorId: n.authorId,
    createdAt: n.createdAt instanceof Date ? n.createdAt.toISOString() : n.createdAt,
    updatedAt: n.updatedAt instanceof Date ? n.updatedAt.toISOString() : n.updatedAt,
  };
}

@Injectable()
export class NotesService {
  constructor(private readonly prisma: PrismaService) {}

  private async validateTargetEntity(
    companyId: string,
    entityType: string,
    entityId: string
  ): Promise<void> {
    const normType = entityType ? entityType.trim().toLowerCase() : "";
    let targetExists = false;

    if (normType === "contact" || normType === "customer") {
      const target = await this.prisma.customer.findFirst({
        where: { id: entityId, companyId, deletedAt: null },
      });
      targetExists = !!target;
    } else if (normType === "lead") {
      const target = await this.prisma.lead.findFirst({
        where: { id: entityId, companyId, deletedAt: null },
      });
      targetExists = !!target;
    } else if (normType === "deal") {
      const target = await this.prisma.deal.findFirst({
        where: { id: entityId, companyId, deletedAt: null },
      });
      targetExists = !!target;
    } else if (normType === "contract") {
      const target = await this.prisma.crmContract.findFirst({
        where: { id: entityId, companyId, deletedAt: null },
      });
      targetExists = !!target;
    } else {
      throw new BadRequestException(`Unsupported entity type: ${entityType}`);
    }

    if (!targetExists) {
      throw new NotFoundException(`Target ${normType} not found in company`);
    }
  }

  async findAll(
    companyId: string,
    filters?: { entityType?: string; entityId?: string; authorId?: string }
  ) {
    const where: any = { companyId, deletedAt: null };
    if (filters?.entityType) where.entityType = filters.entityType;
    if (filters?.entityId) where.entityId = filters.entityId;
    if (filters?.authorId) where.authorId = filters.authorId;

    const notes = await this.prisma.crmNote.findMany({
      where,
      orderBy: { createdAt: "desc" },
    });
    return notes.map(mapNoteToResponse);
  }

  async findById(companyId: string, id: string) {
    const note = await this.prisma.crmNote.findFirst({
      where: { id, companyId, deletedAt: null },
    });
    if (!note) {
      throw new NotFoundException(`Note with ID ${id} not found`);
    }
    return mapNoteToResponse(note);
  }

  async create(companyId: string, userId: string, dto: CreateNoteDto) {
    if (!userId || typeof userId !== "string" || !userId.trim()) {
      throw new UnauthorizedException("User identity not available");
    }
    if (!companyId || typeof companyId !== "string" || !companyId.trim()) {
      throw new BadRequestException("companyId is required");
    }
    if (!dto.content || !dto.entityType || !dto.entityId) {
      throw new BadRequestException("content, entityType, and entityId are required");
    }

    await this.validateTargetEntity(companyId, dto.entityType, dto.entityId);

    const note = await this.prisma.crmNote.create({
      data: {
        companyId,
        content: dto.content,
        entityType: dto.entityType,
        entityId: dto.entityId,
        authorId: userId, // F-Notes-01: authorId is unconditionally derived from trusted authenticated userId
      },
    });

    return mapNoteToResponse(note);
  }

  async update(companyId: string, id: string, dto: UpdateNoteDto) {
    const existing = await this.findById(companyId, id);

    const updateData: any = {};
    if (dto.content !== undefined) updateData.content = dto.content;

    // F-Notes-05: If target entity is being changed, validate the resulting target pair
    if (dto.entityType !== undefined || dto.entityId !== undefined) {
      const targetType = dto.entityType !== undefined ? dto.entityType : existing.entityType;
      const targetId = dto.entityId !== undefined ? dto.entityId : existing.entityId;
      await this.validateTargetEntity(companyId, targetType, targetId);
      if (dto.entityType !== undefined) updateData.entityType = dto.entityType;
      if (dto.entityId !== undefined) updateData.entityId = dto.entityId;
    }

    const updated = await this.prisma.crmNote.update({
      where: { id },
      data: updateData,
    });

    return mapNoteToResponse(updated);
  }

  async remove(companyId: string, id: string) {
    await this.findById(companyId, id);
    await this.prisma.crmNote.update({
      where: { id },
      data: { deletedAt: new Date() },
    });
  }
}
