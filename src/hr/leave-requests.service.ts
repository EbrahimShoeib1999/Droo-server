import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { ScopeService } from "../authorization/scope.service.js";
import type { AccessContext } from "../authorization/authorization.service.js";
import { Type } from "class-transformer";
import { PrismaService } from "../common/prisma.service.js";
import { AuditService } from "../audit/audit.service.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { companyTimeZone, dayKeyIn } from "../common/company-time.js";
import { LeaveBalancesService } from "./leave-balances.service.js";
import { LeaveType, LeaveStatus } from "@prisma/client";

export class CreateLeaveRequestDto {
  employeeId!: string;
  companyId!: string;
  type!: string;

  @Type(() => Date)
  startDate?: Date;

  @Type(() => Date)
  endDate?: Date;

  reason!: string;
}

export class UpdateLeaveRequestDto {
  status?: string;
}

/**
 * The leave screens compare status and type in lower case ("pending",
 * "unpaid") and read the employee's name off the row, so the response carries
 * both. Stored values stay as they are.
 */
function presentLeaveRequest(row: any) {
  if (!row || typeof row !== "object") return row;
  const employee = row.employee ?? {};
  const fullName =
    `${employee.firstName ?? ""} ${employee.lastName ?? ""}`.trim() ||
    employee.user?.name ||
    "";
  return {
    ...row,
    status: String(row.status ?? "").toLowerCase(),
    type: String(row.type ?? "").toLowerCase(),
    employeeName: fullName,
    employeeNameAr: employee.user?.nameAr || fullName,
  };
}

@Injectable()
export class LeaveRequestsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly leaveBalances: LeaveBalancesService,
    private readonly auditService: AuditService,
    private readonly notifications: NotificationsService,
    @Optional() private readonly scopes?: ScopeService,
  ) {}

  async findEmployeeByUserId(userId: string, companyId: string) {
    return this.prisma.employee.findFirst({
      where: { userId, companyId, deletedAt: null },
    });
  }

  async create(data: CreateLeaveRequestDto, requestingUserCompanyId: string, callerUser?: any, access?: AccessContext) {
    // The user can only create leave requests for employees in their own company
    if (data.companyId !== requestingUserCompanyId) {
      throw new ForbiddenException("Cannot create a leave request for a company you are not a member of");
    }

    const employee = await this.prisma.employee.findUnique({
      where: { id: data.employeeId, companyId: data.companyId },
    });
    if (!employee || employee.deletedAt) {
      throw new NotFoundException("Employee not found");
    }

    // Verify self-service vs people.approve_leave / people.manage_employees
    if (callerUser) {
      const callerUserId = callerUser.userId || callerUser.id;
      if (employee.userId !== callerUserId) {
        const canApprove = callerUser.permissions?.includes("people.approve_leave");
        const canManage = callerUser.permissions?.includes("people.manage_employees");
        if (!canApprove && !canManage) {
          throw new ForbiddenException("Cannot create a leave request for another employee");
        }
      }

      // Scope enforcement: the actor may only create a leave request for an
      // employee within their authorized leave scope.
      if (access && this.scopes) {
        await this.scopes.assertInScope(access, "people.leave", "employee.userId", employee.userId);
      }
    }

    // Parse date fields that arrive as ISO strings from JSON request bodies
    const parsedStartDate = data.startDate ? new Date(data.startDate) : undefined;
    const parsedEndDate = data.endDate ? new Date(data.endDate) : undefined;

    if (
      (parsedStartDate && Number.isNaN(parsedStartDate.getTime())) ||
      (parsedEndDate && Number.isNaN(parsedEndDate.getTime()))
    ) {
      throw new BadRequestException("startDate and endDate must be valid dates");
    }
    if (parsedEndDate && parsedStartDate && parsedEndDate < parsedStartDate) {
      throw new BadRequestException("End date must be after start date");
    }

    const startDate = parsedStartDate ?? new Date();
    const endDate = parsedEndDate ?? new Date();
    const leaveType = data.type as LeaveType;
    const days = this.leaveBalances.daysBetween(startDate, endDate);
    const daysMinor = this.leaveBalances.toMinor(days);

    // A request is always checked against a balance. The first request of a year
    // creates that year's row from the employee's own entitlement (or the company
    // default); an employee with neither is refused with a message that says so,
    // and a leave type that is not capped by a balance skips the check.
    const allocation = await this.leaveBalances.ensureAllocation(
      data.employeeId,
      data.companyId,
      leaveType,
      startDate.getFullYear(),
    );
    if (!allocation) {
      throw new BadRequestException(
        `No ${leaveType} leave balance allocated for ${startDate.getFullYear()}: ` +
          `set the employee's annual entitlement before requesting leave`,
      );
    }

    const created = await this.prisma.$transaction(async (tx) => {
      // The balance is read and reserved under one lock, so two requests sent
      // together cannot both spend the same days.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"leave:" + data.employeeId}))`;
      const overlapping = await tx.leaveRequest.findFirst({
        where: {
          companyId: data.companyId,
          employeeId: data.employeeId,
          status: { in: ["PENDING", "APPROVED"] },
          startDate: { lte: endDate },
          endDate: { gte: startDate },
        },
        select: { id: true },
      });
      if (overlapping) {
        throw new ConflictException("These dates overlap another leave request");
      }
      if (allocation.enforced) {
        await this.leaveBalances.assertSufficient(
          data.employeeId,
          data.companyId,
          leaveType,
          startDate.getFullYear(),
          daysMinor,
          tx,
        );
      }
      const created = await tx.leaveRequest.create({
        data: {
          employeeId: data.employeeId,
          companyId: data.companyId,
          type: data.type as any,
          startDate,
          endDate,
          reason: data.reason,
          status: "PENDING",
        },
        include: { employee: { omit: { salary: true }, include: { user: { select: { id: true, email: true, name: true, nameAr: true, avatar: true, isPlatformAdmin: true, platformRole: true, createdAt: true, updatedAt: true } } } } },
      });

      // Reserve the days as pending (skipped if no balance record exists).
      await this.leaveBalances.applyDelta(
        tx,
        data.employeeId,
        data.companyId,
        leaveType,
        startDate.getFullYear(),
        0,
        daysMinor,
      );

      return presentLeaveRequest(created);
    });

    const actorUserId = callerUser ? (callerUser.userId || callerUser.id) : employee.userId;
    await this.auditService.record(data.companyId, actorUserId, {
      action: "LEAVE_REQUEST_CREATED",
      resourceType: "LeaveRequest",
      resourceId: created.id,
      after: created,
    });

    // an approval is now waiting on a person: the employee's manager when the
    // record names one, otherwise the company's admins
    const employeeName =
      created.employee?.user?.name || `${created.employee?.firstName ?? ""} ${created.employee?.lastName ?? ""}`.trim();
    const notification = {
      companyId: data.companyId,
      type: "leave_needs_approval",
      titleKey: "notifications.leave_needs_approval.title",
      bodyKey: "notifications.leave_needs_approval.body",
      title: `Leave request needs approval — ${employeeName}`,
      message: `${employeeName} asked for ${days} day(s) of ${data.type} leave from ${startDate
        .toISOString()
        .slice(0, 10)} to ${endDate.toISOString().slice(0, 10)}.`,
      link: "/people/approvals",
      params: {
        leaveRequestId: created.id,
        employeeName,
        leaveType: data.type,
        days,
        startDate: startDate.toISOString().slice(0, 10),
        endDate: endDate.toISOString().slice(0, 10),
      },
    };
    const managerUserId = (created.employee as any)?.managerId
      ? (await this.prisma.employee.findUnique({
          where: { id: (created.employee as any).managerId },
          select: { userId: true },
        }))?.userId
      : null;
    if (managerUserId && managerUserId !== actorUserId) {
      await this.notifications
        .notifyUser({ ...notification, userId: managerUserId })
        .catch(() => undefined);
    } else {
      await this.notifications
        .notifyCompanyAdmins({ ...notification, excludeUserId: actorUserId })
        .catch(() => undefined);
    }

    return created;
  }

  async findAll(companyId: string, employeeId?: string, status?: string, access?: AccessContext) {
    const baseWhere = {
      companyId,
      ...(employeeId ? { employeeId } : {}),
      ...(status ? { status: status as any } : {}),
    };
    const scopeWhere = access && this.scopes
      ? await this.scopes.where(access, "people.leave", "employee.userId")
      : null;
    return this.prisma.leaveRequest.findMany({
      where: scopeWhere ? { AND: [baseWhere, scopeWhere] } : baseWhere,
      include: { employee: { omit: { salary: true }, include: { user: { select: { id: true, email: true, name: true, nameAr: true, avatar: true, isPlatformAdmin: true, platformRole: true, createdAt: true, updatedAt: true } } } }, approvedBy: { select: { id: true, name: true, email: true } } },
      orderBy: { createdAt: "desc" },
    }).then((rows) => rows.map(presentLeaveRequest));
  }

  async findOne(id: string, companyId: string, access?: AccessContext) {
    const scopeWhere = access && this.scopes
      ? await this.scopes.where(access, "people.leave", "employee.userId")
      : null;
    const baseWhere = { id, companyId };
    const leaveRequest = await this.prisma.leaveRequest.findFirst({
      where: scopeWhere ? { AND: [baseWhere, scopeWhere] } : baseWhere,
      include: { employee: { omit: { salary: true }, include: { user: { select: { id: true, email: true, name: true, nameAr: true, avatar: true, isPlatformAdmin: true, platformRole: true, createdAt: true, updatedAt: true } } } }, approvedBy: { select: { id: true, name: true, email: true } } },
    });
    if (!leaveRequest) {
      throw new NotFoundException("Leave request not found");
    }
    return presentLeaveRequest(leaveRequest);
  }

  /** Is there anyone else in the company who could approve a leave request?
   *  Custom roles count: a member holds the permission through their custom
   *  role (CompanyRolePermission) just like a system role (RolePermission). */
  private async hasOtherApprover(companyId: string, callerUserId: string): Promise<boolean> {
    const others = await this.prisma.companyMembership.findMany({
      where: { companyId, status: "ACTIVE", userId: { not: callerUserId } },
      select: { role: true, customRoleId: true, customPermissions: true },
    });
    if (others.length === 0) return false;
    const roles = [...new Set(others.map((m) => m.role))];
    const roleAtoms = await this.prisma.rolePermission.findMany({
      where: { role: { in: roles as any }, atom: "people.approve_leave" },
      select: { role: true },
    });
    const rolesWithPermission = new Set(roleAtoms.map((r) => r.role));
    const customRoleIds = [
      ...new Set(
        others.map((m) => m.customRoleId).filter((id): id is string => Boolean(id)),
      ),
    ];
    let customRolesWithPermission = new Set<string>();
    if (customRoleIds.length > 0) {
      const customRoleAtoms = await this.prisma.companyRolePermission.findMany({
        where: { roleId: { in: customRoleIds }, atom: "people.approve_leave" },
        select: { roleId: true },
      });
      customRolesWithPermission = new Set(customRoleAtoms.map((r) => r.roleId));
    }
    return others.some(
      (m) =>
        rolesWithPermission.has(m.role) ||
        (m.customRoleId && customRolesWithPermission.has(m.customRoleId)) ||
        (m.customPermissions ?? []).includes("people.approve_leave"),
    );
  }

  async update(
    id: string,
    data: UpdateLeaveRequestDto,
    approvedByUserId: string,
    companyId: string,
    access?: AccessContext,
  ) {
    const leaveRequest = await this.prisma.leaveRequest.findFirst({
      where: { id, companyId },
      include: { employee: true },
    });
    if (!leaveRequest) {
      throw new NotFoundException("Leave request not found");
    }

    // Scope enforcement: approving/rejecting changes the employee's balance, so
    // the approver must be within the employee's leave scope.
    if (access && this.scopes) {
      await this.scopes.assertInScope(
        access,
        "people.leave",
        "employee.userId",
        leaveRequest.employee.userId,
      );
    }

    // Self-approval is refused when somebody else could approve instead. In a
    // one-person company nobody else can, and refusing would leave leave
    // requests permanently stuck - so the sole approver approves their own,
    // and the audit says so.
    let selfApproval = false;
    if (leaveRequest.employee && leaveRequest.employee.userId === approvedByUserId) {
      const otherApprover = await this.hasOtherApprover(companyId, approvedByUserId);
      if (otherApprover) {
        throw new ForbiddenException("Cannot approve or reject your own leave request");
      }
      selfApproval = true;
    }

    const oldStatus = leaveRequest.status as LeaveStatus;
    if (oldStatus === "CANCELLED") {
      throw new ConflictException("This leave request was cancelled by the employee");
    }
    const newStatus = (data.status as LeaveStatus) ?? oldStatus;
    if (!Object.values(LeaveStatus).includes(newStatus)) {
      throw new BadRequestException("Invalid leave status");
    }

    // Compute balance deltas for the status transition.
    // PENDING reserves `pending`; APPROVED consumes `used`; others neither.
    const days = this.leaveBalances.daysBetween(
      leaveRequest.startDate,
      leaveRequest.endDate,
    );
    const daysMinor = this.leaveBalances.toMinor(days);
    const bucket = (s: LeaveStatus): "pending" | "used" | null =>
      s === "PENDING" ? "pending" : s === "APPROVED" ? "used" : null;
    const oldBucket = bucket(oldStatus);
    const newBucket = bucket(newStatus);
    const pendingDelta =
      (newBucket === "pending" ? daysMinor : 0) -
      (oldBucket === "pending" ? daysMinor : 0);
    const usedDelta =
      (newBucket === "used" ? daysMinor : 0) -
      (oldBucket === "used" ? daysMinor : 0);

    const leaveType = leaveRequest.type as LeaveType;
    const year = leaveRequest.startDate.getFullYear();

    const result = await this.prisma.$transaction(async (tx) => {
      // guarded on the status it was decided from: the balance moves once
      const changed = await tx.leaveRequest.updateMany({
        where: { id, companyId, status: oldStatus },
        data: {
          ...(data.status !== undefined && { status: newStatus }),
          ...(newStatus !== "PENDING" && { approvedById: approvedByUserId, approvedAt: new Date() }),
        },
      });
      if (changed.count !== 1) {
        throw new ConflictException("Leave request was already decided");
      }
      const updated = await tx.leaveRequest.findUniqueOrThrow({ where: { id } });

      if (pendingDelta !== 0 || usedDelta !== 0) {
        await this.leaveBalances.applyDelta(
          tx,
          leaveRequest.employeeId,
          companyId,
          leaveType,
          year,
          usedDelta,
          pendingDelta,
        );
      }

      return updated;
    });

    await this.auditService.record(companyId, approvedByUserId, {
      action: "LEAVE_REQUEST_STATUS_CHANGED",
      resourceType: "LeaveRequest",
      resourceId: id,
      before: { status: oldStatus },
      after: {
        status: newStatus,
        ...(selfApproval && {
          selfApproval: true,
          reason: "sole approver in the company: nobody else holds people.approve_leave",
        }),
      },
    });

    if (newStatus !== oldStatus && !selfApproval && (newStatus === "APPROVED" || newStatus === "REJECTED")) {
      const decision = newStatus.toLowerCase();
      const startDate = leaveRequest.startDate.toISOString().slice(0, 10);
      const endDate = leaveRequest.endDate.toISOString().slice(0, 10);
      await this.notifications
        .notifyUser({
          companyId,
          userId: leaveRequest.employee.userId,
          type: "leave_decided",
          titleKey: "notifications.leave_decided.title",
          bodyKey: `notifications.leave_decided.${decision}`,
          title: "Leave request updated",
          message: `Your leave from ${startDate} to ${endDate} was ${decision}.`,
          link: "/people/leave",
          params: { leaveRequestId: id, leaveType, startDate, endDate, status: newStatus },
        })
        .catch(() => undefined);
    }

    return presentLeaveRequest(result);
  }

  /** The employee withdraws their own request: any time while it waits, and an
   *  approved one until it starts. The reserved or used days come back. */
  async cancelMine(id: string, userId: string, companyId: string) {
    const leaveRequest = await this.prisma.leaveRequest.findFirst({
      where: { id, companyId },
      include: { employee: { select: { userId: true } } },
    });
    if (!leaveRequest || leaveRequest.employee.userId !== userId) {
      throw new NotFoundException("Leave request not found");
    }
    const status = leaveRequest.status;
    if (status !== "PENDING" && status !== "APPROVED") {
      throw new ConflictException(`A ${status.toLowerCase()} leave request cannot be cancelled`);
    }
    if (status === "APPROVED") {
      const today = dayKeyIn(new Date(), await companyTimeZone(this.prisma, companyId));
      if (leaveRequest.startDate.toISOString().slice(0, 10) <= today) {
        throw new ConflictException("A leave that has started can only be changed by HR");
      }
    }
    const daysMinor = this.leaveBalances.toMinor(
      this.leaveBalances.daysBetween(leaveRequest.startDate, leaveRequest.endDate),
    );
    const cancelled = await this.prisma.$transaction(async (tx) => {
      const changed = await tx.leaveRequest.updateMany({
        where: { id, companyId, status },
        data: { status: "CANCELLED" },
      });
      if (changed.count !== 1) throw new ConflictException("Leave request was just decided; reload it");
      await this.leaveBalances.applyDelta(
        tx,
        leaveRequest.employeeId,
        companyId,
        leaveRequest.type,
        leaveRequest.startDate.getFullYear(),
        status === "APPROVED" ? -daysMinor : 0,
        status === "PENDING" ? -daysMinor : 0,
      );
      return tx.leaveRequest.findUniqueOrThrow({ where: { id } });
    });
    await this.auditService.record(companyId, userId, {
      action: "LEAVE_REQUEST_CANCELLED",
      resourceType: "LeaveRequest",
      resourceId: id,
      before: { status },
      after: { status: "CANCELLED" },
    });
    return presentLeaveRequest(cancelled);
  }
}
