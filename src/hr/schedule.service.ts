import {
  BadRequestException,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { AuditService } from "../audit/audit.service.js";
import { Prisma, ScheduleMode, ThresholdMode, ThresholdActionKind } from "@prisma/client";
import { assertTenantRefs } from "../common/tenant-refs.js";
import { findScheduleAssignment } from "./schedule-resolver.js";
import { ScopeService } from "../authorization/scope.service.js";
import type { AccessContext } from "../authorization/authorization.service.js";

interface ScheduleValues {
  startTime: string;
  endTime: string;
  workingDays: number[];
  breakMinutes: number;
  breakCountsAsWork: boolean;
  graceMinutes: number;
  requiredDailyMinutes: number | null;
  flexibleStartWindow: string[];
  timezone: string;
  overtimeEnabled: boolean;
  overtimeAfterWorkMinutes: number;
}

export class CreateScheduleTemplateDto {
  name!: string;
  description?: string;
  mode!: ScheduleMode;
  startTime?: string;
  endTime?: string;
  workingDays?: number[];
  breakMinutes?: number;
  breakCountsAsWork?: boolean;
  graceMinutes?: number;
  requiredDailyMinutes?: number | null;
  flexibleStartWindow?: string[];
  timezone?: string;
  overtimeEnabled?: boolean;
  overtimeAfterWorkMinutes?: number;
  effectiveFrom?: string | null;
  effectiveTo?: string | null;
  isActive?: boolean;
}

export class UpdateScheduleTemplateDto {
  name?: string;
  description?: string;
  mode?: ScheduleMode;
  startTime?: string;
  endTime?: string;
  workingDays?: number[];
  breakMinutes?: number;
  breakCountsAsWork?: boolean;
  graceMinutes?: number;
  requiredDailyMinutes?: number | null;
  flexibleStartWindow?: string[];
  timezone?: string;
  overtimeEnabled?: boolean;
  overtimeAfterWorkMinutes?: number;
  effectiveFrom?: string | null;
  effectiveTo?: string | null;
  isActive?: boolean;
}

export class CreateScheduleAssignmentDto {
  scope!: "employee" | "group";
  employeeId?: string | null;
  department?: string | null;
  templateId!: string;
  overrides?: Partial<{
    startTime: string;
    endTime: string;
    workingDays: number[];
    breakMinutes: number;
    breakCountsAsWork: boolean;
    graceMinutes: number;
    requiredDailyMinutes: number | null;
    flexibleStartWindow: string[];
    timezone: string;
    overtimeEnabled: boolean;
    overtimeAfterWorkMinutes: number;
  }>;
  effectiveFrom!: string;
  effectiveTo?: string | null;
  reason?: string | null;
}

export class UpdateScheduleAssignmentDto {
  overrides?: Partial<{
    startTime: string;
    endTime: string;
    workingDays: number[];
    breakMinutes: number;
    breakCountsAsWork: boolean;
    graceMinutes: number;
    requiredDailyMinutes: number | null;
    flexibleStartWindow: string[];
    timezone: string;
    overtimeEnabled: boolean;
    overtimeAfterWorkMinutes: number;
  }>;
  effectiveTo?: string | null;
  reason!: string;
}

/**
 * Adds an entry to a JSON history column. The old writer sent `{ push: [...] }`,
 * which only means "append" for scalar lists: on a JSON column it replaced the
 * whole history with that object, so rows written that way are read back too.
 */
function appendLog(current: unknown, entry: Prisma.InputJsonObject): Prisma.InputJsonValue {
  const pushed = (current as { push?: unknown } | null)?.push;
  const history = Array.isArray(current) ? current : Array.isArray(pushed) ? pushed : [];
  return [...history, entry] as Prisma.InputJsonValue;
}

@Injectable()
export class ScheduleTemplatesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  private validateScheduleValues(dto: CreateScheduleTemplateDto | UpdateScheduleTemplateDto) {
    if (dto.startTime && !/^\d{2}:\d{2}$/.test(dto.startTime)) {
      throw new BadRequestException("startTime must be HH:MM");
    }
    if (dto.endTime && !/^\d{2}:\d{2}$/.test(dto.endTime)) {
      throw new BadRequestException("endTime must be HH:MM");
    }
    if (dto.workingDays !== undefined) {
      if (!Array.isArray(dto.workingDays) || dto.workingDays.length === 0) {
        throw new BadRequestException("workingDays must be a non-empty array");
      }
      for (const d of dto.workingDays) {
        if (d < 0 || d > 6 || !Number.isInteger(d)) {
          throw new BadRequestException("workingDays values must be 0-6");
        }
      }
    }
    if (dto.flexibleStartWindow !== undefined) {
      if (dto.flexibleStartWindow !== null && dto.flexibleStartWindow !== undefined) {
        if (!Array.isArray(dto.flexibleStartWindow) || dto.flexibleStartWindow.length !== 2) {
          throw new BadRequestException("flexibleStartWindow must be [HH:MM, HH:MM]");
        }
        for (const t of dto.flexibleStartWindow) {
          if (!/^\d{2}:\d{2}$/.test(t)) {
            throw new BadRequestException("flexibleStartWindow values must be HH:MM");
          }
        }
      }
    }
    if (dto.timezone && !this.isValidTimezone(dto.timezone)) {
      throw new BadRequestException("Invalid IANA timezone");
    }
  }

  private isValidTimezone(tz: string): boolean {
    try {
      Intl.DateTimeFormat(undefined, { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  }

  async list(companyId: string) {
    return this.prisma.scheduleTemplate.findMany({
      where: { companyId },
      orderBy: { name: "asc" },
    });
  }

  async get(companyId: string, id: string) {
    const template = await this.prisma.scheduleTemplate.findFirst({
      where: { id, companyId },
    });
    if (!template) throw new NotFoundException("Schedule template not found");
    return template;
  }

  async ensureDefaultTemplates(companyId: string, actorId: string) {
    const existing = await this.prisma.scheduleTemplate.count({ where: { companyId } });
    if (existing > 0) return this.list(companyId);

    const presets = [
      {
        key: "office",
        id: `preset_office_${companyId}`,
        name: "Office (12:00–20:00)",
        values: {
          startTime: "12:00",
          endTime: "20:00",
          workingDays: [0, 1, 2, 3, 4],
          breakMinutes: 0,
          breakCountsAsWork: true,
          graceMinutes: 0,
          requiredDailyMinutes: null,
          flexibleStartWindow: [],
          timezone: "Asia/Riyadh",
          overtimeEnabled: false,
          overtimeAfterWorkMinutes: 0,
        },
      },
      {
        key: "online",
        id: `preset_online_${companyId}`,
        name: "Remote (11:00–19:00)",
        values: {
          startTime: "11:00",
          endTime: "19:00",
          workingDays: [0, 1, 2, 3, 4],
          breakMinutes: 0,
          breakCountsAsWork: true,
          graceMinutes: 0,
          requiredDailyMinutes: null,
          flexibleStartWindow: [],
          timezone: "Asia/Riyadh",
          overtimeEnabled: false,
          overtimeAfterWorkMinutes: 0,
        },
      },
    ];

    for (const p of presets) {
      const exists = await this.prisma.scheduleTemplate.findUnique({ where: { id: p.id } });
      if (!exists) {
        await this.prisma.scheduleTemplate.create({
          data: {
            id: p.id,
            companyId,
            name: p.name,
            description: "Seeded product default — edit freely; edits never rewrite existing assignments.",
            mode: p.key === "office" ? ScheduleMode.OFFICE : ScheduleMode.ONLINE,
            ...p.values,
            effectiveFrom: null,
            effectiveTo: null,
            isActive: true,
            version: 1,
            createdBy: actorId,
            createdAt: new Date(),
            updatedAt: new Date(),
            changeLog: [],
          },
        });
      }
    }
    return this.list(companyId);
  }

  async create(companyId: string, actorId: string, dto: CreateScheduleTemplateDto) {
    this.validateScheduleValues(dto);

    const template = await this.prisma.scheduleTemplate.create({
      data: {
        companyId,
        name: dto.name,
        description: dto.description ?? null,
        mode: dto.mode,
        startTime: dto.startTime ?? "12:00",
        endTime: dto.endTime ?? "20:00",
        workingDays: dto.workingDays ?? [0, 1, 2, 3, 4],
        breakMinutes: dto.breakMinutes ?? 0,
        breakCountsAsWork: dto.breakCountsAsWork ?? true,
        graceMinutes: dto.graceMinutes ?? 0,
        requiredDailyMinutes: dto.requiredDailyMinutes ?? null,
        flexibleStartWindow: dto.flexibleStartWindow ?? [],
        timezone: dto.timezone ?? "Asia/Riyadh",
        overtimeEnabled: dto.overtimeEnabled ?? false,
        overtimeAfterWorkMinutes: dto.overtimeAfterWorkMinutes ?? 0,
        effectiveFrom: dto.effectiveFrom ? new Date(dto.effectiveFrom) : null,
        effectiveTo: dto.effectiveTo ? new Date(dto.effectiveTo) : null,
        isActive: dto.isActive ?? true,
        version: 1,
        createdBy: actorId,
        createdAt: new Date(),
        updatedAt: new Date(),
        changeLog: [],
      },
    });

    await this.auditService.record(companyId, actorId, {
      action: "SCHEDULE_TEMPLATE_CREATED",
      resourceType: "ScheduleTemplate",
      resourceId: template.id,
      after: { name: template.name, mode: template.mode },
    });
    return template;
  }

  async update(companyId: string, actorId: string, id: string, dto: UpdateScheduleTemplateDto, reason: string) {
    await this.get(companyId, id);
    this.validateScheduleValues(dto);

    const current = await this.prisma.scheduleTemplate.findUnique({ where: { id } });
    if (!current) throw new NotFoundException("Schedule template not found");

    const data: Prisma.ScheduleTemplateUpdateInput = {
      ...(dto.name !== undefined && { name: dto.name }),
      ...(dto.description !== undefined && { description: dto.description }),
      ...(dto.mode !== undefined && { mode: dto.mode }),
      ...(dto.startTime !== undefined && { startTime: dto.startTime }),
      ...(dto.endTime !== undefined && { endTime: dto.endTime }),
      ...(dto.workingDays !== undefined && { workingDays: dto.workingDays }),
      ...(dto.breakMinutes !== undefined && { breakMinutes: dto.breakMinutes }),
      ...(dto.breakCountsAsWork !== undefined && { breakCountsAsWork: dto.breakCountsAsWork }),
      ...(dto.graceMinutes !== undefined && { graceMinutes: dto.graceMinutes }),
      ...(dto.requiredDailyMinutes !== undefined && { requiredDailyMinutes: dto.requiredDailyMinutes }),
      ...(dto.flexibleStartWindow !== undefined && { flexibleStartWindow: dto.flexibleStartWindow }),
      ...(dto.timezone !== undefined && { timezone: dto.timezone }),
      ...(dto.overtimeEnabled !== undefined && { overtimeEnabled: dto.overtimeEnabled }),
      ...(dto.overtimeAfterWorkMinutes !== undefined && { overtimeAfterWorkMinutes: dto.overtimeAfterWorkMinutes }),
      ...(dto.effectiveFrom !== undefined && { effectiveFrom: dto.effectiveFrom ? new Date(dto.effectiveFrom) : null }),
      ...(dto.effectiveTo !== undefined && { effectiveTo: dto.effectiveTo ? new Date(dto.effectiveTo) : null }),
      ...(dto.isActive !== undefined && { isActive: dto.isActive }),
      version: current.version + 1,
      updatedBy: actorId,
      updatedAt: new Date(),
      changeLog: appendLog(current.changeLog, {
        at: new Date().toISOString(),
        by: actorId,
        reason: reason.trim() || "—",
        summary: `v${current.version + 1}: ${dto.name ?? current.name} (${dto.startTime ?? current.startTime}–${dto.endTime ?? current.endTime})`,
      }),
    };

    const updated = await this.prisma.scheduleTemplate.update({ where: { id }, data });
    await this.auditService.record(companyId, actorId, {
      action: "SCHEDULE_TEMPLATE_UPDATED",
      resourceType: "ScheduleTemplate",
      resourceId: id,
      after: { name: updated.name, version: updated.version },
    });
    return updated;
  }

  async setActive(companyId: string, actorId: string, id: string, isActive: boolean, reason: string) {
    const current = await this.get(companyId, id);
    const updated = await this.prisma.scheduleTemplate.update({
      where: { id },
      data: {
        isActive,
        updatedBy: actorId,
        updatedAt: new Date(),
        changeLog: appendLog(current.changeLog, {
          at: new Date().toISOString(),
          by: actorId,
          reason: reason.trim() || "—",
          summary: isActive ? "Re-activated" : "Deactivated",
        }),
      },
    });
    await this.auditService.record(companyId, actorId, {
      action: isActive ? "SCHEDULE_TEMPLATE_ACTIVATED" : "SCHEDULE_TEMPLATE_DEACTIVATED",
      resourceType: "ScheduleTemplate",
      resourceId: id,
      after: { isActive: updated.isActive },
    });
    return updated;
  }
}

@Injectable()
export class ScheduleAssignmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    @Optional() private readonly scopes?: ScopeService,
  ) {}

  private async assertAssignmentInScope(
    companyId: string,
    assignment: { scope: string; employeeId?: string | null; department?: string | null; employee?: { userId?: string | null } | null },
    access?: AccessContext,
  ) {
    if (!access || !this.scopes) return;
    if (assignment.scope === "employee" && assignment.employeeId) {
      const employee = assignment.employee?.userId
        ? assignment.employee
        : await this.prisma.employee.findFirst({
            where: { id: assignment.employeeId, companyId, deletedAt: null },
            select: { userId: true },
          });
      if (!employee?.userId) throw new NotFoundException("Employee not found");
      await this.scopes.assertInScope(access, "people.schedules", "userId", employee.userId);
      return;
    }
    if (assignment.scope === "group" && assignment.department) {
      if (this.scopes.level(access, "people.schedules") === "COMPANY") return;
      const department = await this.prisma.department.findFirst({
        where: { companyId, name: assignment.department, deletedAt: null },
        select: { id: true },
      });
      if (!department) throw new NotFoundException("Department not found");
      await this.scopes.assertLocationInScope(access, { departmentId: department.id }, "people.schedules");
    }
  }

  async list(companyId: string) {
    return this.prisma.scheduleAssignment.findMany({
      where: { companyId },
      include: { template: true, employee: { omit: { salary: true } } },
      orderBy: { effectiveFrom: "desc" },
    });
  }

  async get(companyId: string, id: string) {
    const assignment = await this.prisma.scheduleAssignment.findFirst({
      where: { id, companyId },
      include: { template: true, employee: { omit: { salary: true } } },
    });
    if (!assignment) throw new NotFoundException("Schedule assignment not found");
    return assignment;
  }

  async create(companyId: string, actorId: string, dto: CreateScheduleAssignmentDto, access?: AccessContext) {
    if (dto.scope === "employee" && !dto.employeeId) {
      throw new BadRequestException("employeeId is required for employee scope");
    }
    if (dto.scope === "group" && !dto.department) {
      throw new BadRequestException("department is required for group scope");
    }

    await assertTenantRefs(companyId, [
      { value: dto.employeeId, model: this.prisma.employee, label: "employee", softDelete: true },
    ]);
    await this.assertAssignmentInScope(companyId, {
      scope: dto.scope,
      employeeId: dto.scope === "employee" ? dto.employeeId : null,
      department: dto.scope === "group" ? dto.department : null,
    }, access);

    const template = await this.prisma.scheduleTemplate.findUnique({
      where: { id: dto.templateId, companyId },
    });
    if (!template) throw new BadRequestException("Template not found or does not belong to your company");

    const merged = {
      startTime: dto.overrides?.startTime ?? template.startTime,
      endTime: dto.overrides?.endTime ?? template.endTime,
      workingDays: dto.overrides?.workingDays ?? template.workingDays,
      breakMinutes: dto.overrides?.breakMinutes ?? template.breakMinutes,
      breakCountsAsWork: dto.overrides?.breakCountsAsWork ?? template.breakCountsAsWork,
      graceMinutes: dto.overrides?.graceMinutes ?? template.graceMinutes,
      requiredDailyMinutes: dto.overrides?.requiredDailyMinutes ?? template.requiredDailyMinutes,
      flexibleStartWindow: dto.overrides?.flexibleStartWindow ?? template.flexibleStartWindow,
      timezone: dto.overrides?.timezone ?? template.timezone,
      overtimeEnabled: dto.overrides?.overtimeEnabled ?? template.overtimeEnabled,
      overtimeAfterWorkMinutes: dto.overrides?.overtimeAfterWorkMinutes ?? template.overtimeAfterWorkMinutes,
    };

    // Validate merged values
    if (!/^\d{2}:\d{2}$/.test(merged.startTime)) throw new BadRequestException("Invalid startTime in overrides");
    if (!/^\d{2}:\d{2}$/.test(merged.endTime)) throw new BadRequestException("Invalid endTime in overrides");

    // Check for conflicts
    const existing = await this.prisma.scheduleAssignment.findMany({
      where: { companyId, status: "active" },
    });
    for (const ex of existing) {
      if (dto.scope === "employee" && ex.employeeId === dto.employeeId) {
        const overlap = this.datesOverlap(
          dto.effectiveFrom,
          dto.effectiveTo,
          ex.effectiveFrom.toISOString().slice(0, 10),
          ex.effectiveTo?.toISOString().slice(0, 10)
        );
        if (overlap) {
          throw new BadRequestException(`Overlaps assignment ${ex.id}`);
        }
      }
      if (dto.scope === "group" && ex.department === dto.department) {
        const overlap = this.datesOverlap(
          dto.effectiveFrom,
          dto.effectiveTo,
          ex.effectiveFrom.toISOString().slice(0, 10),
          ex.effectiveTo?.toISOString().slice(0, 10)
        );
        if (overlap) {
          throw new BadRequestException(`Overlaps assignment ${ex.id}`);
        }
      }
    }

    const assignment = await this.prisma.scheduleAssignment.create({
      data: {
        companyId,
        scope: dto.scope,
        employeeId: dto.scope === "employee" ? dto.employeeId : null,
        department: dto.scope === "group" ? dto.department : null,
        templateId: template.id,
        templateVersion: template.version,
        templateMode: template.mode,
        snapshot: {
          startTime: template.startTime,
          endTime: template.endTime,
          workingDays: template.workingDays,
          breakMinutes: template.breakMinutes,
          breakCountsAsWork: template.breakCountsAsWork,
          graceMinutes: template.graceMinutes,
          requiredDailyMinutes: template.requiredDailyMinutes,
          flexibleStartWindow: template.flexibleStartWindow,
          timezone: template.timezone,
          overtimeEnabled: template.overtimeEnabled,
          overtimeAfterWorkMinutes: template.overtimeAfterWorkMinutes,
        },
        overrides: dto.overrides as Prisma.InputJsonValue,
        effectiveFrom: new Date(dto.effectiveFrom),
        effectiveTo: dto.effectiveTo ? new Date(dto.effectiveTo) : null,
        reason: dto.reason ?? null,
        status: "active",
        createdBy: actorId,
        createdAt: new Date(),
        updatedAt: new Date(),
        audit: [{
          at: new Date().toISOString(),
          by: actorId,
          action: "created",
          reason: dto.reason ?? "Initial assignment",
        }],
      },
      include: { template: true, employee: { omit: { salary: true } } },
    });

    await this.auditService.record(companyId, actorId, {
      action: "SCHEDULE_ASSIGNMENT_CREATED",
      resourceType: "ScheduleAssignment",
      resourceId: assignment.id,
      after: { employeeId: assignment.employeeId, templateId: assignment.templateId },
    });
    return assignment;
  }

  private datesOverlap(aFrom: string, aTo: string | null | undefined, bFrom: string, bTo: string | null | undefined): boolean {
    const aStart = new Date(aFrom).getTime();
    const aEnd = aTo ? new Date(aTo).getTime() : Infinity;
    const bStart = new Date(bFrom).getTime();
    const bEnd = bTo ? new Date(bTo).getTime() : Infinity;
    return aStart <= bEnd && bStart <= aEnd;
  }

  async update(companyId: string, actorId: string, id: string, dto: UpdateScheduleAssignmentDto, access?: AccessContext) {
    const assignment = await this.get(companyId, id);
    await this.assertAssignmentInScope(companyId, assignment, access);

    const snapshot = assignment.snapshot as unknown as ScheduleValues;
    const currentOverrides = assignment.overrides as unknown as Partial<ScheduleValues> | null;

    const nextOverrides = dto.overrides !== undefined
      ? dto.overrides
        ? { ...currentOverrides, ...dto.overrides }
        : null
      : currentOverrides;

    const merged: ScheduleValues = {
      startTime: nextOverrides?.startTime ?? snapshot.startTime,
      endTime: nextOverrides?.endTime ?? snapshot.endTime,
      workingDays: nextOverrides?.workingDays ?? snapshot.workingDays,
      breakMinutes: nextOverrides?.breakMinutes ?? snapshot.breakMinutes,
      breakCountsAsWork: nextOverrides?.breakCountsAsWork ?? snapshot.breakCountsAsWork,
      graceMinutes: nextOverrides?.graceMinutes ?? snapshot.graceMinutes,
      requiredDailyMinutes: nextOverrides?.requiredDailyMinutes ?? snapshot.requiredDailyMinutes,
      flexibleStartWindow: nextOverrides?.flexibleStartWindow ?? snapshot.flexibleStartWindow,
      timezone: nextOverrides?.timezone ?? snapshot.timezone,
      overtimeEnabled: nextOverrides?.overtimeEnabled ?? snapshot.overtimeEnabled,
      overtimeAfterWorkMinutes: nextOverrides?.overtimeAfterWorkMinutes ?? snapshot.overtimeAfterWorkMinutes,
    };

    if (!/^\d{2}:\d{2}$/.test(merged.startTime)) throw new BadRequestException("Invalid startTime");
    if (!/^\d{2}:\d{2}$/.test(merged.endTime)) throw new BadRequestException("Invalid endTime");

    const updated = await this.prisma.scheduleAssignment.update({
      where: { id },
      data: {
        overrides: nextOverrides as Prisma.InputJsonValue,
        effectiveTo: dto.effectiveTo !== undefined ? (dto.effectiveTo ? new Date(dto.effectiveTo) : null) : assignment.effectiveTo,
        reason: dto.reason,
        updatedBy: actorId,
        updatedAt: new Date(),
        audit: appendLog(assignment.audit, {
          at: new Date().toISOString(),
          by: actorId,
          action: "updated",
          reason: dto.reason,
        }),
      },
      include: { template: true, employee: { omit: { salary: true } } },
    });

    await this.auditService.record(companyId, actorId, {
      action: "SCHEDULE_ASSIGNMENT_UPDATED",
      resourceType: "ScheduleAssignment",
      resourceId: id,
      after: { overrides: updated.overrides, effectiveTo: updated.effectiveTo },
    });
    return updated;
  }

  async deactivate(companyId: string, actorId: string, id: string, reason: string, access?: AccessContext) {
    const current = await this.get(companyId, id);
    await this.assertAssignmentInScope(companyId, current, access);
    const updated = await this.prisma.scheduleAssignment.update({
      where: { id },
      data: {
        status: "deactivated",
        effectiveTo: new Date(),
        updatedBy: actorId,
        updatedAt: new Date(),
        audit: appendLog(current.audit, {
          at: new Date().toISOString(),
          by: actorId,
          action: "deactivated",
          reason: reason.trim() || "—",
        }),
      },
    });
    await this.auditService.record(companyId, actorId, {
      action: "SCHEDULE_ASSIGNMENT_DEACTIVATED",
      resourceType: "ScheduleAssignment",
      resourceId: id,
      after: { status: "deactivated" },
    });
    return updated;
  }

  // Resolve effective assignment for employee on date
  async resolveAssignment(
    companyId: string,
    employeeId: string,
    department: string | undefined | ReadonlyArray<string | null | undefined>,
    dateIso: string,
  ) {
    const assignments = await this.prisma.scheduleAssignment.findMany({
      where: { companyId, status: "active" },
      include: { template: true },
      orderBy: { effectiveFrom: "desc" },
    });
    return findScheduleAssignment(
      assignments,
      employeeId,
      typeof department === "string" || department === undefined ? [department] : department,
      dateIso,
    );
  }
}
