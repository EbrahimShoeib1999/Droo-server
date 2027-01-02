import { BadRequestException, ConflictException } from "@nestjs/common";
import { PayrollService } from "./payroll.service.js";

describe("PayrollService", () => {
  // Shifts and notifications are injected since the attendance-aware run: the
  // summary map is empty here, so absence/late deductions stay at zero.
  function make(prisma: any, audit: any = { record: jest.fn().mockResolvedValue({}) }) {
    const shifts = { summary: jest.fn().mockResolvedValue({ employees: [] }) };
    const notifications = { notifyCompanyAdmins: jest.fn().mockResolvedValue(undefined) };
    return { svc: new PayrollService(prisma, audit, shifts as any, notifications as any), audit };
  }

  const period = {
    id: "per1",
    companyId: "c1",
    name: "2026-11",
    startDate: new Date("2026-11-01T00:00:00Z"),
    endDate: new Date("2026-11-30T00:00:00Z"),
    isClosed: false,
  };

  it("generates payslips from salary, country components, approved overtime and APPROVED deduction cases", async () => {
    const tx: any = {
      $executeRaw: jest.fn().mockResolvedValue(1),
      overtimeRequest: { updateMany: jest.fn().mockResolvedValue({ count: 2 }) },
      payrollRun: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn(async ({ data }: any) => ({ id: "run1", ...data })),
      },
      payrollPayslip: { createMany: jest.fn().mockResolvedValue({ count: 1 }) },
    };
    const prisma: any = {
      company: { findUnique: jest.fn().mockResolvedValue({ defaultCurrency: "SAR" }) },
      payrollPeriod: { findFirst: jest.fn().mockResolvedValue(period) },
      payrollRun: { findFirst: jest.fn().mockResolvedValue(null) },
      employee: {
        findMany: jest.fn().mockResolvedValue([
          { id: "emp1", userId: "uEmp1", employeeNumber: "E001", salary: 1000000, currency: "SAR", country: "KSA" },
          { id: "emp2", userId: "uEmp2", employeeNumber: "E002", salary: null, currency: "SAR" },
          { id: "emp3", userId: "uEmp3", employeeNumber: "E003", salary: 500000, currency: "EGP", country: "EG" },
        ]),
      },
      overtimeRequest: {
        findMany: jest.fn().mockResolvedValue([
          { id: "ot1", employeeId: "emp1", approvedAmountMinor: 15000, approvedMinutes: 60, currency: "SAR" },
          { id: "ot2", employeeId: "emp1", approvedAmountMinor: 5000, approvedMinutes: 20, currency: "SAR" },
          { id: "ot3", employeeId: "gone", approvedAmountMinor: 9000, approvedMinutes: 60, currency: "SAR" },
          { id: "ot4", employeeId: "emp3", approvedAmountMinor: 9000, approvedMinutes: 60, currency: "EGP" },
        ]),
      },
      payrollSalaryComponent: {
        findMany: jest.fn().mockResolvedValue([
          { code: "HOUSING", name: "Housing", kind: "EARNING", type: "FIXED", amountMinor: 10000, percentBasisPoints: null },
          { code: "NOSI", name: "Egypt insurance", kind: "DEDUCTION", type: "PERCENT_OF_BASIC", amountMinor: null, percentBasisPoints: 1100, countryKey: "EG" },
          { code: "LOAN", name: "Loan deduction", kind: "DEDUCTION", type: "PERCENT_OF_BASIC", amountMinor: null, percentBasisPoints: 500 },
        ]),
      },
      deductionCase: {
        findMany: jest.fn().mockResolvedValue([{ id: "dc1", employeeId: "emp1", amount: 5000, currency: "SAR" }]),
      },
      payrollPayslip: {
        findMany: jest.fn().mockResolvedValue([]),
        groupBy: jest.fn().mockResolvedValue([]),
      },
      $transaction: jest.fn(async (fn: (t: any) => Promise<any>) => fn(tx)),
    };
    const { svc, audit } = make(prisma);

    const res = await svc.generateRun("c1", "uAdmin", {
      periodId: "per1",
      code: "2026-11",
    });

    expect(prisma.employee.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ companyId: "c1" }) }),
    );
    expect(tx.payrollPayslip.createMany).toHaveBeenCalledTimes(1);
    const rows = tx.payrollPayslip.createMany.mock.calls[0][0].data;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      runId: "run1",
      employeeId: "emp1",
      basicSalary: 1000000,
      allowancesTotal: 10000,
      overtimeAmount: 20000,
      overtimeRequestIds: ["ot1", "ot2"],
      grossTotal: 1030000,
      deductionsTotal: 55000,
      netTotal: 975000,
      deductionCaseIds: ["dc1"],
    });
    const runData = tx.payrollRun.create.mock.calls[0][0].data;
    expect(runData).toMatchObject({ grossTotal: 1030000, deductionsTotal: 55000, netTotal: 975000, employeeCount: 1 });
    expect(res.skippedEmployeeIds).toEqual(["emp2"]);
    // somebody who left, or is paid in another currency, never blocks the run
    expect(res.unpaidOvertimeRequestIds).toEqual(["ot3", "ot4"]);
    expect(res.otherCurrencyEmployees).toEqual([
      { employeeId: "emp3", employeeNumber: "E003", currency: "EGP" },
    ]);
    expect(tx.overtimeRequest.updateMany.mock.calls[0][0].where.id).toEqual({ in: ["ot1", "ot2"] });
    expect(audit.record).toHaveBeenCalledWith("c1", "uAdmin", expect.objectContaining({ action: "PAYROLL_RUN_GENERATED" }));
  });

  it("refuses to generate into a closed period", async () => {
    const prisma: any = {
      company: { findUnique: jest.fn().mockResolvedValue({ defaultCurrency: "SAR" }) },
      payrollPeriod: { findFirst: jest.fn().mockResolvedValue({ ...period, isClosed: true }) },
      employee: { findMany: jest.fn() },
    };
    const { svc } = make(prisma);
    await expect(svc.generateRun("c1", "uAdmin", { periodId: "per1", code: "X" })).rejects.toThrow(BadRequestException);
    expect(prisma.employee.findMany).not.toHaveBeenCalled();
  });

  it("validates component value shapes (FIXED xor PERCENT_OF_BASIC)", async () => {
    const prisma: any = { payrollSalaryComponent: { create: jest.fn() } };
    const { svc } = make(prisma);
    await expect(
      svc.createComponent("c1", { code: "A", name: "A", kind: "EARNING", type: "PERCENT_OF_BASIC" }),
    ).rejects.toThrow(BadRequestException);
    await expect(
      svc.createComponent("c1", { code: "B", name: "B", kind: "EARNING", type: "FIXED", amountMinor: 100, percentBasisPoints: 100 }),
    ).rejects.toThrow(BadRequestException);
    expect(prisma.payrollSalaryComponent.create).not.toHaveBeenCalled();
  });

  it("approve only transitions DRAFT runs", async () => {
    const prisma: any = {
      company: { findUnique: jest.fn().mockResolvedValue({ defaultCurrency: "SAR" }) },
      payrollRun: {
        findFirst: jest.fn().mockResolvedValue({ id: "run1", code: "2026-11", status: "APPROVED", netTotal: 1 }),
        update: jest.fn(),
      },
    };
    const { svc } = make(prisma);
    await expect(svc.approveRun("c1", "uAdmin", "run1")).rejects.toThrow(ConflictException);
    expect(prisma.payrollRun.update).not.toHaveBeenCalled();
  });

  it("post is idempotent for an already POSTED run", async () => {
    const prisma: any = {
      company: { findUnique: jest.fn().mockResolvedValue({ defaultCurrency: "SAR" }) },
      payrollPayslip: { groupBy: jest.fn().mockResolvedValue([]), count: jest.fn().mockResolvedValue(2) },
      payrollRun: {
        findFirst: jest.fn().mockResolvedValue({ id: "run1", code: "2026-11", status: "POSTED", netTotal: 975000, currency: "SAR", journalEntryId: "je1" }),
      },
      account: { findMany: jest.fn() },
      $transaction: jest.fn(),
    };
    const { svc } = make(prisma);
    const res: any = await svc.postRun("c1", "uAdmin", "run1", { expenseAccountId: "a1", payableAccountId: "a2" });
    expect(res.journalEntryId).toBe("je1");
    expect(prisma.account.findMany).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("post creates a balanced journal entry and marks deduction cases POSTED", async () => {
    const tx: any = {
      $queryRaw: jest.fn().mockResolvedValue([{ next: 1 }]),
      account: { update: jest.fn().mockResolvedValue({}) },
      documentSequence: { upsert: jest.fn().mockResolvedValue({ next: 1 }), update: jest.fn().mockResolvedValue({}) },
      journalEntry: { create: jest.fn(async ({ data }: any) => ({ id: "je1", ...data })) },
      payrollPayslip: { findMany: jest.fn().mockResolvedValue([{ deductionCaseIds: ["dc1"] }]) },
      deductionCase: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      payrollRun: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        update: jest.fn(async ({ data }: any) => ({ id: "run1", status: "POSTED", ...data })),
      },
    };
    const prisma: any = {
      company: { findUnique: jest.fn().mockResolvedValue({ defaultCurrency: "SAR" }) },
      payrollRun: {
        findFirst: jest.fn().mockResolvedValue({ id: "run1", code: "2026-11", status: "APPROVED", netTotal: 975000, currency: "SAR" }),
      },
      payrollPayslip: { groupBy: jest.fn().mockResolvedValue([]), count: jest.fn().mockResolvedValue(2) },
      account: {
        findMany: jest.fn().mockResolvedValue([
          { id: "accExp", type: "EXPENSE" },
          { id: "accPay", type: "LIABILITY" },
        ]),
      },
      journal: { findFirst: jest.fn().mockResolvedValue({ id: "jSal", code: "SAL" }) },
      fiscalPeriod: { findFirst: jest.fn().mockResolvedValue(null) },
      $transaction: jest.fn(async (fn: (t: any) => Promise<any>) => fn(tx)),
    };
    const { svc, audit } = make(prisma);

    const res: any = await svc.postRun("c1", "uAdmin", "run1", { expenseAccountId: "accExp", payableAccountId: "accPay" });

    const entryData = tx.journalEntry.create.mock.calls[0][0].data;
    expect(entryData).toMatchObject({
      companyId: "c1",
      status: "POSTED",
      sourceType: "PayrollRun",
      sourceId: "run1",
      totalDebit: 975000,
      totalCredit: 975000,
    });
    const items = entryData.items.create;
    expect(items.reduce((s: number, i: any) => s + i.debit, 0)).toBe(975000);
    expect(items.reduce((s: number, i: any) => s + i.credit, 0)).toBe(975000);
    expect(tx.deductionCase.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        // Only the cases these payslips actually consumed are marked POSTED,
        // and never another company's.
        where: { companyId: "c1", id: { in: ["dc1"] } },
        data: expect.objectContaining({ status: "POSTED", journalId: "je1" }),
      }),
    );
    expect(res).toMatchObject({ status: "POSTED", journalEntryId: "je1" });
    expect(audit.record).toHaveBeenCalledWith("c1", "uAdmin", expect.objectContaining({ action: "PAYROLL_RUN_POSTED" }));
  });

  it("a run with no payslips is refused, never posted as a zero entry", async () => {
    const prisma: any = {
      company: { findUnique: jest.fn().mockResolvedValue({ defaultCurrency: "SAR" }) },
      payrollPayslip: { groupBy: jest.fn().mockResolvedValue([]), count: jest.fn().mockResolvedValue(0) },
      payrollRun: {
        findFirst: jest.fn().mockResolvedValue({ id: "run1", code: "2026-11", status: "APPROVED", netTotal: 0, currency: "SAR" }),
      },
      account: {
        findMany: jest.fn().mockResolvedValue([
          { id: "accExp", type: "EXPENSE" },
          { id: "accPay", type: "LIABILITY" },
        ]),
      },
      journal: { findFirst: jest.fn().mockResolvedValue({ id: "jSal", code: "SAL" }) },
      fiscalPeriod: { findFirst: jest.fn().mockResolvedValue(null) },
      $transaction: jest.fn(),
    };
    const { svc } = make(prisma);

    await expect(
      svc.postRun("c1", "uAdmin", "run1", { expenseAccountId: "accExp", payableAccountId: "accPay" }),
    ).rejects.toBeInstanceOf(BadRequestException);
    // Nothing is written: an empty run must not reach the ledger at all.
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("post rejects an expense account that is not EXPENSE type", async () => {
    const prisma: any = {
      company: { findUnique: jest.fn().mockResolvedValue({ defaultCurrency: "SAR" }) },
      payrollPayslip: { groupBy: jest.fn().mockResolvedValue([]), count: jest.fn().mockResolvedValue(2) },
      payrollRun: {
        findFirst: jest.fn().mockResolvedValue({ id: "run1", code: "2026-11", status: "APPROVED", netTotal: 100, currency: "SAR" }),
      },
      account: {
        findMany: jest.fn().mockResolvedValue([
          { id: "accExp", type: "INCOME" },
          { id: "accPay", type: "LIABILITY" },
        ]),
      },
      $transaction: jest.fn(),
    };
    const { svc } = make(prisma);
    await expect(
      svc.postRun("c1", "uAdmin", "run1", { expenseAccountId: "accExp", payableAccountId: "accPay" }),
    ).rejects.toThrow(BadRequestException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("listMyPayslips is tenant + self scoped", async () => {
    const prisma: any = {
      company: { findUnique: jest.fn().mockResolvedValue({ defaultCurrency: "SAR" }) },
      employee: { findFirst: jest.fn().mockResolvedValue({ id: "emp1" }) },
      payrollPayslip: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const { svc } = make(prisma);
    await svc.listMyPayslips("c1", "uEmp1");
    expect(prisma.employee.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ userId: "uEmp1", companyId: "c1" }) }),
    );
    expect(prisma.payrollPayslip.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ companyId: "c1", employeeId: "emp1" }) }),
    );
  });
});
