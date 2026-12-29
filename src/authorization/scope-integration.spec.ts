import { EmployeesService } from "../hr/employees.service.js";
import { AttendanceService } from "../hr/attendance.service.js";
import { LeaveRequestsService } from "../hr/leave-requests.service.js";
import { LeaveBalancesService } from "../hr/leave-balances.service.js";
import { DeductionCasesService } from "../hr/lateness.service.js";
import { TasksService } from "../tasks/tasks.service.js";
import { LeadsService } from "../crm/leads.service.js";
import { CustomersService } from "../crm/customers.service.js";
import { DealsService } from "../crm/deals.service.js";
import { ProjectsService } from "../projects/projects.service.js";
import { CustomModulesService } from "../custom-modules/custom-modules.service.js";
import type { AccessContext } from "./authorization.service.js";

function makeAccess(overrides: Partial<AccessContext> = {}): AccessContext {
  return {
    userId: "u-actor",
    companyId: "c-1",
    membershipId: "m-1",
    role: "EMPLOYEE",
    permissions: new Set(["people.view", "tasks.view", "crm.view", "projects.view", "custom_modules.view"]),
    scopes: {
      "people.employees": "OWN",
      "people.attendance": "OWN",
      "people.leave": "OWN",
      "people.deductions": "OWN",
      "tasks.tasks": "OWN",
      "crm.leads": "OWN",
      "crm.contacts": "OWN",
      "crm.deals": "OWN",
      "projects.projects": "OWN",
      "custom_modules.records": "OWN",
    },
    branchIds: [],
    ...overrides,
  } as AccessContext;
}

describe("ScopeService integration across HR & Business services", () => {
  const makeScopeSpy = (fragment: Record<string, any>) => ({
    where: jest.fn().mockResolvedValue(fragment),
    assertInScope: jest.fn().mockResolvedValue(undefined),
  });

  it("EmployeesService.findAll ANDs people.employees scope with companyId", async () => {
    const prisma: any = { employee: { findMany: jest.fn().mockResolvedValue([]) } };
    const scopes = makeScopeSpy({ userId: { in: ["u-actor"] } });
    const svc = new EmployeesService(prisma, {} as any, {} as any, undefined, scopes as any);
    await svc.findAll("c-1", makeAccess());
    expect(scopes.where).toHaveBeenCalledWith(expect.anything(), "people.employees", "userId");
    expect(prisma.employee.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { AND: [{ companyId: "c-1", deletedAt: null }, { userId: { in: ["u-actor"] } }] },
      }),
    );
  });

  it("AttendanceService.findAll ANDs people.attendance scope with companyId", async () => {
    const prisma: any = { attendance: { findMany: jest.fn().mockResolvedValue([]) } };
    const scopes = makeScopeSpy({ employee: { userId: { in: ["u-actor"] } } });
    const svc = new AttendanceService(prisma, {} as any, {} as any, scopes as any);
    await svc.findAll("c-1", undefined, makeAccess());
    expect(scopes.where).toHaveBeenCalledWith(expect.anything(), "people.attendance", "employee.userId");
    expect(prisma.attendance.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { AND: [{ companyId: "c-1" }, { employee: { userId: { in: ["u-actor"] } } }] },
      }),
    );
  });

  it("LeaveRequestsService.findAll ANDs people.leave scope with companyId", async () => {
    const prisma: any = { leaveRequest: { findMany: jest.fn().mockResolvedValue([]) } };
    const scopes = makeScopeSpy({ employee: { userId: { in: ["u-actor"] } } });
    const svc = new LeaveRequestsService(prisma, {} as any, {} as any, {} as any, scopes as any);
    await svc.findAll("c-1", undefined, undefined, makeAccess());
    expect(scopes.where).toHaveBeenCalledWith(expect.anything(), "people.leave", "employee.userId");
    expect(prisma.leaveRequest.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { AND: [{ companyId: "c-1" }, { employee: { userId: { in: ["u-actor"] } } }] },
      }),
    );
  });

  it("LeaveBalancesService.list ANDs people.leave scope with companyId", async () => {
    const prisma: any = { employeeLeaveBalance: { findMany: jest.fn().mockResolvedValue([]) } };
    const scopes = makeScopeSpy({ employee: { userId: { in: ["u-actor"] } } });
    const svc = new LeaveBalancesService(prisma, {} as any, {} as any, scopes as any);
    await svc.list("c-1", undefined, undefined, makeAccess());
    expect(scopes.where).toHaveBeenCalledWith(expect.anything(), "people.leave", "employee.userId");
  });

  it("DeductionCasesService.list ANDs people.deductions scope with companyId", async () => {
    const prisma: any = { deductionCase: { findMany: jest.fn().mockResolvedValue([]) } };
    const scopes = makeScopeSpy({ subjectUserId: { in: ["u-actor"] } });
    const svc = new DeductionCasesService(prisma, {} as any, scopes as any);
    await svc.list("c-1", undefined, undefined, makeAccess());
    expect(scopes.where).toHaveBeenCalledWith(expect.anything(), "people.deductions", "subjectUserId");
  });

  it("TasksService.findAll ANDs tasks.tasks scope with companyId", async () => {
    const prisma: any = {
      departmentTask: {
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
      },
    };
    const scopes = makeScopeSpy({ assigneeId: { in: ["u-actor"] } });
    const svc = new TasksService(prisma, {} as any, {} as any, scopes as any);
    await svc.findAll("c-1", undefined, makeAccess());
    expect(scopes.where).toHaveBeenCalledWith(expect.anything(), "tasks.tasks", "assigneeId");
    expect(prisma.departmentTask.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ companyId: "c-1", AND: [{ assigneeId: { in: ["u-actor"] } }] }),
      }),
    );
  });

  it("CRM Leads/Customers/Deals AND their scopes with companyId", async () => {
    const leadsPrisma: any = { lead: { findMany: jest.fn().mockResolvedValue([]) } };
    const leadsScopes = makeScopeSpy({ assignedToId: { in: ["u-actor"] } });
    await new LeadsService(leadsPrisma, {} as any, leadsScopes as any).findAll("c-1", undefined, makeAccess());
    expect(leadsScopes.where).toHaveBeenCalledWith(expect.anything(), "crm.leads", "assignedToId");

    const custPrisma: any = { customer: { findMany: jest.fn().mockResolvedValue([]) } };
    const custScopes = makeScopeSpy({ assignedToId: { in: ["u-actor"] } });
    await new CustomersService(custPrisma, custScopes as any).findAll("c-1", makeAccess());
    expect(custScopes.where).toHaveBeenCalledWith(expect.anything(), "crm.contacts", "assignedToId");

    const dealsPrisma: any = { deal: { findMany: jest.fn().mockResolvedValue([]) } };
    const dealsScopes = makeScopeSpy({ assignedToId: { in: ["u-actor"] } });
    await new DealsService(dealsPrisma, dealsScopes as any).findAll("c-1", makeAccess());
    expect(dealsScopes.where).toHaveBeenCalledWith(expect.anything(), "crm.deals", "assignedToId");
  });

  it("ProjectsService & CustomModulesService AND their scopes with companyId", async () => {
    const projPrisma: any = {
      project: { findMany: jest.fn().mockResolvedValue([]), count: jest.fn().mockResolvedValue(0) },
    };
    const projScopes = makeScopeSpy({ ownerId: { in: ["u-actor"] } });
    await new ProjectsService(projPrisma, {} as any, {} as any, projScopes as any).findAll("c-1", {} as any, makeAccess());
    expect(projScopes.where).toHaveBeenCalledWith(expect.anything(), "projects.projects", "ownerId");

    const cmPrisma: any = { customModuleRecord: { findMany: jest.fn().mockResolvedValue([]) } };
    const cmScopes = makeScopeSpy({ createdBy: { in: ["u-actor"] } });
    await new CustomModulesService(cmPrisma, {} as any, {} as any, cmScopes as any).listRecords("c-1", "k1", false, makeAccess());
    expect(cmScopes.where).toHaveBeenCalledWith(expect.anything(), "custom_modules.records", "createdBy");
  });
});
