import { BadRequestException, Injectable, NotFoundException, Optional } from "@nestjs/common";
import { ScopeService } from "../authorization/scope.service.js";
import type { AccessContext } from "../authorization/authorization.service.js";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../common/prisma.service.js";
import { AuditService } from "../audit/audit.service.js";
import { EntitlementService } from "../entitlements/entitlement.service.js";
import { LIMIT_KEYS } from "../entitlements/feature-keys.js";

@Injectable()
export class CustomModulesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly entitlements: EntitlementService,
    @Optional() private readonly scopes?: ScopeService,
  ) {}

  async listDefinitions(companyId: string) {
    return this.prisma.customModuleDefinition.findMany({
      where: { companyId, active: true },
      orderBy: { createdAt: "asc" },
    });
  }

  async upsertDefinition(companyId: string, actorId: string, dto: Record<string, any>) {
    // A new definition takes one of the plan's slots; editing an existing one
    // does not. The count is read here, next to the write, so the limit is the
    // tenant's own usage rather than whatever a screen last displayed.
    const existing = await this.prisma.customModuleDefinition.findUnique({
      where: { companyId_key: { companyId, key: dto.key } },
      select: { id: true },
    });
    if (!existing) {
      const count = await this.prisma.customModuleDefinition.count({ where: { companyId } });
      await this.entitlements.assertLimit(companyId, LIMIT_KEYS.customModules, count + 1);
    }

    const def = await this.prisma.customModuleDefinition.upsert({
      where: { companyId_key: { companyId, key: dto.key } },
      create: {
        companyId,
        key: dto.key,
        activity: dto.activity ?? "CUSTOM",
        nameEn: dto.nameEn,
        nameAr: dto.nameAr ?? dto.nameEn,
        fields: (dto.fields ?? []) as Prisma.InputJsonValue,
        stages: (dto.stages ?? []) as Prisma.InputJsonValue,
        roleGrants: (dto.roleGrants ?? {}) as Prisma.InputJsonValue,
        listConfig: (dto.listConfig ?? {}) as Prisma.InputJsonValue,
        active: dto.active ?? true,
      },
      update: {
        ...(dto.nameEn !== undefined && { nameEn: dto.nameEn }),
        ...(dto.nameAr !== undefined && { nameAr: dto.nameAr }),
        ...(dto.fields !== undefined && { fields: dto.fields as Prisma.InputJsonValue }),
        ...(dto.stages !== undefined && { stages: dto.stages as Prisma.InputJsonValue }),
        ...(dto.roleGrants !== undefined && { roleGrants: dto.roleGrants as Prisma.InputJsonValue }),
        ...(dto.listConfig !== undefined && { listConfig: dto.listConfig as Prisma.InputJsonValue }),
        ...(dto.active !== undefined && { active: dto.active }),
      },
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "CUSTOM_MODULE_CONFIGURED",
      resourceType: "CustomModuleDefinition",
      resourceId: def.id,
      after: { key: def.key },
    });
    return def;
  }

  async listRecords(companyId: string, moduleKey: string, includeArchived = false, access?: AccessContext) {
    const baseWhere = {
      companyId,
      moduleKey,
      ...(includeArchived ? {} : { archived: false }),
    };
    const scopeWhere = access && this.scopes
      ? await this.scopes.where(access, "custom_modules.records", "createdBy")
      : null;
    return this.prisma.customModuleRecord.findMany({
      where: scopeWhere ? { AND: [baseWhere, scopeWhere] } : baseWhere,
      orderBy: { createdAt: "desc" },
    });
  }

  /**
   * Validate a record `data` payload against the module definition `fields`.
   * Enforces required fields and primitive type checks. Field definitions may
   * use `key`/`name`/`fieldKey` for the property name and `type`/`required`.
   * Unknown data keys are rejected to keep records schema-aligned.
   */
  private validateRecordData(fields: unknown, data: Record<string, unknown>): void {
    const defs = Array.isArray(fields) ? (fields as any[]) : [];
    const allowed = new Set<string>();
    for (const f of defs) {
      const key = f?.key ?? f?.name ?? f?.fieldKey;
      if (typeof key !== "string" || key.length === 0) continue;
      allowed.add(key);
      const value = data[key];
      const required = f?.required === true;
      if (required && (value === undefined || value === null || value === "")) {
        throw new BadRequestException(`Missing required field: ${key}`);
      }
      if (value === undefined || value === null) continue;
      const type = f?.type;
      if (type === "number" && typeof value !== "number") {
        throw new BadRequestException(`Field ${key} must be a number`);
      }
      if (type === "boolean" && typeof value !== "boolean") {
        throw new BadRequestException(`Field ${key} must be a boolean`);
      }
      if (type === "string" && typeof value !== "string") {
        throw new BadRequestException(`Field ${key} must be a string`);
      }
    }
    if (defs.length > 0) {
      for (const key of Object.keys(data)) {
        if (!allowed.has(key)) {
          throw new BadRequestException(`Unknown field: ${key}`);
        }
      }
    }
  }

  async createRecord(
    companyId: string,
    actorId: string,
    moduleKey: string,
    dto: { stage?: string; data: Record<string, unknown> },
  ) {
    const def = await this.prisma.customModuleDefinition.findUnique({
      where: { companyId_key: { companyId, key: moduleKey } },
    });
    if (!def || !def.active) throw new NotFoundException(`Custom module ${moduleKey} not found`);

    const data = (dto.data ?? {}) as Record<string, unknown>;
    this.validateRecordData(def.fields, data);

    const created = await this.prisma.customModuleRecord.create({
      data: {
        companyId,
        moduleKey,
        stage: dto.stage ?? "draft",
        data: data as Prisma.InputJsonValue,
        createdBy: actorId,
      },
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "CUSTOM_MODULE_RECORD_CREATED",
      resourceType: "CustomModuleRecord",
      resourceId: created.id,
      after: { moduleKey },
    });
    return created;
  }

  async updateRecord(
    companyId: string,
    actorId: string,
    moduleKey: string,
    id: string,
    dto: { stage?: string; data?: Record<string, unknown>; archived?: boolean },
  ) {
    const existing = await this.prisma.customModuleRecord.findFirst({
      where: { id, companyId, moduleKey },
    });
    if (!existing) throw new NotFoundException("Custom module record not found");

    if (dto.data !== undefined) {
      const def = await this.prisma.customModuleDefinition.findUnique({
        where: { companyId_key: { companyId, key: moduleKey } },
      });
      if (!def || !def.active) throw new NotFoundException(`Custom module ${moduleKey} not found`);
      this.validateRecordData(def.fields, dto.data);
    }

    const updated = await this.prisma.customModuleRecord.update({
      where: { id },
      data: {
        ...(dto.stage !== undefined && { stage: dto.stage }),
        ...(dto.data !== undefined && { data: dto.data as Prisma.InputJsonValue }),
        ...(dto.archived !== undefined && { archived: dto.archived }),
      },
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "CUSTOM_MODULE_RECORD_UPDATED",
      resourceType: "CustomModuleRecord",
      resourceId: id,
    });
    return updated;
  }
}
