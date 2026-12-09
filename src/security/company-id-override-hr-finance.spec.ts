/**
 * F-07: Controllers must ignore a client-supplied `companyId` and always
 * override it with the authenticated JWT companyId (defense-in-depth against
 * mass assignment / cross-tenant writes).
 *
 * These tests import the controllers read-only; they do not modify them.
 */
import { EmployeesController } from "../hr/employees.controller.js";
import { LeaveRequestsController } from "../hr/leave-requests.controller.js";
import { LeaveBalancesController } from "../hr/leave-balances.controller.js";
import { AttendanceController } from "../hr/attendance.controller.js";
import { InvoicesController } from "../finance/invoices.controller.js";

describe("F-07 companyId override (HR + Finance controllers)", () => {
  const JWT_COMPANY = "jwt-company-a";
  const ATTACKER_COMPANY = "attacker-company-b";
  const user = { id: "user-1", userId: "user-1", companyId: JWT_COMPANY };

  it("EmployeesController.create overrides body.companyId with the JWT company", async () => {
    const service = { create: jest.fn().mockResolvedValue({}) };
    const controller = new EmployeesController(service as any);

    await controller.create(
      {
        userId: "u2",
        companyId: ATTACKER_COMPANY,
        employeeNumber: "EMP-1",
        jobTitle: "Engineer",
      } as any,
      user,
    );

    expect(service.create).toHaveBeenCalledTimes(1);
    const [dto, companyId] = service.create.mock.calls[0];
    expect(dto.companyId).toBe(JWT_COMPANY);
    expect(companyId).toBe(JWT_COMPANY);
    expect(dto.companyId).not.toBe(ATTACKER_COMPANY);
  });

  it("InvoicesController.create overrides body.companyId with the JWT company", async () => {
    const service = { create: jest.fn().mockResolvedValue({}) };
    const controller = new InvoicesController(service as any);

    await controller.create(
      {
        companyId: ATTACKER_COMPANY,
        invoiceNumber: "INV-1",
        items: [],
      } as any,
      user,
    );

    expect(service.create).toHaveBeenCalledTimes(1);
    const [dto, items, companyId] = service.create.mock.calls[0];
    expect(dto.companyId).toBe(JWT_COMPANY);
    expect(companyId).toBe(JWT_COMPANY);
    expect(dto.companyId).not.toBe(ATTACKER_COMPANY);
    expect(items).toEqual([]);
  });

  it("LeaveRequestsController.create overrides body.companyId with the JWT company", async () => {
    const service = { create: jest.fn().mockResolvedValue({}) };
    const controller = new LeaveRequestsController(service as any);

    await controller.create(
      {
        employeeId: "emp-1",
        companyId: ATTACKER_COMPANY,
        type: "ANNUAL",
        reason: "vacation",
      } as any,
      user,
    );

    expect(service.create).toHaveBeenCalledTimes(1);
    const [dto, companyId] = service.create.mock.calls[0];
    expect(dto.companyId).toBe(JWT_COMPANY);
    expect(companyId).toBe(JWT_COMPANY);
    expect(dto.companyId).not.toBe(ATTACKER_COMPANY);
  });

  it("LeaveBalancesController.upsert overrides body.companyId with the JWT company", async () => {
    const service = { upsert: jest.fn().mockResolvedValue({}) };
    const controller = new LeaveBalancesController(service as any);

    await controller.upsert(
      {
        employeeId: "emp-1",
        companyId: ATTACKER_COMPANY,
        leaveType: "ANNUAL",
        year: 2026,
        allocated: 20,
      } as any,
      user,
    );

    expect(service.upsert).toHaveBeenCalledTimes(1);
    const [dto, companyId] = service.upsert.mock.calls[0];
    expect(dto.companyId).toBe(JWT_COMPANY);
    expect(companyId).toBe(JWT_COMPANY);
    expect(dto.companyId).not.toBe(ATTACKER_COMPANY);
  });

  it("AttendanceController.create overrides body.companyId with the JWT company", async () => {
    const service = { create: jest.fn().mockResolvedValue({}) };
    const controller = new AttendanceController(service as any);

    await controller.create(
      {
        employeeId: "emp-1",
        companyId: ATTACKER_COMPANY,
      } as any,
      user,
    );

    expect(service.create).toHaveBeenCalledTimes(1);
    const [dto, companyId] = service.create.mock.calls[0];
    expect(dto.companyId).toBe(JWT_COMPANY);
    expect(companyId).toBe(JWT_COMPANY);
    expect(dto.companyId).not.toBe(ATTACKER_COMPANY);
  });
});
