import "reflect-metadata";
import { ForbiddenException, NotFoundException } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { PermissionsGuard } from "../auth/guards/permissions.guard";
import { PERMISSIONS_KEY } from "../auth/decorators/require-permission.decorator";
import { BranchesController } from "../branches/branches.controller";
import { CompaniesController } from "../companies/companies.controller";
import { InvoicesController } from "../finance/invoices.controller";
import { AttendanceController } from "../hr/attendance.controller";
import { EmployeesController } from "../hr/employees.controller";
import { LeaveRequestsController } from "../hr/leave-requests.controller";

/**
 * WP-SaaS-03: Controller Authorization & RBAC Unit Tests
 *
 * Covers all six audited controllers:
 * 1. BranchesController
 * 2. CompaniesController
 * 3. InvoicesController
 * 4. AttendanceController
 * 5. EmployeesController
 * 6. LeaveRequestsController
 *
 * Verifies:
 * - ADMIN/SUPER_ADMIN can perform permitted administrative operations.
 * - EMPLOYEE cannot perform administrative operations (create/update/delete branch, company, invoice, employee).
 * - VIEWER cannot perform write operations or access non-permitted portals (e.g. billing).
 * - Unauthorized callers receive 403 Forbidden.
 * - Cross-tenant resource access is rejected.
 * - Self-service operations (attendance recording/viewing, own leave request submission/viewing) remain functional.
 * - Self-approval of leave requests is strictly prohibited.
 * - Sensitive salary fields are masked for users lacking management permissions.
 * - Company deletion is restricted to administrative roles.
 */
describe("WP-SaaS-03: Controller Authorization & RBAC", () => {
  const companyA = "company-aaa";
  const companyB = "company-bbb";

  const userAdmin = {
    userId: "user-admin",
    id: "user-admin",
    companyId: companyA,
    role: "ADMIN",
    isPlatformAdmin: false,
    permissions: [
      "company.view",
      "company.manage",
      "users.manage_roles",
      "portals.billing",
      "people.view",
      "people.manage_employees",
      "people.approve_leave",
      "people.view_all_attendance",
      "people.correct_attendance",
      "finance.invoices.manage",
      "finance.payments.manage",
    ],
  };

  const userEmployee = {
    userId: "user-emp",
    id: "user-emp",
    companyId: companyA,
    role: "EMPLOYEE",
    isPlatformAdmin: false,
    permissions: ["company.view", "portals.billing", "people.view"],
  };

  const userViewer = {
    userId: "user-view",
    id: "user-view",
    companyId: companyA,
    role: "VIEWER",
    isPlatformAdmin: false,
    permissions: ["company.view"],
  };

  const makePrismaMock = (rolePermissionsMap: Record<string, string[]>) => {
    const memberships: Record<string, any> = {
      "user-admin": {
        userId: "user-admin",
        companyId: companyA,
        role: "ADMIN",
        status: "ACTIVE",
        company: { id: companyA, deletedAt: null },
      },
      "user-emp": {
        userId: "user-emp",
        companyId: companyA,
        role: "EMPLOYEE",
        status: "ACTIVE",
        company: { id: companyA, deletedAt: null },
      },
      "user-view": {
        userId: "user-view",
        companyId: companyA,
        role: "VIEWER",
        status: "ACTIVE",
        company: { id: companyA, deletedAt: null },
      },
    };

    return {
      companyMembership: {
        findUnique: jest.fn(async ({ where }: any) => memberships[where.userId] || null),
      },
      // The guard closes a tenant whose subscription lapsed before it looks at
      // atoms, so the mock needs a live one or every case throws.
      subscription: {
        findUnique: jest.fn(async () => ({
          status: "ACTIVE",
          currentPeriodEnd: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
          trialEndsAt: null,
        })),
      },
      rolePermission: {
        findMany: jest.fn(async ({ where }: any) => {
          const atoms = rolePermissionsMap[where.role] || [];
          return atoms.map((atom) => ({ permission: { atom } }));
        }),
      },
    } as any;
  };

  const roleGrants: Record<string, string[]> = {
    ADMIN: [
      "company.view",
      "company.manage",
      "users.manage_roles",
      "portals.billing",
      "people.view",
      "people.manage_employees",
      "people.approve_leave",
      "people.view_all_attendance",
      "people.correct_attendance",
      "finance.invoices.manage",
      "finance.payments.manage",
    ],
    EMPLOYEE: ["company.view", "portals.billing", "people.view"],
    VIEWER: ["company.view"],
  };

  const prismaMock = makePrismaMock(roleGrants);
  const reflector = new Reflector();
  const guard = new PermissionsGuard(reflector, prismaMock);

  const executeGuard = async (controller: any, methodName: string, user: any) => {
    const handler = controller[methodName];
    const targetClass = controller.constructor;
    const request: any = { user };
    const context: any = {
      switchToHttp: () => ({ getRequest: () => request }),
      getHandler: () => handler,
      getClass: () => targetClass,
    };
    return guard.canActivate(context);
  };

  describe("1. BranchesController", () => {
    let controller: BranchesController;
    let service: any;

    beforeEach(() => {
      service = {
        create: jest.fn().mockResolvedValue({ id: "branch-1", name: "Main" }),
        findAll: jest.fn().mockResolvedValue([{ id: "branch-1", name: "Main" }]),
        findOne: jest.fn().mockResolvedValue({ id: "branch-1", name: "Main" }),
        update: jest.fn().mockResolvedValue({ id: "branch-1", name: "Updated" }),
        remove: jest.fn().mockResolvedValue({ id: "branch-1" }),
      };
      controller = new BranchesController(service);
    });

    it("allows ADMIN with company.manage to create, update, and remove branches", async () => {
      await expect(executeGuard(controller, "create", userAdmin)).resolves.toBe(true);
      await expect(executeGuard(controller, "update", userAdmin)).resolves.toBe(true);
      await expect(executeGuard(controller, "remove", userAdmin)).resolves.toBe(true);

      const res = await controller.create({ companyId: companyA, name: "Main" }, userAdmin);
      expect(res.data.name).toBe("Main");
    });

    it("DENIES EMPLOYEE from creating, updating, or removing branches", async () => {
      await expect(executeGuard(controller, "create", userEmployee)).rejects.toThrow(
        "Missing permissions: company.manage",
      );
      await expect(executeGuard(controller, "update", userEmployee)).rejects.toThrow(
        "Missing permissions: company.manage",
      );
      await expect(executeGuard(controller, "remove", userEmployee)).rejects.toThrow(
        "Missing permissions: company.manage",
      );
    });

    it("allows EMPLOYEE with company.view to list own branches, rejects cross-tenant", async () => {
      await expect(executeGuard(controller, "findAll", userEmployee)).resolves.toBe(true);
      const res = await controller.findAll(companyA, userEmployee);
      expect(res.data).toHaveLength(1);

      // Cross-tenant attempt
      await expect(controller.findAll(companyB, userEmployee)).rejects.toThrow(
        "Cannot view branches of another company",
      );
    });
  });

  describe("2. CompaniesController", () => {
    let controller: CompaniesController;
    let service: any;

    beforeEach(() => {
      service = {
        create: jest.fn().mockResolvedValue({ id: "company-new", name: "New Co" }),
        findAll: jest.fn().mockResolvedValue([{ id: companyA, name: "Company A" }]),
        findOne: jest.fn().mockResolvedValue({ id: companyA, name: "Company A" }),
        update: jest.fn().mockResolvedValue({ id: companyA, name: "Updated Co" }),
        remove: jest.fn().mockResolvedValue({ id: companyA }),
        getMemberships: jest.fn().mockResolvedValue([{ id: "m-1", role: "ADMIN" }]),
      };
      controller = new CompaniesController(service);
    });

    it("ALLOWS onboarding (POST /companies) via @AllowNoMembership without active company membership", async () => {
      const newUser = { userId: "user-unonboarded", isPlatformAdmin: false };
      await expect(executeGuard(controller, "create", newUser)).resolves.toBe(true);
      const res = await controller.create({ name: "New Co" }, newUser);
      expect(res.name).toBe("New Co");
    });

    it("allows ADMIN with company.manage to update and remove company", async () => {
      await expect(executeGuard(controller, "update", userAdmin)).resolves.toBe(true);
      await expect(executeGuard(controller, "remove", userAdmin)).resolves.toBe(true);
      const res = await controller.remove(companyA, userAdmin);
      expect(res.removed).toBe(true);
    });

    it("DENIES ordinary EMPLOYEE from updating or removing company", async () => {
      await expect(executeGuard(controller, "update", userEmployee)).rejects.toThrow(
        "Missing permissions: company.manage",
      );
      await expect(executeGuard(controller, "remove", userEmployee)).rejects.toThrow(
        "Missing permissions: company.manage",
      );
    });

    it("DENIES EMPLOYEE from listing company memberships; allows ADMIN", async () => {
      await expect(executeGuard(controller, "getMemberships", userEmployee)).rejects.toThrow(
        "Missing permissions: company.manage",
      );
      await expect(executeGuard(controller, "getMemberships", userAdmin)).resolves.toBe(true);

      // Cross-tenant membership inspection rejected
      await expect(controller.getMemberships(companyB, userAdmin)).rejects.toThrow(
        "Cannot view memberships of another company",
      );
    });
  });

  describe("3. InvoicesController", () => {
    let controller: InvoicesController;
    let service: any;

    beforeEach(() => {
      service = {
        create: jest.fn().mockResolvedValue({ id: "inv-1", invoiceNumber: "INV-101" }),
        findAll: jest.fn().mockResolvedValue([{ id: "inv-1", invoiceNumber: "INV-101" }]),
        findOne: jest.fn().mockResolvedValue({ id: "inv-1", invoiceNumber: "INV-101" }),
        update: jest.fn().mockResolvedValue({ id: "inv-1", invoiceNumber: "INV-101" }),
        remove: jest.fn().mockResolvedValue({ id: "inv-1" }),
      };
      controller = new InvoicesController(service);
    });

    it("allows ADMIN with company.manage to create, update, and delete invoices", async () => {
      await expect(executeGuard(controller, "create", userAdmin)).resolves.toBe(true);
      await expect(executeGuard(controller, "update", userAdmin)).resolves.toBe(true);
      await expect(executeGuard(controller, "remove", userAdmin)).resolves.toBe(true);

      const res = await controller.create({ invoiceNumber: "INV-101", companyId: companyA }, userAdmin);
      expect(res.invoiceNumber).toBe("INV-101");
    });

    it("DENIES ordinary EMPLOYEE from creating, updating, or deleting invoices", async () => {
      await expect(executeGuard(controller, "create", userEmployee)).rejects.toThrow(
        "Missing permissions: finance.invoices.manage",
      );
      await expect(executeGuard(controller, "update", userEmployee)).rejects.toThrow(
        "Missing permissions: finance.invoices.manage",
      );
      await expect(executeGuard(controller, "remove", userEmployee)).rejects.toThrow(
        "Missing permissions: finance.invoices.manage",
      );
    });

    it("DENIES VIEWER lacking portals.billing from viewing invoices", async () => {
      await expect(executeGuard(controller, "findAll", userViewer)).rejects.toThrow(
        "Missing permissions: portals.billing",
      );
      await expect(executeGuard(controller, "findOne", userViewer)).rejects.toThrow(
        "Missing permissions: portals.billing",
      );
    });

    it("allows EMPLOYEE with portals.billing to read invoices", async () => {
      await expect(executeGuard(controller, "findAll", userEmployee)).resolves.toBe(true);
      const res = await controller.findAll(userEmployee);
      expect(res).toHaveLength(1);
    });
  });

  describe("4. AttendanceController", () => {
    let controller: AttendanceController;
    let service: any;

    const empRecordSelf = { id: "emp-self", userId: "user-emp", companyId: companyA };
    const empRecordOther = { id: "emp-other", userId: "user-other", companyId: companyA };

    beforeEach(() => {
      service = {
        findEmployeeByUserId: jest.fn(async (userId: string) => {
          if (userId === "user-emp") return empRecordSelf;
          return null;
        }),
        create: jest.fn(async (dto: any, companyId: string, caller: any) => {
          if (dto.employeeId !== empRecordSelf.id && !caller.permissions?.includes("people.correct_attendance")) {
            throw new ForbiddenException("Cannot record attendance for another employee without people.correct_attendance");
          }
          return { id: "att-1", employeeId: dto.employeeId, companyId };
        }),
        findAll: jest.fn().mockResolvedValue([{ id: "att-1", employeeId: "emp-self" }]),
        findOne: jest.fn().mockResolvedValue({ id: "att-1", employee: { userId: "user-emp" } }),
        update: jest.fn().mockResolvedValue({ id: "att-1", status: "present" }),
      };
      controller = new AttendanceController(service);
    });

    it("allows employee self-attendance creation (recording attendance for self)", async () => {
      await expect(executeGuard(controller, "create", userEmployee)).resolves.toBe(true);
      const res = await controller.create(
        { employeeId: "emp-self", companyId: companyA },
        userEmployee,
      );
      expect(res.employeeId).toBe("emp-self");
    });

    it("DENIES employee from recording attendance for other employees without permission", async () => {
      await expect(
        controller.create({ employeeId: "emp-other", companyId: companyA }, userEmployee),
      ).rejects.toThrow("Cannot record attendance for another employee");
    });

    it("allows ADMIN with people.correct_attendance to record attendance for any employee", async () => {
      const res = await controller.create(
        { employeeId: "emp-other", companyId: companyA },
        userAdmin,
      );
      expect(res.employeeId).toBe("emp-other");
    });

    it("restricts regular employee to viewing only their own attendance", async () => {
      // Employee queries their own attendance
      const res = await controller.findAll(userEmployee, "emp-self");
      expect(res).toHaveLength(1);

      // Employee tries to query someone else's attendance
      await expect(controller.findAll(userEmployee, "emp-other")).rejects.toThrow(
        "Cannot view another employee's attendance without people.view_all_attendance",
      );
    });

    it("DENIES regular employee from modifying attendance; allows ADMIN", async () => {
      await expect(executeGuard(controller, "update", userEmployee)).rejects.toThrow(
        "Missing permissions: people.correct_attendance",
      );
      await expect(executeGuard(controller, "update", userAdmin)).resolves.toBe(true);
    });
  });

  describe("5. EmployeesController", () => {
    let controller: EmployeesController;
    let service: any;

    const allEmployees = [
      { id: "e-1", userId: "user-emp", name: "Emp Self", salary: 8000, companyId: companyA },
      { id: "e-2", userId: "user-other", name: "Emp Other", salary: 15000, companyId: companyA },
    ];

    beforeEach(() => {
      service = {
        create: jest.fn().mockResolvedValue({ id: "e-3", name: "New Emp" }),
        findAll: jest.fn().mockResolvedValue([...allEmployees]),
        findOne: jest.fn(async (id: string) => allEmployees.find((e) => e.id === id)),
        update: jest.fn().mockResolvedValue({ id: "e-1", name: "Updated" }),
        remove: jest.fn().mockResolvedValue({ id: "e-1" }),
      };
      controller = new EmployeesController(service);
    });

    it("DENIES EMPLOYEE from creating, updating, or removing employees", async () => {
      await expect(executeGuard(controller, "create", userEmployee)).rejects.toThrow(
        "Missing permissions: people.manage_employees",
      );
      await expect(executeGuard(controller, "update", userEmployee)).rejects.toThrow(
        "Missing permissions: people.manage_employees",
      );
      await expect(executeGuard(controller, "remove", userEmployee)).rejects.toThrow(
        "Missing permissions: people.manage_employees",
      );
    });

    it("allows ADMIN with people.manage_employees to create, update, and remove employees", async () => {
      await expect(executeGuard(controller, "create", userAdmin)).resolves.toBe(true);
      await expect(executeGuard(controller, "update", userAdmin)).resolves.toBe(true);
      await expect(executeGuard(controller, "remove", userAdmin)).resolves.toBe(true);
    });

    it("MASKS salary of other employees when viewed by an employee without management permissions", async () => {
      const res = await controller.findAll(userEmployee);
      const selfEmp = res.find((e: any) => e.id === "e-1");
      const otherEmp = res.find((e: any) => e.id === "e-2");

      expect(selfEmp?.salary).toBe(8000); // Own salary visible
      expect(otherEmp?.salary).toBeNull(); // Other's salary masked
    });

    it("PRESERVES salary visibility for ADMIN with people.manage_employees", async () => {
      const res = await controller.findAll(userAdmin);
      const otherEmp = res.find((e: any) => e.id === "e-2");
      expect(otherEmp?.salary).toBe(15000);
    });
  });

  describe("6. LeaveRequestsController", () => {
    let controller: LeaveRequestsController;
    let service: any;

    const callerEmp = { id: "emp-caller", userId: "user-emp", companyId: companyA };
    const otherEmp = { id: "emp-other", userId: "user-other", companyId: companyA };

    beforeEach(() => {
      service = {
        findEmployeeByUserId: jest.fn(async (userId: string) => {
          if (userId === "user-emp") return callerEmp;
          return null;
        }),
        create: jest.fn(async (dto: any, companyId: string, caller: any) => {
          if (dto.employeeId !== callerEmp.id && !caller.permissions?.includes("people.manage_employees")) {
            throw new ForbiddenException("Cannot create a leave request for another employee");
          }
          return { id: "lr-1", employeeId: dto.employeeId, status: "PENDING" };
        }),
        findAll: jest.fn().mockResolvedValue([{ id: "lr-1", employeeId: "emp-caller" }]),
        findOne: jest.fn().mockResolvedValue({ id: "lr-1", employee: { userId: "user-emp" } }),
        update: jest.fn(async (id: string, dto: any, approverUserId: string) => {
          // Invariant: Self-approval prohibited
          if (approverUserId === "user-emp") {
            throw new ForbiddenException("Cannot approve or reject your own leave request");
          }
          return { id, status: dto.status, approvedById: approverUserId };
        }),
      };
      controller = new LeaveRequestsController(service);
    });

    it("allows employee self-service leave request creation", async () => {
      await expect(executeGuard(controller, "create", userEmployee)).resolves.toBe(true);
      const res = await controller.create(
        { employeeId: "emp-caller", companyId: companyA, type: "ANNUAL", reason: "Vacation" },
        userEmployee,
      );
      expect(res.status).toBe("PENDING");
    });

    it("DENIES employee from submitting leave requests for other employees", async () => {
      await expect(
        controller.create(
          { employeeId: "emp-other", companyId: companyA, type: "ANNUAL", reason: "Vacation" },
          userEmployee,
        ),
      ).rejects.toThrow("Cannot create a leave request for another employee");
    });

    it("restricts employee to viewing only their own leave requests", async () => {
      // Querying own leave requests
      const res = await controller.findAll(userEmployee, "emp-caller");
      expect(res).toHaveLength(1);

      // Querying another employee's leave requests
      await expect(controller.findAll(userEmployee, "emp-other")).rejects.toThrow(
        "Cannot view another employee's leave requests",
      );
    });

    it("DENIES employee lacking people.approve_leave from approving requests", async () => {
      await expect(executeGuard(controller, "update", userEmployee)).rejects.toThrow(
        "Missing permissions: people.approve_leave",
      );
    });

    it("PROHIBITS self-approval of leave requests even if user has approve permission", async () => {
      // User with approve permission attempting to approve their own request
      const userApproverSelf = {
        ...userAdmin,
        userId: "user-emp", // Same userId as the request owner
        id: "user-emp",
      };

      await expect(
        controller.update("lr-1", { status: "APPROVED" }, userApproverSelf),
      ).rejects.toThrow("Cannot approve or reject your own leave request");
    });

    it("ALLOWS manager/admin to approve other employees' leave requests", async () => {
      await expect(executeGuard(controller, "update", userAdmin)).resolves.toBe(true);
      const res = await controller.update("lr-1", { status: "APPROVED" }, userAdmin);
      expect(res.status).toBe("APPROVED");
      expect(res.approvedById).toBe("user-admin");
    });
  });

  describe("7. Authentication & Role Boundaries (401/403 & VIEWER restrictions)", () => {
    it("UNAUTHENTICATED caller receives 401 via JwtAuthGuard handleRequest", () => {
      const jwtGuard = new (require("../auth/guards/jwt-auth.guard").JwtAuthGuard)();
      expect(() => (jwtGuard as any).handleRequest(null, false, new Error("No auth token"))).toThrow();
    });

    it("UNAUTHENTICATED caller receives 403 when reaching PermissionsGuard without user", async () => {
      const handler = () => undefined;
      const context: any = {
        switchToHttp: () => ({ getRequest: () => ({}) }),
        getHandler: () => handler,
        getClass: () => class TestController {},
      };
      await expect(guard.canActivate(context)).rejects.toThrow("Authentication required");
    });

    it("DENIES VIEWER from write operations across controllers", async () => {
      const branchesCtrl = new BranchesController({} as any);
      const invoicesCtrl = new InvoicesController({} as any);
      const employeesCtrl = new EmployeesController({} as any);
      const companiesCtrl = new CompaniesController({} as any);

      await expect(executeGuard(branchesCtrl, "create", userViewer)).rejects.toThrow(
        "Missing permissions: company.manage",
      );
      await expect(executeGuard(invoicesCtrl, "create", userViewer)).rejects.toThrow(
        "Missing permissions: finance.invoices.manage",
      );
      await expect(executeGuard(employeesCtrl, "create", userViewer)).rejects.toThrow(
        "Missing permissions: people.manage_employees",
      );
      await expect(executeGuard(companiesCtrl, "update", userViewer)).rejects.toThrow(
        "Missing permissions: company.manage",
      );
      await expect(executeGuard(companiesCtrl, "remove", userViewer)).rejects.toThrow(
        "Missing permissions: company.manage",
      );
    });
  });
});
