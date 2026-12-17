import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { AuditService } from "../audit/audit.service.js";
import { Prisma } from "@prisma/client";

export class CreateCostCenterDto {
  companyId!: string;
  code!: string;
  name!: string;
  description?: string;
  parentId?: string;
  isActive?: boolean;
}

export class UpdateCostCenterDto {
  name?: string;
  description?: string;
  parentId?: string;
  isActive?: boolean;
}

@Injectable()
export class CostCentersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(companyId: string, filters: {
    isActive?: boolean;
    limit?: number;
    offset?: number;
  } = {}) {
    const where: any = { companyId, deletedAt: null };
    if (filters.isActive !== undefined) where.isActive = filters.isActive;

    const limit = filters.limit ?? 50;
    const offset = filters.offset ?? 0;
    const [records, total] = await Promise.all([
      this.prisma.costCenter.findMany({
        where,
        orderBy: { code: "asc" },
        skip: offset,
        take: limit,
      }),
      this.prisma.costCenter.count({ where }),
    ]);
    return { records, total, limit, offset };
  }

  async getTree(companyId: string) {
    const costCenters = await this.prisma.costCenter.findMany({
      where: { companyId, deletedAt: null },
      orderBy: { code: "asc" },
    });

    type CostCenterNode = (typeof costCenters)[number] & { children: CostCenterNode[] };
    const map = new Map<string, CostCenterNode>(costCenters.map(cc => [cc.id, { ...cc, children: [] }]));
    const roots: CostCenterNode[] = [];

    for (const cc of costCenters) {
      const node = map.get(cc.id)!;
      if (cc.parentId && map.has(cc.parentId)) {
        map.get(cc.parentId)!.children.push(node);
      } else {
        roots.push(node);
      }
    }

    return roots;
  }

  async findOne(id: string, companyId: string) {
    const costCenter = await this.prisma.costCenter.findFirst({
      where: { id, companyId },
      include: { parent: true, children: { where: { deletedAt: null } } },
    });
    if (!costCenter || costCenter.deletedAt) {
      throw new NotFoundException("Cost center not found");
    }
    return costCenter;
  }

  async create(data: CreateCostCenterDto, requestingUserCompanyId: string, actorId?: string) {
    if (data.companyId !== requestingUserCompanyId) {
      throw new ForbiddenException("Cannot create a cost center in a company you are not a member of");
    }

    const company = await this.prisma.company.findUnique({
      where: { id: data.companyId, deletedAt: null },
    });
    if (!company) {
      throw new NotFoundException("Company not found");
    }

    const existing = await this.prisma.costCenter.findUnique({
      where: { companyId_code: { companyId: data.companyId, code: data.code } },
    });
    if (existing) {
      throw new BadRequestException("Cost center code already exists");
    }

    if (data.parentId) {
      const parent = await this.prisma.costCenter.findFirst({
        where: { id: data.parentId, companyId: data.companyId, deletedAt: null },
      });
      if (!parent) {
        throw new NotFoundException("Parent cost center not found");
      }
    }

    const costCenter = await this.prisma.costCenter.create({
      data: {
        companyId: data.companyId,
        code: data.code,
        name: data.name,
        description: data.description ?? null,
        parentId: data.parentId ?? null,
        isActive: data.isActive ?? true,
      },
      include: { parent: true, children: true },
    });

    await this.audit.record(data.companyId, actorId ?? "system", {
      action: "COST_CENTER_CREATED",
      resourceType: "CostCenter",
      resourceId: costCenter.id,
      after: { code: costCenter.code, name: costCenter.name, parentId: costCenter.parentId },
    });

    return costCenter;
  }

  async update(id: string, data: UpdateCostCenterDto, companyId: string, actorId?: string) {
    const costCenter = await this.prisma.costCenter.findFirst({
      where: { id, companyId, deletedAt: null },
    });
    if (!costCenter) {
      throw new NotFoundException("Cost center not found");
    }

    if (data.parentId) {
      if (data.parentId === id) {
        throw new BadRequestException("Cost center cannot be its own parent");
      }
      const parent = await this.prisma.costCenter.findFirst({
        where: { id: data.parentId, companyId, deletedAt: null },
      });
      if (!parent) {
        throw new NotFoundException("Parent cost center not found");
      }
      if (await this.wouldCreateCycle(id, data.parentId)) {
        throw new BadRequestException("Setting this parent would create a cycle");
      }
    }

    const before = { ...costCenter };
    const updated = await this.prisma.costCenter.update({
      where: { id },
      data: {
        ...(data.name !== undefined && { name: data.name }),
        ...(data.description !== undefined && { description: data.description }),
        ...(data.parentId !== undefined && { parentId: data.parentId }),
        ...(data.isActive !== undefined && { isActive: data.isActive }),
      },
      include: { parent: true, children: true },
    });

    await this.audit.record(companyId, actorId ?? "system", {
      action: "COST_CENTER_UPDATED",
      resourceType: "CostCenter",
      resourceId: id,
      before: { name: before.name, parentId: before.parentId, isActive: before.isActive },
      after: { name: updated.name, parentId: updated.parentId, isActive: updated.isActive },
    });

    return updated;
  }

  private async wouldCreateCycle(costCenterId: string, newParentId: string): Promise<boolean> {
    let currentId: string | null = newParentId;
    while (currentId) {
      if (currentId === costCenterId) return true;
      const parent: { parentId: string | null } | null = await this.prisma.costCenter.findUnique({
        where: { id: currentId },
        select: { parentId: true },
      });
      currentId = parent?.parentId ?? null;
    }
    return false;
  }

  async remove(id: string, companyId: string, actorId?: string) {
    const costCenter = await this.prisma.costCenter.findFirst({
      where: { id, companyId, deletedAt: null },
    });
    if (!costCenter) {
      throw new NotFoundException("Cost center not found");
    }

    const hasChildren = await this.prisma.costCenter.findFirst({
      where: { parentId: id, companyId, deletedAt: null },
    });
    if (hasChildren) {
      throw new BadRequestException("Cannot delete cost center with active children");
    }

    await this.prisma.costCenter.update({
      where: { id },
      data: { deletedAt: new Date() },
    });

    await this.audit.record(companyId, actorId ?? "system", {
      action: "COST_CENTER_DELETED",
      resourceType: "CostCenter",
      resourceId: id,
      before: { code: costCenter.code, name: costCenter.name },
    });

    return { removed: true };
  }
}