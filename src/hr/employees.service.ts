import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { AuditService } from "../audit/audit.service.js";

export class CreateEmployeeDto {
  userId!: string;
  companyId!: string;
  branchId?: string;
  departmentId?: string;
  employeeNumber!: string;
  jobTitle!: string;
  jobTitleAr?: string;
  firstName?: string;
  lastName?: string;
  avatarUrl?: string;
  managerId?: string;
  country?: string;
  workMode?: string;
  joiningDate?: Date;
  salary?: number;
  currency?: string;
  phone?: string;
  address?: string;
  workLocationId?: string;
  requireGps?: boolean;
  mandatoryGps?: boolean;
}

export class UpdateEmployeeDto {
  jobTitle?: string;
  jobTitleAr?: string;
  firstName?: string;
  lastName?: string;
  avatarUrl?: string;
  managerId?: string;
  country?: string;
  workMode?: string;
  branchId?: string;
  departmentId?: string;
  employmentStatus?: string;
  salary?: number;
  currency?: string;
  phone?: string;
  address?: string;
}

@Injectable()
export class EmployeesService {
  constructor(private readonly prisma: PrismaService, private readonly auditService: AuditService) {}

  /** Minimal, non-secret snapshot recorded in audit before/after payloads. */
  private employeeSnapshot(employee: any) {
    return {
      employeeNumber: employee.employeeNumber,
      userId: employee.userId,
      jobTitle: employee.jobTitle,
      status: employee.employmentStatus,
    };
  }

  async create(data: CreateEmployeeDto, requestingUserCompanyId: string, actorId?: string) {
    // The user can only create employees in their own company
    if (data.companyId !== requestingUserCompanyId) {
      throw new ForbiddenException("Cannot create an employee in a company you are not a member of");
    }

    const company = await this.prisma.company.findUnique({
      where: { id: data.companyId, deletedAt: null },
    });
    if (!company) {
      throw new NotFoundException("Company not found");
    }

    const userCount = (await this.prisma.companyMembership.count?.({ where: { companyId: data.companyId } })) ?? 0;
    const sub = await this.prisma.subscription?.findUnique?.({ where: { companyId: data.companyId }, include: { plan: true } });
    if (sub && userCount >= sub.plan.maxUsers) {
      throw new BadRequestException("User quota exceeded");
    }

    const existing = await this.prisma.employee.findUnique({ where: { employeeNumber: data.employeeNumber } });
    if (existing) {
      throw new BadRequestException("Employee number already exists");
    }

    const user = await this.prisma.user.findUnique({ where: { id: data.userId } });
    if (!user) {
      throw new NotFoundException("User not found");
    }

    // Employee's company must match the account's membership company.
    // An account belongs to exactly one company; an Employee record cannot
    // be linked to a different company than the account's membership.
    const userMembership = await this.prisma.companyMembership.findUnique({
      where: { userId: data.userId },
    });
    if (!userMembership || userMembership.companyId !== data.companyId) {
      throw new ForbiddenException(
        "Employee company must match the account's company membership",
      );
    }

    const existingByUser = await this.prisma.employee.findUnique({ where: { userId: data.userId } });
    if (existingByUser) {
      throw new BadRequestException("An employee record already exists for this user");
    }

    if (data.branchId) {
      const branch = await this.prisma.branch.findUnique({
        where: { id: data.branchId },
      });
      if (!branch || branch.companyId !== data.companyId || branch.deletedAt) {
        throw new BadRequestException("Branch does not belong to the employee company");
      }
    }

    if (data.managerId) {
      const manager = await this.prisma.employee.findFirst({
        where: { id: data.managerId, companyId: data.companyId, deletedAt: null },
      });
      if (!manager) {
        throw new BadRequestException("Manager does not belong to the employee company");
      }
    }

    try {
      const created = await this.prisma.employee.create({
        data: {
          userId: data.userId,
          companyId: data.companyId,
          branchId: data.branchId ?? null,
          departmentId: data.departmentId ?? null,
          employeeNumber: data.employeeNumber,
          jobTitle: data.jobTitle,
          jobTitleAr: data.jobTitleAr ?? "",
          firstName: data.firstName ?? null,
          lastName: data.lastName ?? null,
          avatarUrl: data.avatarUrl ?? null,
          managerId: data.managerId ?? null,
          country: data.country ?? null,
          workMode: (data.workMode as any) ?? null,
          joiningDate: data.joiningDate ?? new Date(),
          salary: data.salary ?? null,
          currency: data.currency ?? "SAR",
          phone: data.phone ?? null,
          address: data.address ?? null,
          workLocationId: data.workLocationId ?? null,
          requireGps: data.requireGps ?? false,
          mandatoryGps: data.mandatoryGps ?? false,
        },
        include: { 
          user: { select: { id: true, email: true, name: true, nameAr: true, avatar: true, isPlatformAdmin: true, platformRole: true, createdAt: true, updatedAt: true, memberships: { select: { role: true, status: true } } } },
          company: true, 
          branch: true, 
          department: true, 
          manager: true 
        },
      });
      await this.auditService.log({
        companyId: created.companyId ?? data.companyId,
        actorUserId: actorId ?? "system",
        action: "EMPLOYEE_CREATED",
        resourceType: "Employee",
        resourceId: created.id,
        after: this.employeeSnapshot(created),
      });
      return created;
    } catch (error: any) {
      if (error?.code === "P2002" || error?.message?.includes("Unique constraint")) {
        throw new BadRequestException("An employee record already exists for this user");
      }
      throw error;
    }
  }

  async findAll(companyId: string) {
    return this.prisma.employee.findMany({
      where: { companyId, deletedAt: null },
      include: { 
        user: { select: { id: true, email: true, name: true, nameAr: true, avatar: true, isPlatformAdmin: true, platformRole: true, createdAt: true, updatedAt: true, memberships: { select: { role: true, status: true } } } },
        company: true, 
        branch: true, 
        department: true, 
        manager: true,
        workLocations: { include: { workLocation: true } }
      },
    });
  }

  async findOne(id: string, companyId: string) {
    const employee = await this.prisma.employee.findFirst({
      where: { id, companyId },
      include: { 
        user: { select: { id: true, email: true, name: true, nameAr: true, avatar: true, isPlatformAdmin: true, platformRole: true, createdAt: true, updatedAt: true, memberships: { select: { role: true, status: true } } } },
        company: true, 
        branch: true, 
        department: true, 
        manager: true,
        workLocations: { include: { workLocation: true } }
      },
    });
    if (!employee || employee.deletedAt) {
      throw new NotFoundException("Employee not found");
    }
    return employee;
  }

  async update(id: string, data: UpdateEmployeeDto, companyId: string, actorId?: string) {
    const employee = await this.prisma.employee.findFirst({
      where: { id, companyId },
    });
    if (!employee || employee.deletedAt) {
      throw new NotFoundException("Employee not found");
    }

    if (data.branchId) {
      const branch = await this.prisma.branch.findUnique({
        where: { id: data.branchId },
      });
      if (!branch || branch.companyId !== companyId || branch.deletedAt) {
        throw new BadRequestException("Branch does not belong to the employee company");
      }
    }

    if (data.managerId) {
      if (data.managerId === id) {
        throw new BadRequestException("Employee cannot be their own manager");
      }
      const manager = await this.prisma.employee.findFirst({
        where: { id: data.managerId, companyId, deletedAt: null },
      });
      if (!manager) {
        throw new BadRequestException("Manager does not belong to the employee company");
      }
    }

    const before = this.employeeSnapshot(employee);
    const updated = await this.prisma.employee.update({
      where: { id },
      data: {
        ...(data.jobTitle !== undefined && { jobTitle: data.jobTitle }),
        ...(data.jobTitleAr !== undefined && { jobTitleAr: data.jobTitleAr }),
        ...(data.firstName !== undefined && { firstName: data.firstName ?? null }),
        ...(data.lastName !== undefined && { lastName: data.lastName ?? null }),
        ...(data.avatarUrl !== undefined && { avatarUrl: data.avatarUrl ?? null }),
        ...(data.managerId !== undefined && { managerId: data.managerId ?? null }),
        ...(data.country !== undefined && { country: data.country ?? null }),
        ...(data.workMode !== undefined && { workMode: (data.workMode as any) ?? null }),
        ...(data.branchId !== undefined && { branchId: data.branchId ?? null }),
        ...(data.departmentId !== undefined && { departmentId: data.departmentId ?? null }),
        ...(data.employmentStatus !== undefined && { employmentStatus: data.employmentStatus as any }),
        ...(data.salary !== undefined && { salary: data.salary }),
        ...(data.currency !== undefined && { currency: data.currency }),
        ...(data.phone !== undefined && { phone: data.phone }),
        ...(data.address !== undefined && { address: data.address }),
      } as any,
    });
    await this.auditService.log({
      companyId,
      actorUserId: actorId ?? "system",
      action: "EMPLOYEE_UPDATED",
      resourceType: "Employee",
      resourceId: id,
      before,
      after: this.employeeSnapshot(updated),
    });
    return updated;
  }

  async remove(id: string, companyId: string, actorId?: string) {
    const employee = await this.prisma.employee.findFirst({
      where: { id, companyId },
    });
    if (!employee || employee.deletedAt) {
      throw new NotFoundException("Employee not found");
    }

    const removed = await this.prisma.employee.update({
      where: { id },
      data: { deletedAt: new Date() },
    });
    await this.auditService.log({
      companyId,
      actorUserId: actorId ?? "system",
      action: "EMPLOYEE_DELETED",
      resourceType: "Employee",
      resourceId: id,
      before: this.employeeSnapshot(employee),
    });
    return removed;
  }

  async checkEmail(email: string, companyId: string) {
    if (!email || typeof email !== "string") {
      throw new BadRequestException("email query parameter is required");
    }
    const employees = await this.prisma.employee.findMany({
      where: { companyId, deletedAt: null },
      include: { user: { select: { id: true, email: true, name: true, nameAr: true, avatar: true, isPlatformAdmin: true, platformRole: true, createdAt: true, updatedAt: true } } },
    });
    const needle = email.trim().toLowerCase();
    const exists = employees.some((e) => (e.user?.email ?? "").toLowerCase() === needle);
    return { email, exists };
  }
}

