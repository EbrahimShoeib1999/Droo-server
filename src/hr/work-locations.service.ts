import {
  BadRequestException,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { AuditService } from "../audit/audit.service.js";
import { AttendanceCheckMode, Prisma } from "@prisma/client";
import { ScopeService } from "../authorization/scope.service.js";
import type { AccessContext } from "../authorization/authorization.service.js";

export class CreateWorkLocationDto {
  name!: string;
  address?: string;
  lat!: number;
  lng!: number;
  radiusMeters?: number;
  isActive?: boolean;
  geofenceEnabled?: boolean;
  requireGps?: boolean;
}

export class UpdateWorkLocationDto {
  name?: string;
  address?: string;
  lat?: number;
  lng?: number;
  radiusMeters?: number;
  isActive?: boolean;
  geofenceEnabled?: boolean;
  requireGps?: boolean;
}

export class UpdateEmployeeWorkConfigDto {
  attendanceCheckMode?: AttendanceCheckMode;
  allowRemoteTimer?: boolean;
  workType?: string;
  workLocationIds?: string[];
}

@Injectable()
export class WorkLocationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    @Optional() private readonly scopes?: ScopeService,
  ) {}

  private async assertEmployeeInScope(companyId: string, employeeId: string, access?: AccessContext) {
    if (!access || !this.scopes) return;
    const employee = await this.loadEmployee(companyId, employeeId);
    await this.scopes.assertInScope(access, "people.employees", "userId", employee.userId);
  }

  private async assertLocationAssignmentsInScope(companyId: string, locationId: string, access?: AccessContext) {
    if (!access || !this.scopes) return;
    const links = await this.prisma.employeeWorkLocation.findMany({
      where: { companyId, workLocationId: locationId },
      select: { employee: { select: { userId: true } } },
    });
    for (const link of links) {
      await this.scopes.assertInScope(access, "people.employees", "userId", link.employee.userId);
    }
  }

  private async loadOwned(companyId: string, id: string) {
    const loc = await this.prisma.workLocation.findFirst({
      where: { id, companyId, deletedAt: null },
    });
    if (!loc) throw new NotFoundException("Work location not found");
    return loc;
  }

  private async loadEmployee(companyId: string, employeeId: string) {
    const emp = await this.prisma.employee.findFirst({
      where: { id: employeeId, companyId, deletedAt: null },
    });
    if (!emp) throw new NotFoundException("Employee not found in this company");
    return emp;
  }

  async list(companyId: string, q: { search?: string; isActive?: boolean; limit?: number; offset?: number }) {
    const where: Prisma.WorkLocationWhereInput = { companyId, deletedAt: null };
    if (q.isActive !== undefined) where.isActive = q.isActive;
    if (q.search) where.name = { contains: q.search, mode: "insensitive" };
    const limit = q.limit ?? 50;
    const offset = q.offset ?? 0;
    const [records, total] = await Promise.all([
      this.prisma.workLocation.findMany({ where, orderBy: { createdAt: "desc" }, skip: offset, take: limit }),
      this.prisma.workLocation.count({ where }),
    ]);
    return { records, total, limit, offset };
  }

  async get(companyId: string, id: string) {
    return this.loadOwned(companyId, id);
  }

  async create(companyId: string, actorId: string, dto: CreateWorkLocationDto) {
    if (dto.radiusMeters !== undefined && dto.radiusMeters <= 0) {
      throw new BadRequestException("radiusMeters must be positive");
    }
    const loc = await this.prisma.workLocation.create({
      data: {
        companyId,
        name: dto.name,
        address: dto.address ?? null,
        lat: dto.lat,
        lng: dto.lng,
        radiusMeters: dto.radiusMeters ?? 150,
        isActive: dto.isActive ?? true,
        geofenceEnabled: dto.geofenceEnabled ?? true,
        requireGps: dto.requireGps ?? false,
      },
    });
    await this.auditService.record(companyId, actorId, {
      action: "WORK_LOCATION_CREATED",
      resourceType: "WorkLocation",
      resourceId: loc.id,
      after: { name: loc.name },
    });
    return loc;
  }

  async update(companyId: string, actorId: string, id: string, dto: UpdateWorkLocationDto, access?: AccessContext) {
    await this.loadOwned(companyId, id);
    await this.assertLocationAssignmentsInScope(companyId, id, access);
    if (dto.radiusMeters !== undefined && dto.radiusMeters <= 0) {
      throw new BadRequestException("radiusMeters must be positive");
    }
    const updated = await this.prisma.workLocation.update({
      where: { id },
      data: {
        ...(dto.name !== undefined && { name: dto.name }),
        ...(dto.address !== undefined && { address: dto.address }),
        ...(dto.lat !== undefined && { lat: dto.lat }),
        ...(dto.lng !== undefined && { lng: dto.lng }),
        ...(dto.radiusMeters !== undefined && { radiusMeters: dto.radiusMeters }),
        ...(dto.isActive !== undefined && { isActive: dto.isActive }),
        ...(dto.geofenceEnabled !== undefined && { geofenceEnabled: dto.geofenceEnabled }),
        ...(dto.requireGps !== undefined && { requireGps: dto.requireGps }),
      },
    });
    await this.auditService.record(companyId, actorId, {
      action: "WORK_LOCATION_UPDATED",
      resourceType: "WorkLocation",
      resourceId: id,
      after: { name: updated.name, isActive: updated.isActive },
    });
    return updated;
  }

  async remove(companyId: string, actorId: string, id: string, access?: AccessContext) {
    await this.loadOwned(companyId, id);
    await this.assertLocationAssignmentsInScope(companyId, id, access);
    // Soft delete; EmployeeWorkLocation rows cascade via FK onDelete: Cascade.
    await this.prisma.workLocation.update({
      where: { id },
      data: { deletedAt: new Date(), isActive: false },
    });
    await this.auditService.record(companyId, actorId, {
      action: "WORK_LOCATION_REMOVED",
      resourceType: "WorkLocation",
      resourceId: id,
    });
    return { removed: true };
  }

  async listEmployees(companyId: string, locationId: string) {
    await this.loadOwned(companyId, locationId);
    const links = await this.prisma.employeeWorkLocation.findMany({
      where: { companyId, workLocationId: locationId },
      include: { employee: { omit: { salary: true }, include: { user: { select: { id: true, email: true, name: true } } } } },
    });
    return links.map((l) => ({ employeeId: l.employeeId, employee: l.employee }));
  }

  async assignEmployee(companyId: string, actorId: string, locationId: string, employeeId: string, access?: AccessContext) {
    await this.loadOwned(companyId, locationId);
    await this.assertEmployeeInScope(companyId, employeeId, access);
    if (!access || !this.scopes) await this.loadEmployee(companyId, employeeId);
    await this.prisma.employeeWorkLocation.upsert({
      where: { employeeId_workLocationId: { employeeId, workLocationId: locationId } },
      update: {},
      create: { companyId, employeeId, workLocationId: locationId },
    });
    await this.auditService.record(companyId, actorId, {
      action: "WORK_LOCATION_ASSIGNED",
      resourceType: "Employee",
      resourceId: employeeId,
      after: { workLocationId: locationId },
    });
    return { assigned: true };
  }

  async removeAssignment(companyId: string, actorId: string, locationId: string, employeeId: string, access?: AccessContext) {
    await this.loadOwned(companyId, locationId);
    await this.assertEmployeeInScope(companyId, employeeId, access);
    if (!access || !this.scopes) await this.loadEmployee(companyId, employeeId);
    await this.prisma.employeeWorkLocation.deleteMany({
      where: { companyId, workLocationId: locationId, employeeId },
    });
    await this.auditService.record(companyId, actorId, {
      action: "WORK_LOCATION_UNASSIGNED",
      resourceType: "Employee",
      resourceId: employeeId,
      after: { workLocationId: locationId },
    });
    return { removed: true };
  }

  // ---- Employee work configuration --------------------------------------

  async getEmployeeWorkConfig(companyId: string, employeeId: string) {
    const emp = await this.loadEmployee(companyId, employeeId);
    const links = await this.prisma.employeeWorkLocation.findMany({
      where: { companyId, employeeId },
      select: { workLocationId: true },
    });
    return {
      employeeId: emp.id,
      attendanceCheckMode: emp.attendanceCheckMode,
      allowRemoteTimer: emp.allowRemoteTimer,
      workType: emp.workType ?? null,
      workLocationIds: links.map((l) => l.workLocationId),
    };
  }

  async updateEmployeeWorkConfig(
    companyId: string,
    actorId: string,
    employeeId: string,
    dto: UpdateEmployeeWorkConfigDto,
    access?: AccessContext,
  ) {
    await this.loadEmployee(companyId, employeeId);
    await this.assertEmployeeInScope(companyId, employeeId, access);

    // Validate every referenced work location belongs to this company.
    if (dto.workLocationIds !== undefined) {
      for (const locId of dto.workLocationIds) {
        await this.loadOwned(companyId, locId);
      }
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const emp = await tx.employee.update({
        where: { id: employeeId },
        data: {
          ...(dto.attendanceCheckMode !== undefined && { attendanceCheckMode: dto.attendanceCheckMode }),
          ...(dto.allowRemoteTimer !== undefined && { allowRemoteTimer: dto.allowRemoteTimer }),
          ...(dto.workType !== undefined && { workType: dto.workType }),
        },
      });
      if (dto.workLocationIds !== undefined) {
        await tx.employeeWorkLocation.deleteMany({ where: { companyId, employeeId } });
        for (const locId of dto.workLocationIds) {
          await tx.employeeWorkLocation.create({
            data: { companyId, employeeId, workLocationId: locId },
          });
        }
      }
      return emp;
    });

    await this.auditService.record(companyId, actorId, {
      action: "EMPLOYEE_WORK_CONFIG_UPDATED",
      resourceType: "Employee",
      resourceId: employeeId,
      after: {
        attendanceCheckMode: updated.attendanceCheckMode,
        allowRemoteTimer: updated.allowRemoteTimer,
        workType: updated.workType,
      },
    });
    return this.getEmployeeWorkConfig(companyId, employeeId);
  }
}
