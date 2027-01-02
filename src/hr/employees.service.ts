import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { PrismaService } from "../common/prisma.service.js";
import { EntitlementService } from "../entitlements/entitlement.service.js";
import { ScopeService } from "../authorization/scope.service.js";
import type { AccessContext } from "../authorization/authorization.service.js";
import { AuditService } from "../audit/audit.service.js";
import { Prisma, RoleSlug } from "@prisma/client";
import { RoleAssignmentPolicy } from "../authorization/role-assignment.policy.js";
import { assertTenantRefs } from "../common/tenant-refs.js";

export class CreateEmployeeDto {
  userId!: string;
  companyId!: string;
  branchId?: string;
  departmentId?: string;
  /** Department by name, the way the people screens send it. */
  department?: string;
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
  salaryBasis?: "MONTHLY" | "DAILY" | "HOURLY";
  paymentMethod?: "CASH" | "BANK_TRANSFER" | "CHEQUE" | "CARD" | "ONLINE" | "OTHER";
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
  salaryBasis?: "MONTHLY" | "DAILY" | "HOURLY";
  paymentMethod?: "CASH" | "BANK_TRANSFER" | "CHEQUE" | "CARD" | "ONLINE" | "OTHER";
  salaryEffectiveFrom?: Date;
  /** Why the salary changed; kept with the salary history. */
  salaryChangeReason?: string;
  currency?: string;
  phone?: string;
  address?: string;
  /** Department by name, the way the people screens send it. */
  department?: string;
  workType?: string;
  attendanceCheckMode?: string;
  allowRemoteTimer?: boolean;
  skills?: Array<{ name: string; level: number }>;
}

@Injectable()
export class EmployeesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly entitlements: EntitlementService,
    @Optional() private readonly policy: RoleAssignmentPolicy = new RoleAssignmentPolicy(),
    @Optional() private readonly scopes?: ScopeService,
  ) {}

  /** The membership a hire asks for: employee with nothing extra by default. */
  private requestedAccess(data: any): { role: RoleSlug; permissions: string[] } {
    const role = this.policy.parseCompanyRole(String(data.role || "EMPLOYEE").trim().toUpperCase());
    const permissions: string[] = Array.isArray(data.permissions)
      ? [...new Set<string>((data.permissions as unknown[]).map((p) => String(p).trim()).filter((p) => p.length > 0))]
      : [];
    return { role, permissions };
  }

  /**
   * Hiring a person creates a membership, so it consumes a plan seat. The
   * limit is read from the same usage calculation the plan screens show.
   */
  private async assertUserCapacity(companyId: string) {
    const usage: any = await this.entitlements.getUsageLimits(companyId);
    const users = usage.checks?.find((check: any) => check.key === "users");
    if (!users || users.limit?.kind !== "LIMITED") return;
    if (users.usage < (users.limit.value as number)) return;
    throw new ForbiddenException({
      message: `وصلت لحد المستخدمين في خطة ${usage.plan ?? "الحالية"} (${users.limit.value}). ارفع الخطة عشان تضيف`,
      code: "PLAN_USER_LIMIT_REACHED",
      limit: users.limit.value,
      usage: users.usage,
      plan: usage.plan ?? null,
    });
  }

  /** Salaries are whole minor units; anything else is a mistake worth refusing. */
  /**
   * The people screens name a department instead of picking an id, and nothing
   * else creates departments, so the first employee of one brings it into being.
   */
  private async departmentIdFor(companyId: string, name: string | undefined): Promise<string | undefined> {
    const trimmed = name?.trim();
    if (!trimmed) return undefined;
    const department = await this.prisma.department.upsert({
      where: { companyId_name: { companyId, name: trimmed } },
      update: { deletedAt: null },
      create: { id: randomUUID(), companyId, name: trimmed },
      select: { id: true },
    });
    return department.id;
  }

  private assertSalary(value: unknown) {
    if (value === undefined || value === null) return;
    if (!Number.isInteger(value) || (value as number) < 0) {
      throw new BadRequestException("salary must be a non-negative whole number of minor units");
    }
  }

  private async assertManager(companyId: string, managerId: string | null | undefined, employeeId?: string) {
    if (!managerId) return;
    if (managerId === employeeId) {
      throw new BadRequestException("Employee cannot be their own manager");
    }
    const manager = await this.prisma.employee.findFirst({
      where: { id: managerId, companyId, deletedAt: null },
      select: { id: true, managerId: true },
    });
    if (!manager) throw new BadRequestException("Manager does not belong to the employee company");
    // approvals walk up the reporting line, so it must not loop back
    const seen = new Set<string>([managerId]);
    let next = manager.managerId;
    while (employeeId && next && !seen.has(next)) {
      if (next === employeeId) {
        throw new BadRequestException("This manager already reports to the employee");
      }
      seen.add(next);
      next =
        (await this.prisma.employee.findFirst({
          where: { id: next, companyId },
          select: { managerId: true },
        }))?.managerId ?? null;
    }
  }

  private async assertBranch(companyId: string, branchId: string | null | undefined) {
    if (!branchId) return;
    const branch = await this.prisma.branch.findUnique({ where: { id: branchId } });
    if (!branch || branch.companyId !== companyId || branch.deletedAt) {
      throw new BadRequestException("Branch does not belong to the employee company");
    }
  }

  /** Minimal, non-secret snapshot recorded in audit before/after payloads. */
  private employeeSnapshot(employee: any) {
    return {
      employeeNumber: employee.employeeNumber,
      userId: employee.userId,
      jobTitle: employee.jobTitle,
      status: employee.employmentStatus,
    };
  }

  /**
   * Hire from the dialog: the person may not have an account yet.
   *
   * Creates the account in an invited state (no password, so it cannot sign in
   * until a reset), a membership in this company with the requested role, a
   * generated employee number and the employee row, all in one transaction.
   */
  async invite(companyId: string, actorId: string, data: any, access?: AccessContext) {
    const email = String(data.email ?? "").trim().toLowerCase();
    if (!email || !email.includes("@")) {
      throw new BadRequestException("email is required to invite an employee");
    }
    const jobTitle = String(data.jobTitle ?? "").trim();
    if (!jobTitle) {
      throw new BadRequestException("jobTitle is required to invite an employee");
    }

    // Before the email is looked up: a refusal must not depend on, or reveal,
    // whether the address has an account. Repeated inside each transaction.
    const { role, permissions: requestedPermissions } = this.requestedAccess(data);
    await this.policy.assertCanHire(this.prisma, companyId, actorId, role, requestedPermissions);

    const existingUser = await this.prisma.user.findUnique({
      where: { email },
      include: { memberships: true },
    });
    if (existingUser) {
      // Existing account: assigning an employee is a different operation from
      // inviting a brand-new person. Handle each case explicitly instead of a
      // blanket 409 so an existing member can be assigned right away.
      const existingEmployee = await this.prisma.employee.findFirst({
        where: { companyId, userId: existingUser.id, deletedAt: null },
      });
      if (existingEmployee) {
        throw new ConflictException(`${email} is already an employee in this company`);
      }
      const membershipHere = existingUser.memberships;
      if (membershipHere) {
        if (membershipHere.companyId !== companyId) {
          throw new ConflictException("This email cannot be added to this company");
        }
        // Already a member of this company: reuse the tested create path (it
        // generates the employee number, validates references and audits). A
        // pending/inactive seat from an earlier attempt is switched back on there,
        // together with the employee row.
        let departmentId = data.departmentId;
        if (!departmentId && data.department) {
          departmentId = await this.departmentIdFor(companyId, data.department);
        }
        return this.create(
          { ...data, userId: existingUser.id, companyId, departmentId },
          companyId,
          actorId,
          { reactivateMembership: membershipHere.status !== "ACTIVE" },
          access,
        );
      }
      // No membership at all: attach the existing account to this company
      // (membership + employee) in one seat-checked transaction.
      return this.attachExistingUser(existingUser.id, companyId, actorId, data, access);
    }

    const company = await this.prisma.company.findUnique({
      where: { id: companyId, deletedAt: null },
      select: { id: true, code: true, name: true, defaultCurrency: true },
    });
    if (!company) throw new NotFoundException("Company not found");
    this.assertSalary(data.salary);
    if (data.salaryEffectiveFrom && data.salaryEffectiveFrom.getTime() > Date.now()) {
      throw new BadRequestException("Salary effective date cannot be in the future");
    }
    await this.assertManager(companyId, data.managerId);
    await this.assertBranch(companyId, data.branchId);
    await assertTenantRefs(companyId, [
      { value: data.departmentId, model: this.prisma.department, label: "department", softDelete: true },
      { value: data.workLocationId, model: this.prisma.workLocation, label: "work location" },
    ]);

    const employeeNumber = await this.nextEmployeeNumber(companyId, company.code);
    const employmentStatus = String(data.employmentStatus ?? data.status ?? "ONBOARDING").toUpperCase();
    const workMode = data.workMode ? String(data.workMode).toUpperCase() : undefined;
    const joiningDate = data.joiningDate ? new Date(data.joiningDate) : new Date();
    if (Number.isNaN(joiningDate.getTime())) {
      throw new BadRequestException("joiningDate is not a valid date");
    }

    const namedDepartmentId = data.departmentId
      ? undefined
      : await this.departmentIdFor(companyId, data.department);

    if (access && this.scopes) {
      if (this.scopes.level(access, "people.employees") === "OWN") {
        throw new NotFoundException("Record not found or not available to you");
      }
      await this.scopes.assertLocationInScope(access, {
        branchId: data.branchId ?? null,
        departmentId: namedDepartmentId ?? null,
        country: data.country ?? null,
      });
    }

    // The account is created without a password, so the hire needs a one-time
    // setup link. Reuse PasswordResetToken: /auth/reset-password accepts it and
    // is already the public credential-setting endpoint. The raw token is
    // returned once to the admin (same trust level as an invite link) and only
    // its sha256 hash is stored.
    const setupToken = randomBytes(32).toString("hex");
    const setupTokenHash = createHash("sha256").update(setupToken).digest("hex");
    const setupTokenExpiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    const created = await this.prisma.$transaction(async (tx) => {
      await this.policy.assertCanHire(tx, companyId, actorId, role, requestedPermissions);
      // Hiring takes a seat: checked here, under the company row lock.
      await this.entitlements.assertSeatAvailable(tx, companyId);
      const user = await tx.user.create({
        data: {
          id: randomUUID(),
          email,
          name: [data.firstName, data.lastName].filter(Boolean).join(" ") || email,
          nameAr: [data.firstName, data.lastName].filter(Boolean).join(" ") || "",
          onboardingStatus: "invited",
          passwordHash: null,
        },
      });

      await tx.companyMembership.create({
        data: {
          userId: user.id,
          companyId,
          role,
          status: "ACTIVE",
          invitedByUserId: actorId,
          customPermissions: requestedPermissions,
        },
      });

      const employee = await tx.employee.create({
        data: {
          userId: user.id,
          companyId,
          employeeNumber,
          jobTitle,
          firstName: data.firstName ?? null,
          lastName: data.lastName ?? null,
          departmentId: data.departmentId ?? namedDepartmentId ?? null,
          branchId: data.branchId ?? null,
          joiningDate,
          employmentStatus: employmentStatus as any,
          workMode: (workMode as any) ?? null,
          workType: data.workType ?? null,
          phone: data.phone ?? null,
          jobTitleAr: data.jobTitleAr ?? "",
          managerId: data.managerId ?? null,
          country: data.country ?? null,
          salary: data.salary ?? null,
          salaryBasis: data.salaryBasis ?? "MONTHLY",
          paymentMethod: data.paymentMethod ?? "BANK_TRANSFER",
          currency: data.currency ?? company.defaultCurrency ?? "SAR",
          address: data.address ?? null,
          workLocationId: data.workLocationId ?? null,
          requireGps: data.requireGps ?? false,
          mandatoryGps: data.mandatoryGps ?? false,
          attendanceCheckMode: String(data.attendanceCheckMode ?? "FLEXIBLE").toUpperCase() as any,
          allowRemoteTimer: data.allowRemoteTimer ?? false,
        },
        include: { user: { select: { id: true, email: true, name: true, nameAr: true } }, department: true },
      });

      if (employee.salary !== null) {
        await tx.employeeSalaryHistory.create({
          data: {
            companyId,
            employeeId: employee.id,
            previousSalary: null,
            newSalary: employee.salary,
            salaryBasis: employee.salaryBasis,
            paymentMethod: employee.paymentMethod,
            currency: employee.currency,
            reason: "Starting salary",
            changedById: actorId,
            effectiveFrom: joiningDate,
          },
        });
      }

      await tx.passwordResetToken.create({
        data: {
          tokenHash: setupTokenHash,
          userId: user.id,
          expiresAt: setupTokenExpiresAt,
        },
      });

      return employee;
    });

    await this.auditService.record(companyId, actorId, {
      action: "EMPLOYEE_INVITED",
      resourceType: "Employee",
      resourceId: created.id,
      after: { email, employeeNumber, role, jobTitle },
    });

    return { ...created, setupToken };
  }

  /** EMP-0001 style, unique per company, skipping numbers already taken. */
  private async nextEmployeeNumber(companyId: string, companyCode: string | null): Promise<string> {
    const rows = await this.prisma.employee.findMany({
      where: { companyId },
      select: { employeeNumber: true },
    });
    // keep the numbering the company already uses (NK-0001, ...) instead of
    // starting a second series from the company code
    const prefixes = new Map<string, number>();
    for (const row of rows) {
      const match = /^([A-Z0-9]+)-(\d+)$/.exec((row.employeeNumber ?? "").toUpperCase());
      if (match) prefixes.set(match[1], (prefixes.get(match[1]) ?? 0) + 1);
    }
    const mostUsed = [...prefixes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    const prefix = mostUsed ?? ((companyCode ?? "EMP").toUpperCase().replace(/[^A-Z0-9]/g, "") || "EMP");
    const pattern = new RegExp(`^${prefix}-(\\d+)$`);
    const highest = rows.reduce((max, row) => {
      const match = pattern.exec((row.employeeNumber ?? "").toUpperCase());
      return match ? Math.max(max, Number(match[1])) : max;
    }, 0);
    for (let n = highest + 1; n < highest + 1000; n += 1) {
      const candidate = `${prefix}-${String(n).padStart(4, "0")}`;
      const taken = await this.prisma.employee.findUnique({ where: { employeeNumber: candidate } });
      if (!taken) return candidate;
    }
    throw new BadRequestException("Could not allocate an employee number");
  }

  async create(
    data: CreateEmployeeDto,
    requestingUserCompanyId: string,
    actorId?: string,
    options: { reactivateMembership?: boolean } = {},
    access?: AccessContext,
  ) {
    // The user can only create employees in their own company
    if (data.companyId !== requestingUserCompanyId) {
      throw new ForbiddenException("Cannot create an employee in a company you are not a member of");
    }
    // The member keeps the role they have; asking for a higher one is still refused.
    if (actorId) {
      const { role, permissions } = this.requestedAccess(data);
      await this.policy.assertCanHire(this.prisma, data.companyId, actorId, role, permissions);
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

    // A caller that leaves the number out still gets a usable record: the column is
    // required and unique, so it is generated here instead of failing the insert (or
    // reaching Prisma with an undefined key, which answers "Invalid value for 'where'").
    const employeeNumber =
      (data.employeeNumber ?? "").trim() || (await this.nextEmployeeNumber(data.companyId, company.code));
    const existing = await this.prisma.employee.findUnique({ where: { employeeNumber } });
    if (existing) {
      throw new BadRequestException("Employee number already exists");
    }

    // Without a userId the lookup below has no key at all and Prisma answers
    // with "Invalid value for 'where'", which is not a sentence for a person.
    if (!data.userId) {
      throw new BadRequestException({
        message: "اختار الحساب اللي هيتسجل كموظف",
        code: "EMPLOYEE_USER_REQUIRED",
        field: "userId",
      });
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

    // Resolve a named department before any scope decision so the destination is
    // checked against the real department id, not a name.
    let departmentId = data.departmentId;
    if (!departmentId && data.department) {
      departmentId = await this.departmentIdFor(data.companyId, data.department);
    }

    const existingEmployee = await this.prisma.employee.findFirst({
      where: { userId: data.userId, companyId: data.companyId, deletedAt: null },
      select: { id: true, userId: true, branchId: true, departmentId: true, country: true },
    });

    // Scope enforcement: the actor may only create an employee within their
    // authorized data scope, and the destination branch/department/country must
    // also be inside it. An existing employee is checked by user and location; a
    // brand-new hire has no row yet, so the destination is checked directly.
    if (access && this.scopes) {
      if (existingEmployee) {
        await this.scopes.assertEmployeeMoveInScope(access, existingEmployee, {
          branchId: data.branchId ?? existingEmployee.branchId,
          departmentId: departmentId ?? existingEmployee.departmentId,
          country: data.country ?? existingEmployee.country,
        });
      } else {
        if (this.scopes.level(access, "people.employees") === "OWN") {
          throw new NotFoundException("Record not found or not available to you");
        }
        await this.scopes.assertLocationInScope(access, {
          branchId: data.branchId ?? null,
          departmentId: departmentId ?? null,
          country: data.country ?? null,
        });
      }
    }

    const existingByUser = await this.prisma.employee.findUnique({ where: { userId: data.userId } });
    if (existingByUser) {
      throw new ConflictException({
        message: "الموظف ده متسجل بالفعل",
        code: "EMPLOYEE_ALREADY_EXISTS",
      });
    }

    await assertTenantRefs(data.companyId, [
      { value: data.departmentId, model: this.prisma.department, label: "department", softDelete: true },
      { value: data.workLocationId, model: this.prisma.workLocation, label: "work location" },
    ]);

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
      const createEmployee = (db: Pick<PrismaService, "employee">) => db.employee.create({
        data: {
          userId: data.userId,
          companyId: data.companyId,
          branchId: data.branchId ?? null,
          departmentId: departmentId ?? null,
          employeeNumber,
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
          salaryBasis: data.salaryBasis ?? "MONTHLY",
          paymentMethod: data.paymentMethod ?? "BANK_TRANSFER",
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
          manager: { omit: { salary: true } }
        },
      });
      const created = options.reactivateMembership && actorId
        ? await this.prisma.$transaction(async (tx) => {
            await this.reactivateMembership(tx, data.companyId, actorId, data.userId);
            return createEmployee(tx);
          })
        : await createEmployee(this.prisma);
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

  /** Switches a suspended or removed membership back on, if the actor may. */
  private async reactivateMembership(
    tx: Prisma.TransactionClient,
    companyId: string,
    actorId: string,
    userId: string,
  ): Promise<void> {
    await this.policy.lockMembers(tx, companyId, [actorId, userId]);
    const target = await this.policy.loadMember(tx, companyId, userId);
    if (!target) throw new NotFoundException("User not found");
    if (target.status === "ACTIVE") return;
    await this.policy.assertCanReactivateByHire(tx, companyId, actorId, target);
    await tx.companyMembership.update({
      where: { id: target.membershipId },
      data: { status: "ACTIVE" },
    });
  }

  /**
   * Link a platform account that has no membership yet to this company.
   *
   * The hire dialog sends an email with no userId; when that email already has
   * an account (signed up before, or created by another flow) the account must
   * be attached instead of rejected. One transaction: seat check, membership
   * (reactivated when a stale one exists) and the employee row.
   */
  private async attachExistingUser(
    userId: string,
    companyId: string,
    actorId: string,
    data: any,
    access?: AccessContext,
  ) {
    const company = await this.prisma.company.findUnique({
      where: { id: companyId, deletedAt: null },
      select: { id: true, code: true },
    });
    if (!company) throw new NotFoundException("Company not found");

    const { role, permissions: requestedPermissions } = this.requestedAccess(data);

    const jobTitle = String(data.jobTitle ?? "").trim();
    if (!jobTitle) {
      throw new BadRequestException(
        "jobTitle is required to attach an employee",
      );
    }

    const employmentStatus = String(
      data.employmentStatus ?? data.status ?? "ONBOARDING",
    ).toUpperCase();
    const workMode = data.workMode
      ? String(data.workMode).toUpperCase()
      : undefined;
    const joiningDate = data.joiningDate
      ? new Date(data.joiningDate)
      : new Date();
    if (Number.isNaN(joiningDate.getTime())) {
      throw new BadRequestException("joiningDate is not a valid date");
    }

    let departmentId = data.departmentId;
    if (!departmentId && data.department) {
      departmentId = await this.departmentIdFor(companyId, data.department);
    }

    await assertTenantRefs(companyId, [
      {
        value: departmentId,
        model: this.prisma.department,
        label: "department",
        softDelete: true,
      },
      {
        value: data.workLocationId,
        model: this.prisma.workLocation,
        label: "work location",
      },
    ]);

    if (data.branchId) {
      const branch = await this.prisma.branch.findUnique({
        where: { id: data.branchId },
      });
      if (!branch || branch.companyId !== companyId || branch.deletedAt) {
        throw new BadRequestException(
          "Branch does not belong to the employee company",
        );
      }
    }

    if (data.managerId) {
      const manager = await this.prisma.employee.findFirst({
        where: { id: data.managerId, companyId, deletedAt: null },
        select: { id: true },
      });
      if (!manager) {
        throw new BadRequestException(
          "Manager does not belong to the employee company",
        );
      }
    }

    if (access && this.scopes) {
      if (this.scopes.level(access, "people.employees") === "OWN") {
        throw new NotFoundException("Record not found or not available to you");
      }
      await this.scopes.assertLocationInScope(access, {
        branchId: data.branchId ?? null,
        departmentId: departmentId ?? null,
        country: data.country ?? null,
      });
    }

    const employeeNumber = await this.nextEmployeeNumber(
      companyId,
      company.code,
    );

    try {
      const created = await this.prisma.$transaction(async (tx) => {
        await this.policy.assertCanHire(tx, companyId, actorId, role, requestedPermissions);
        // Hiring takes a seat: checked here, under the company row lock.
        await this.entitlements.assertSeatAvailable(tx, companyId);
        // Always a new membership. If one appeared since the lookup, the unique
        // userId refuses the insert instead of overwriting that member's role.
        await tx.companyMembership.create({
          data: {
            userId,
            companyId,
            role,
            status: "ACTIVE",
            invitedByUserId: actorId,
            customPermissions: requestedPermissions,
          },
        });

        return tx.employee.create({
          data: {
            userId,
            companyId,
            employeeNumber,
            jobTitle,
            jobTitleAr: data.jobTitleAr ?? "",
            firstName: data.firstName ?? null,
            lastName: data.lastName ?? null,
            avatarUrl: data.avatarUrl ?? null,
            departmentId: departmentId ?? null,
            branchId: data.branchId ?? null,
            managerId: data.managerId ?? null,
            country: data.country ?? null,
            workMode: (workMode as any) ?? null,
            joiningDate,
            salary: data.salary ?? null,
            salaryBasis: data.salaryBasis ?? "MONTHLY",
            paymentMethod: data.paymentMethod ?? "BANK_TRANSFER",
            currency: data.currency ?? "SAR",
            phone: data.phone ?? null,
            address: data.address ?? null,
            workLocationId: data.workLocationId ?? null,
            requireGps: data.requireGps ?? false,
            mandatoryGps: data.mandatoryGps ?? false,
            workType: data.workType ?? null,
            attendanceCheckMode: String(
              data.attendanceCheckMode ?? "FLEXIBLE",
            ).toUpperCase() as any,
            allowRemoteTimer: data.allowRemoteTimer ?? false,
          },
          include: {
            user: {
              select: { id: true, email: true, name: true, nameAr: true },
            },
            department: true,
          },
        });
      });
      await this.auditService.record(companyId, actorId, {
        action: "EMPLOYEE_CREATED",
        resourceType: "Employee",
        resourceId: created.id,
        after: {
          email: data.email ?? null,
          employeeNumber: created.employeeNumber,
          userId,
          role,
        },
      });
      return created;
    } catch (error: any) {
      if (
        error?.code === "P2002" ||
        error?.message?.includes("Unique constraint")
      ) {
        throw new ConflictException(
          `${data.email ?? userId} is already an employee in this company`,
        );
      }
      throw error;
    }
  }

  async findAll(companyId: string, access?: AccessContext) {
    const scopeWhere = access && this.scopes
      ? await this.scopes.where(access, "people.employees", "userId")
      : null;
    const baseWhere = { companyId, deletedAt: null };
    const where = scopeWhere ? { AND: [baseWhere, scopeWhere] } : baseWhere;
    const employees = await this.prisma.employee.findMany({
      where,
      include: { 
        user: { select: { id: true, email: true, name: true, nameAr: true, avatar: true, isPlatformAdmin: true, platformRole: true, createdAt: true, updatedAt: true, memberships: { select: { role: true, status: true } } } },
        company: true, 
        branch: true, 
        department: true, 
        manager: { omit: { salary: true } },
        workLocations: { include: { workLocation: true } },
        skills: { select: { name: true, level: true }, orderBy: { level: "desc" } }
      },
    });
    return employees.map((employee) =>
      employee.manager && employee.manager.companyId !== employee.companyId
        ? { ...employee, manager: null }
        : employee,
    );
  }

  async findOne(id: string, companyId: string, access?: AccessContext) {
    const scopeWhere = access && this.scopes
      ? await this.scopes.where(access, "people.employees", "userId")
      : null;
    const baseWhere = { id, companyId };
    const where = scopeWhere ? { AND: [baseWhere, scopeWhere] } : baseWhere;
    const employee = await this.prisma.employee.findFirst({
      where,
      include: { 
        user: { select: { id: true, email: true, name: true, nameAr: true, avatar: true, isPlatformAdmin: true, platformRole: true, createdAt: true, updatedAt: true, memberships: { select: { role: true, status: true } } } },
        company: true, 
        branch: true, 
        department: true, 
        manager: { omit: { salary: true } },
        workLocations: { include: { workLocation: true } },
        skills: { select: { name: true, level: true }, orderBy: { level: "desc" } }
      },
    });
    if (!employee || employee.deletedAt) {
      throw new NotFoundException("Employee not found");
    }
    return {
      ...employee,
      manager:
        employee.manager?.companyId === employee.companyId
          ? employee.manager
          : null,
    };
  }

  async update(id: string, data: UpdateEmployeeDto, companyId: string, actorId?: string, access?: AccessContext) {
    const employee = await this.prisma.employee.findFirst({
      where: { id, companyId },
    });
    if (!employee || employee.deletedAt) {
      throw new NotFoundException("Employee not found");
    }

    // Scope enforcement: the actor may only update an employee within their
    // authorized data scope, and any branch/department/country reassignment must
    // stay inside that scope.
    const requestedDepartmentId =
      data.departmentId !== undefined
        ? data.departmentId
        : data.department?.trim()
          ? await this.departmentIdFor(companyId, data.department)
          : undefined;
    if (access && this.scopes) {
      await this.scopes.assertEmployeeMoveInScope(
        access,
        employee,
        {
          branchId: data.branchId === undefined ? employee.branchId : data.branchId,
          departmentId: requestedDepartmentId === undefined ? employee.departmentId : requestedDepartmentId,
          country: data.country === undefined ? employee.country : data.country,
        },
      );
    }

    this.assertSalary(data.salary);
    await this.assertBranch(companyId, data.branchId);
    await this.assertManager(companyId, data.managerId, id);

    if (requestedDepartmentId) {
      await assertTenantRefs(companyId, [
        { value: requestedDepartmentId, model: this.prisma.department, label: "department", softDelete: true },
      ]);
    }
    const skills = data.skills === undefined ? undefined : this.normalizeSkills(data.skills);
    if (data.salaryEffectiveFrom && data.salaryEffectiveFrom.getTime() > Date.now()) {
      throw new BadRequestException("Salary effective date cannot be in the future");
    }

    const before = this.employeeSnapshot(employee);
    const apply = (db: Pick<PrismaService, "employee">) => db.employee.update({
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
        ...(requestedDepartmentId !== undefined && { departmentId: requestedDepartmentId || null }),
        ...(data.workType !== undefined && { workType: data.workType ?? null }),
        ...(data.attendanceCheckMode !== undefined && {
          attendanceCheckMode: data.attendanceCheckMode.toUpperCase(),
        }),
        ...(data.allowRemoteTimer !== undefined && { allowRemoteTimer: data.allowRemoteTimer }),
        ...(data.employmentStatus !== undefined && { employmentStatus: data.employmentStatus as any }),
        ...(data.salary !== undefined && { salary: data.salary }),
        ...(data.salaryBasis !== undefined && { salaryBasis: data.salaryBasis }),
        ...(data.paymentMethod !== undefined && { paymentMethod: data.paymentMethod }),
        ...(data.currency !== undefined && { currency: data.currency }),
        ...(data.phone !== undefined && { phone: data.phone }),
        ...(data.address !== undefined && { address: data.address }),
      } as any,
    });
    const payChanged =
      (data.salary !== undefined && data.salary !== employee.salary) ||
      (data.currency !== undefined && data.currency !== employee.currency) ||
      (data.salaryBasis !== undefined && data.salaryBasis !== employee.salaryBasis) ||
      (data.paymentMethod !== undefined && data.paymentMethod !== employee.paymentMethod);
    const updated =
      payChanged || skills
        ? await this.prisma.$transaction(async (tx) => {
            const row = await apply(tx as never);
            if (payChanged) {
              await tx.employeeSalaryHistory.create({
                data: {
                  companyId,
                  employeeId: id,
                  previousSalary: employee.salary,
                  newSalary: row.salary,
                  currency: row.currency,
                  salaryBasis: row.salaryBasis,
                  paymentMethod: row.paymentMethod,
                  reason: data.salaryChangeReason?.trim() || null,
                  changedById: actorId ?? "system",
                  ...(data.salaryEffectiveFrom && { effectiveFrom: data.salaryEffectiveFrom }),
                },
              });
            }
            if (skills) {
              await tx.employeeSkill.deleteMany({ where: { employeeId: id, companyId } });
              if (skills.length > 0) {
                await tx.employeeSkill.createMany({
                  data: skills.map((skill) => ({ ...skill, companyId, employeeId: id })),
                });
              }
            }
            return row;
          })
        : await apply(this.prisma);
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

  private normalizeSkills(skills: Array<{ name: string; level: number }>) {
    const byKey = new Map<string, { name: string; nameKey: string; level: number }>();
    for (const skill of skills) {
      const name = String(skill?.name ?? "").trim().replace(/\s+/g, " ");
      if (!name || name.length > 80) {
        throw new BadRequestException("A skill name must contain 1 to 80 characters");
      }
      if (!Number.isInteger(skill.level) || skill.level < 0 || skill.level > 100) {
        throw new BadRequestException("A skill level must be between 0 and 100");
      }
      const nameKey = name.toLowerCase();
      if (byKey.has(nameKey)) throw new BadRequestException(`Skill "${name}" is listed twice`);
      byKey.set(nameKey, { name, nameKey, level: skill.level });
    }
    return [...byKey.values()];
  }

  async remove(id: string, companyId: string, actorId?: string, access?: AccessContext) {
    const employee = await this.prisma.employee.findFirst({
      where: { id, companyId },
    });
    if (!employee || employee.deletedAt) {
      throw new NotFoundException("Employee not found");
    }

    // Scope enforcement: the actor may only remove an employee within their authorized data scope.
    if (access && this.scopes) {
      await this.scopes.assertInScope(access, "people.employees", "userId", employee.userId);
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
      select: { user: { select: { email: true } } },
    });
    const needle = email.trim().toLowerCase();
    const exists = employees.some((e) => (e.user?.email ?? "").toLowerCase() === needle);
    // Distinguish "already an employee here" (isTaken) from "has a platform
    // account somewhere" (hasAccount) so the caller can route an existing user
    // to the assign-existing flow instead of re-inviting them.
    const user = await this.prisma.user.findFirst({
      where: { email: needle, deletedAt: null },
      select: { id: true },
    });
    return { email, exists, isTaken: exists, hasAccount: !!user };
  }
}

