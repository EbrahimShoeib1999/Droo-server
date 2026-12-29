import { EmployeesService } from "./employees.service.js";

/**
 * F-06: Employee create/update/delete must write audit entries attributed to
 * the authenticated actor (never hardcoded) with minimal non-secret snapshots.
 */
describe("EmployeesService audit logging (F-06)", () => {
  function buildCreatePrisma(created: any) {
    return {
      company: { findUnique: jest.fn().mockResolvedValue({ id: "c1" }) },
      companyMembership: {
        count: jest.fn().mockResolvedValue(0),
        findUnique: jest.fn().mockResolvedValue({ companyId: "c1" }),
      },
      subscription: { findUnique: jest.fn().mockResolvedValue(null) },
      user: { findUnique: jest.fn().mockResolvedValue({ id: "u1" }) },
      employee: {
        findUnique: jest.fn().mockResolvedValue(null),
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue(created),
      },
    };
  }

  it("records EMPLOYEE_CREATED with the passed actor and a minimal non-secret snapshot", async () => {
    const created = {
      id: "emp1",
      companyId: "c1",
      employeeNumber: "EMP-1",
      userId: "u1",
      jobTitle: "Engineer",
      employmentStatus: "ACTIVE",
      // Sensitive/extra fields must NOT leak into the audit snapshot.
      salary: 5000,
      password: "super-secret",
    };
    const prisma: any = buildCreatePrisma(created);
    const audit = { log: jest.fn().mockResolvedValue({}) };
    const svc = new EmployeesService(prisma, audit as any);

    const result = await svc.create(
      { userId: "u1", companyId: "c1", employeeNumber: "EMP-1", jobTitle: "Engineer" },
      "c1",
      "user-1",
    );

    expect(result).toBe(created);
    expect(audit.log).toHaveBeenCalledTimes(1);
    const dto = audit.log.mock.calls[0][0];
    expect(dto.action).toBe("EMPLOYEE_CREATED");
    expect(dto.resourceType).toBe("Employee");
    expect(dto.resourceId).toBe("emp1");
    expect(dto.companyId).toBe("c1");
    expect(dto.actorUserId).toBe("user-1");
    expect(dto.after).toEqual({
      employeeNumber: "EMP-1",
      userId: "u1",
      jobTitle: "Engineer",
      status: "ACTIVE",
    });
    expect(JSON.stringify(dto.after)).not.toContain("5000");
    expect(JSON.stringify(dto.after)).not.toContain("super-secret");
  });

  it("falls back to 'system' when no actor is provided on create", async () => {
    const prisma: any = buildCreatePrisma({
      id: "emp2",
      companyId: "c1",
      employeeNumber: "EMP-2",
      userId: "u2",
      jobTitle: "Analyst",
      employmentStatus: "ACTIVE",
    });
    const audit = { log: jest.fn().mockResolvedValue({}) };
    const svc = new EmployeesService(prisma, audit as any);

    await svc.create(
      { userId: "u2", companyId: "c1", employeeNumber: "EMP-2", jobTitle: "Analyst" },
      "c1",
    );

    expect(audit.log.mock.calls[0][0].actorUserId).toBe("system");
  });

  it("records EMPLOYEE_UPDATED with before/after snapshots and the passed actor", async () => {
    const before = {
      id: "emp1",
      companyId: "c1",
      employeeNumber: "EMP-1",
      userId: "u1",
      jobTitle: "Engineer",
      employmentStatus: "ACTIVE",
      deletedAt: null,
      salary: 5000,
    };
    const updated = { ...before, jobTitle: "Senior Engineer", salary: 9000 };
    const prisma: any = {
      employee: {
        findFirst: jest.fn().mockResolvedValue(before),
        update: jest.fn().mockResolvedValue(updated),
      },
    };
    const audit = { log: jest.fn().mockResolvedValue({}) };
    const svc = new EmployeesService(prisma, audit as any);

    const result = await svc.update("emp1", { jobTitle: "Senior Engineer" }, "c1", "user-1");

    expect(result).toBe(updated);
    expect(audit.log).toHaveBeenCalledTimes(1);
    const dto = audit.log.mock.calls[0][0];
    expect(dto.action).toBe("EMPLOYEE_UPDATED");
    expect(dto.resourceType).toBe("Employee");
    expect(dto.resourceId).toBe("emp1");
    expect(dto.companyId).toBe("c1");
    expect(dto.actorUserId).toBe("user-1");
    expect(dto.before).toEqual({
      employeeNumber: "EMP-1",
      userId: "u1",
      jobTitle: "Engineer",
      status: "ACTIVE",
    });
    expect(dto.after).toEqual({
      employeeNumber: "EMP-1",
      userId: "u1",
      jobTitle: "Senior Engineer",
      status: "ACTIVE",
    });
    expect(JSON.stringify(dto.before)).not.toContain("5000");
    expect(JSON.stringify(dto.after)).not.toContain("9000");
  });

  it("records EMPLOYEE_DELETED with a before snapshot and the passed actor", async () => {
    const existing = {
      id: "emp1",
      companyId: "c1",
      employeeNumber: "EMP-1",
      userId: "u1",
      jobTitle: "Engineer",
      employmentStatus: "ACTIVE",
      deletedAt: null,
    };
    const prisma: any = {
      employee: {
        findFirst: jest.fn().mockResolvedValue(existing),
        update: jest.fn().mockResolvedValue({ ...existing, deletedAt: new Date() }),
      },
    };
    const audit = { log: jest.fn().mockResolvedValue({}) };
    const svc = new EmployeesService(prisma, audit as any);

    await svc.remove("emp1", "c1", "user-1");

    expect(audit.log).toHaveBeenCalledTimes(1);
    const dto = audit.log.mock.calls[0][0];
    expect(dto.action).toBe("EMPLOYEE_DELETED");
    expect(dto.resourceType).toBe("Employee");
    expect(dto.resourceId).toBe("emp1");
    expect(dto.companyId).toBe("c1");
    expect(dto.actorUserId).toBe("user-1");
    expect(dto.before).toEqual({
      employeeNumber: "EMP-1",
      userId: "u1",
      jobTitle: "Engineer",
      status: "ACTIVE",
    });
    expect(dto.after).toBeUndefined();
  });

  it("does not audit when the mutation fails", async () => {
    const prisma: any = buildCreatePrisma(null);
    prisma.employee.create = jest.fn().mockRejectedValue(new Error("db down"));
    const audit = { log: jest.fn() };
    const svc = new EmployeesService(prisma, audit as any);

    await expect(
      svc.create(
        { userId: "u1", companyId: "c1", employeeNumber: "EMP-1", jobTitle: "Engineer" },
        "c1",
        "user-1",
      ),
    ).rejects.toThrow("db down");
    expect(audit.log).not.toHaveBeenCalled();
  });
});
