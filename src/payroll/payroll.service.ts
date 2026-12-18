import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { AuditService } from "../audit/audit.service.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { DocumentSequencesService } from "../finance/fiscal-periods.service.js";
import { ShiftsService } from "../hr/shifts.service.js";

export interface CreatePayrollPeriodInput {
  name: string;
  startDate: string;
  endDate: string;
}

export interface CreatePayrollComponentInput {
  code: string;
  name: string;
  kind: "EARNING" | "DEDUCTION";
  type?: "FIXED" | "PERCENT_OF_BASIC";
  amountMinor?: number;
  percentBasisPoints?: number;
}

export interface UpdatePayrollComponentInput {
  name?: string;
  kind?: "EARNING" | "DEDUCTION";
  type?: "FIXED" | "PERCENT_OF_BASIC";
  amountMinor?: number | null;
  percentBasisPoints?: number | null;
  isActive?: boolean;
}

export interface GeneratePayrollRunInput {
  periodId: string;
  code: string;
  currency?: string;
  overtimeByEmployeeId?: Record<string, number>;
  notes?: string;
}

export interface PostPayrollRunInput {
  expenseAccountId?: string;
  payableAccountId?: string;
  journalCode?: string;
  date?: string;
  reference?: string;
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: string }).code === "P2002";
}

function assertNonNegativeInt(value: number, field: string) {
  if (!Number.isInteger(value) || value < 0) {
    throw new BadRequestException(`${field} must be a non-negative integer (minor units)`);
  }
}

@Injectable()
export class PayrollService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly shifts: ShiftsService,
    private readonly notifications: NotificationsService,
  ) {}

  private async auditRecord(companyId: string, actorId: string, action: string, resourceId: string, after: Record<string, unknown>) {
    await this.audit.record(companyId, actorId, {
      action,
      resourceType: "PayrollRun",
      resourceId,
      after,
    });
  }

  async listPeriods(companyId: string) {
    return this.prisma.payrollPeriod.findMany({
      where: { companyId },
      orderBy: { startDate: "desc" },
    });
  }

  async createPeriod(companyId: string, actorId: string, input: CreatePayrollPeriodInput) {
    const startDate = new Date(input.startDate);
    const endDate = new Date(input.endDate);
    if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime()) || endDate < startDate) {
      throw new BadRequestException("endDate must be on or after startDate");
    }
    // the same range twice is how a month gets paid twice: the period is the
    // range, not its name
    const sameRange = await this.prisma.payrollPeriod.findFirst({
      where: { companyId, startDate, endDate },
      select: { id: true, name: true },
    });
    if (sameRange) {
      throw new ConflictException(
        `A payroll period for this range already exists ("${sameRange.name}")`,
      );
    }
    try {
      return await this.prisma.payrollPeriod.create({
        data: { companyId, name: input.name, startDate, endDate, createdById: actorId },
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException(
          `A payroll period for this range already exists (or the name "${input.name}" is taken)`,
        );
      }
      throw error;
    }
  }

  async closePeriod(companyId: string, periodId: string) {
    const period = await this.prisma.payrollPeriod.findFirst({ where: { id: periodId, companyId } });
    if (!period) throw new NotFoundException("Payroll period not found");
    if (period.isClosed) return period;
    return this.prisma.payrollPeriod.update({
      where: { id: period.id },
      data: { isClosed: true, closedAt: new Date() },
    });
  }

  async listComponents(companyId: string) {
    return this.prisma.payrollSalaryComponent.findMany({
      where: { companyId },
      orderBy: { code: "asc" },
    });
  }

  private validateComponentValues(type: string, amountMinor: number | null | undefined, percentBasisPoints: number | null | undefined) {
    if (type === "FIXED") {
      if (amountMinor === null || amountMinor === undefined) {
        throw new BadRequestException("amountMinor is required for FIXED components");
      }
      assertNonNegativeInt(amountMinor, "amountMinor");
      if (percentBasisPoints !== null && percentBasisPoints !== undefined) {
        throw new BadRequestException("percentBasisPoints must be omitted for FIXED components");
      }
    } else if (type === "PERCENT_OF_BASIC") {
      if (percentBasisPoints === null || percentBasisPoints === undefined) {
        throw new BadRequestException("percentBasisPoints is required for PERCENT_OF_BASIC components");
      }
      assertNonNegativeInt(percentBasisPoints, "percentBasisPoints");
      if (percentBasisPoints > 10000) {
        throw new BadRequestException("percentBasisPoints must be between 0 and 10000");
      }
      if (amountMinor !== null && amountMinor !== undefined) {
        throw new BadRequestException("amountMinor must be omitted for PERCENT_OF_BASIC components");
      }
    } else {
      throw new BadRequestException(`Unsupported component type: ${type}`);
    }
  }

  async createComponent(companyId: string, input: CreatePayrollComponentInput) {
    const type = input.type ?? "FIXED";
    this.validateComponentValues(type, input.amountMinor, input.percentBasisPoints);
    try {
      return await this.prisma.payrollSalaryComponent.create({
        data: {
          companyId,
          code: input.code,
          name: input.name,
          kind: input.kind,
          type: type as "FIXED" | "PERCENT_OF_BASIC",
          amountMinor: type === "FIXED" ? input.amountMinor : null,
          percentBasisPoints: type === "PERCENT_OF_BASIC" ? input.percentBasisPoints : null,
        },
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException(`Salary component "${input.code}" already exists`);
      throw error;
    }
  }

  async updateComponent(companyId: string, componentId: string, input: UpdatePayrollComponentInput) {
    const existing = await this.prisma.payrollSalaryComponent.findFirst({ where: { id: componentId, companyId } });
    if (!existing) throw new NotFoundException("Salary component not found");
    const type = input.type ?? existing.type;
    const amountMinor = input.amountMinor !== undefined ? input.amountMinor : existing.amountMinor;
    const percentBasisPoints =
      input.percentBasisPoints !== undefined ? input.percentBasisPoints : existing.percentBasisPoints;
    this.validateComponentValues(type, amountMinor, percentBasisPoints);
    return this.prisma.payrollSalaryComponent.update({
      where: { id: existing.id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.kind !== undefined ? { kind: input.kind } : {}),
        type: type as "FIXED" | "PERCENT_OF_BASIC",
        amountMinor: type === "FIXED" ? amountMinor : null,
        percentBasisPoints: type === "PERCENT_OF_BASIC" ? percentBasisPoints : null,
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      },
    });
  }

  async generateRun(companyId: string, actorId: string, input: GeneratePayrollRunInput) {
    const period = await this.prisma.payrollPeriod.findFirst({ where: { id: input.periodId, companyId } });
    if (!period) throw new NotFoundException("Payroll period not found");
    if (period.isClosed) throw new BadRequestException("Payroll period is closed");

    const companyRow = await this.prisma.company.findUnique({
      where: { id: companyId },
      select: { defaultCurrency: true },
    });
    const currency = input.currency ?? companyRow?.defaultCurrency ?? "SAR";
    const overtimeByEmployeeId = input.overtimeByEmployeeId ?? {};
    for (const [employeeId, amount] of Object.entries(overtimeByEmployeeId)) {
      assertNonNegativeInt(amount, `overtimeByEmployeeId.${employeeId}`);
    }

    // a month is paid once: any live run whose period overlaps this one blocks
    // it, so a second period covering the same days cannot pay it again
    const overlapping = await this.prisma.payrollRun.findFirst({
      where: {
        companyId,
        deletedAt: null,
        status: { not: "CANCELLED" },
        period: { startDate: { lte: period.endDate }, endDate: { gte: period.startDate } },
      },
      select: { code: true, status: true, periodId: true },
    });
    if (overlapping) {
      throw new ConflictException(
        `Payroll for ${period.startDate.toISOString().slice(0, 10)}..${period.endDate.toISOString().slice(0, 10)} is already run ` +
          `(${overlapping.code}, ${overlapping.status}); cancel it before running this range again`,
      );
    }

    const employees = await this.prisma.employee.findMany({
      where: {
        companyId,
        deletedAt: null,
        employmentStatus: "ACTIVE",
        joiningDate: { lte: period.endDate },
      },
      orderBy: { employeeNumber: "asc" },
    });
    const eligible = employees.filter((e) => e.salary !== null && e.salary !== undefined);
    const skippedEmployeeIds = employees.filter((e) => e.salary === null || e.salary === undefined).map((e) => e.id);

    const components = await this.prisma.payrollSalaryComponent.findMany({
      where: { companyId, isActive: true },
      orderBy: { code: "asc" },
    });

    const approvedCases = await this.prisma.deductionCase.findMany({
      where: {
        companyId,
        // A case belongs to the run that has not consumed it yet. Dating it by
        // decidedAt lost every case decided in a month that was already posted:
        // it fell outside the old period and outside the new one, and stayed
        // POSTED for ever with no payslip and no entry.
        status: { in: ["APPROVED", "POSTED"] },
        journalId: null,
        amount: { not: null },
      },
    });
    const caseTotals = new Map<string, { total: number; ids: string[] }>();
    for (const deductionCase of approvedCases) {
      if (deductionCase.currency && deductionCase.currency !== currency) continue;
      if ((deductionCase.amount ?? 0) === 0) continue;
      const bucket = caseTotals.get(deductionCase.employeeId) ?? { total: 0, ids: [] };
      bucket.total += deductionCase.amount ?? 0;
      bucket.ids.push(deductionCase.id);
      caseTotals.set(deductionCase.employeeId, bucket);
    }

    // absence and lateness come from the attendance records of the period, using
    // the same summary the HR screen shows: a day rate of salary/30 and a minute
    // rate of the day rate over eight hours
    const attendance = await this.shifts.summary(companyId, period.startDate, period.endDate);
    const attendanceByEmployee = new Map(
      attendance.employees.map((row) => [row.employeeId, row]),
    );

    let grossTotal = 0;
    let deductionsTotal = 0;
    const payslipRows = eligible.map((employee) => {
      const basicSalary = employee.salary ?? 0;
      const lines: Array<{ code: string; name: string; kind: string; type: string; amount: number }> = [];
      let allowancesTotal = 0;
      let componentDeductions = 0;
      for (const component of components) {
        const amount =
          component.type === "PERCENT_OF_BASIC"
            ? Math.round((basicSalary * (component.percentBasisPoints ?? 0)) / 10000)
            : (component.amountMinor ?? 0);
        lines.push({ code: component.code, name: component.name, kind: component.kind, type: component.type, amount });
        if (component.kind === "EARNING") allowancesTotal += amount;
        else componentDeductions += amount;
      }
      const overtimeAmount = overtimeByEmployeeId[employee.id] ?? 0;
      if (overtimeAmount > 0) {
        lines.push({ code: "OVERTIME", name: "Overtime", kind: "EARNING", type: "FIXED", amount: overtimeAmount });
      }
      const caseBucket = caseTotals.get(employee.id);
      const caseAmount = caseBucket?.total ?? 0;

      const summary = attendanceByEmployee.get(employee.id);
      let absenceAmount = 0;
      let timeAmount = 0;
      if (summary && basicSalary > 0) {
        const dailyRate = Math.round(basicSalary / 30);
        const minuteRate = dailyRate / (8 * 60);
        if (summary.absentDays > 0) {
          absenceAmount = Math.round(summary.absentDays * dailyRate);
          lines.push({
            code: "ABSENCE",
            name: `خصم غياب (${summary.absentDays} يوم)`,
            kind: "DEDUCTION",
            type: "COMPUTED",
            amount: absenceAmount,
          });
        }
        const lateAndEarly = (summary.lateMinutes ?? 0) + (summary.earlyLeaveMinutes ?? 0);
        if (lateAndEarly > 0) {
          timeAmount = Math.round(lateAndEarly * minuteRate);
          lines.push({
            code: "LATENESS",
            name: `خصم تأخير وانصراف مبكر (${lateAndEarly} دقيقة)`,
            kind: "DEDUCTION",
            type: "COMPUTED",
            amount: timeAmount,
          });
        }
      }

      const payslipGross = basicSalary + allowancesTotal + overtimeAmount;
      const payslipDeductions = componentDeductions + caseAmount + absenceAmount + timeAmount;
      grossTotal += payslipGross;
      deductionsTotal += payslipDeductions;
      return {
        companyId,
        employeeId: employee.id,
        userId: employee.userId,
        employeeNumber: employee.employeeNumber,
        basicSalary,
        overtimeAmount,
        allowancesTotal,
        grossTotal: payslipGross,
        deductionsTotal: payslipDeductions,
        netTotal: payslipGross - payslipDeductions,
        currency,
        lines,
        deductionCaseIds: caseBucket?.ids ?? [],
      };
    });
    const netTotal = grossTotal - deductionsTotal;

    let run: { id: string };
    try {
      run = await this.prisma.$transaction(async (tx) => {
        const created = await tx.payrollRun.create({
          data: {
            companyId,
            periodId: period.id,
            code: input.code,
            currency,
            grossTotal,
            deductionsTotal,
            netTotal,
            employeeCount: payslipRows.length,
            generatedById: actorId,
            notes: input.notes ?? null,
          },
        });
        if (payslipRows.length > 0) {
          await tx.payrollPayslip.createMany({
            data: payslipRows.map((row) => ({ ...row, runId: created.id })),
          });
        }
        return created;
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException(`Payroll run code "${input.code}" already exists`);
      throw error;
    }

    await this.auditRecord(companyId, actorId, "PAYROLL_RUN_GENERATED", run.id, {
      code: input.code,
      periodId: period.id,
      employeeCount: payslipRows.length,
      grossTotal,
      deductionsTotal,
      netTotal,
      currency,
    });
    // the run comes back with its own totals and currency, so the screen that
    // just generated it does not have to re-read the list to show them
    const enriched = await this.enrichRun(companyId, run);
    return { ...enriched, run: enriched, currency: enriched.currency ?? currency, payslipCount: payslipRows.length, skippedEmployeeIds };
  }


  /**
   * A payroll run's totals come from its payslips, which are the record of what
   * each person was paid. The stored totals are only a cache: a run generated
   * before payslips were written shows zeros there, and a screen that reads them
   * shows a payroll of nothing. The currency is the run's own, falling back to
   * the company's when the row still holds the schema default.
   */
  private async enrichRuns<T extends {
    id: string;
    currency: string;
    grossTotal: number;
    deductionsTotal: number;
    netTotal: number;
    employeeCount: number;
  }>(companyId: string, runs: T[]) {
    if (runs.length === 0) return [] as any[];
    const company = await this.prisma.company.findUnique({
      where: { id: companyId },
      select: { defaultCurrency: true },
    });
    const companyCurrency = company?.defaultCurrency ?? "SAR";
    const grouped = await this.prisma.payrollPayslip.groupBy({
      by: ["runId"],
      where: { companyId, runId: { in: runs.map((run) => run.id) } },
      _sum: { grossTotal: true, deductionsTotal: true, netTotal: true },
      _count: { _all: true },
    });
    const byRun = new Map(grouped.map((row) => [row.runId, row]));

    return runs.map((run) => {
      const agg = byRun.get(run.id);
      const payslips = agg?._count?._all ?? 0;
      const currency =
        run.currency === "SAR" && companyCurrency !== "SAR" ? companyCurrency : run.currency;
      return {
        ...run,
        currency,
        companyCurrency,
        grossTotal: payslips > 0 ? agg?._sum.grossTotal ?? 0 : run.grossTotal,
        deductionsTotal: payslips > 0 ? agg?._sum.deductionsTotal ?? 0 : run.deductionsTotal,
        netTotal: payslips > 0 ? agg?._sum.netTotal ?? 0 : run.netTotal,
        employeeCount: payslips > 0 ? payslips : run.employeeCount,
        payslipCount: payslips,
      };
    });
  }

  private async enrichRun(companyId: string, run: any) {
    const [enriched] = await this.enrichRuns(companyId, [run]);
    return enriched;
  }

  async listRuns(companyId: string, status?: string) {
    const runs = await this.prisma.payrollRun.findMany({
      where: { companyId, deletedAt: null, ...(status ? { status: status as never } : {}) },
      orderBy: { createdAt: "desc" },
    });
    return this.enrichRuns(companyId, runs);
  }

  async getRun(companyId: string, runId: string) {
    const run = await this.prisma.payrollRun.findFirst({
      where: { id: runId, companyId, deletedAt: null },
      include: { payslips: { orderBy: { employeeNumber: "asc" } } },
    });
    if (!run) throw new NotFoundException("Payroll run not found");
    return this.enrichRun(companyId, run);
  }

  async listPayslips(companyId: string, runId: string) {
    await this.getRun(companyId, runId);
    return this.prisma.payrollPayslip.findMany({
      where: { companyId, runId },
      orderBy: { employeeNumber: "asc" },
    });
  }

  async listMyPayslips(companyId: string, userId: string) {
    const employee = await this.prisma.employee.findFirst({
      where: { userId, companyId, deletedAt: null },
      select: { id: true },
    });
    if (!employee) return [];
    return this.prisma.payrollPayslip.findMany({
      where: { companyId, employeeId: employee.id },
      orderBy: { createdAt: "desc" },
      take: 50,
      include: {
        run: { select: { code: true, status: true, periodId: true, currency: true } },
      },
    });
  }

  async approveRun(companyId: string, actorId: string, runId: string) {
    const run = await this.prisma.payrollRun.findFirst({ where: { id: runId, companyId, deletedAt: null } });
    if (!run) throw new NotFoundException("Payroll run not found");
    if (run.status !== "DRAFT") {
      throw new ConflictException(`Only DRAFT runs can be approved (current: ${run.status})`);
    }
    const updated = await this.prisma.payrollRun.update({
      where: { id: run.id },
      data: { status: "APPROVED", approvedById: actorId, approvedAt: new Date() },
    });
    await this.auditRecord(companyId, actorId, "PAYROLL_RUN_APPROVED", run.id, { code: run.code, netTotal: run.netTotal });
    return this.enrichRun(companyId, updated);
  }

  async cancelRun(companyId: string, actorId: string, runId: string) {
    const run = await this.prisma.payrollRun.findFirst({ where: { id: runId, companyId, deletedAt: null } });
    if (!run) throw new NotFoundException("Payroll run not found");
    if (run.status === "POSTED") {
      throw new BadRequestException("Posted payroll runs cannot be cancelled; reverse the journal entry in Finance instead");
    }
    if (run.status === "CANCELLED") return this.enrichRun(companyId, run);
    const updated = await this.prisma.payrollRun.update({
      where: { id: run.id },
      data: { status: "CANCELLED" },
    });
    await this.auditRecord(companyId, actorId, "PAYROLL_RUN_CANCELLED", run.id, { code: run.code });
    return this.enrichRun(companyId, updated);
  }

  async postRun(companyId: string, actorId: string, runId: string, input: PostPayrollRunInput) {
    const run = await this.prisma.payrollRun.findFirst({ where: { id: runId, companyId, deletedAt: null } });
    if (!run) throw new NotFoundException("Payroll run not found");
    if (run.status === "POSTED") return this.enrichRun(companyId, run);
    if (run.status !== "APPROVED") {
      throw new ConflictException(`Only APPROVED runs can be posted (current: ${run.status})`);
    }
    // the amount that reaches the ledger is the payslips' own total: a run whose
    // stored total never got written would otherwise post a payroll of zero
    const enrichedRun = await this.enrichRun(companyId, run);
    const netTotal = enrichedRun.netTotal ?? run.netTotal;
    const currency = enrichedRun.currency ?? run.currency;

    if (netTotal < 0) {
      throw new BadRequestException("Cannot post a payroll run with a negative net total");
    }
    // A run with no payslips is not a payroll: posting it says "salaries were
    // paid" while no entry and no money moved.
    const payslipCount = await this.prisma.payrollPayslip.count({ where: { companyId, runId: run.id } });
    if (payslipCount === 0) {
      throw new BadRequestException({
        message: "مفيش موظف ليه راتب مسجّل — التشغيل مش هيتصرف. سجّل رواتب الموظفين الأول.",
        code: "PAYROLL_RUN_EMPTY",
      });
    }
    if (netTotal === 0) {
      const unpaid = await this.prisma.employee.count({ where: { companyId, deletedAt: null, salary: null } });
      throw new BadRequestException({
        message:
          unpaid > 0
            ? `إجمالي التشغيل صفر — ${unpaid} موظف من غير راتب مسجّل. راجع رواتب الموظفين قبل الترحيل.`
            : "إجمالي التشغيل صفر — مفيش مبالغ تتصرف.",
        code: "PAYROLL_RUN_ZERO",
        employeesWithoutSalary: unpaid,
      });
    }
    // posting needs no manual account picking: the chart's salary expense and
    // accrued-expenses accounts are the defaults
    const pick = async (codes: string[], type: "EXPENSE" | "LIABILITY") => {
      const rows = await this.prisma.account.findMany({
        where: { companyId, code: { in: codes }, deletedAt: null, isActive: true, type },
        select: { id: true, code: true },
      });
      for (const code of codes) {
        const hit = rows.find((r) => r.code === code);
        if (hit) return hit.id;
      }
      return undefined;
    };
    const expenseAccountId =
      input.expenseAccountId ?? (await pick(["5101", "6100", "5000"], "EXPENSE"));
    const payableAccountId =
      input.payableAccountId ?? (await pick(["2200", "2120", "2100"], "LIABILITY"));
    if (!expenseAccountId || !payableAccountId) {
      throw new BadRequestException(
        "No salary expense or accrued-expenses account in this company's chart; pass expenseAccountId and payableAccountId",
      );
    }
    if (expenseAccountId === payableAccountId) {
      throw new BadRequestException("Expense and payable accounts must differ");
    }

    const accounts = await this.prisma.account.findMany({
      where: { id: { in: [expenseAccountId, payableAccountId] }, companyId, deletedAt: null, isActive: true },
    });
    const expenseAccount = accounts.find((a) => a.id === expenseAccountId);
    const payableAccount = accounts.find((a) => a.id === payableAccountId);
    if (!expenseAccount || expenseAccount.type !== "EXPENSE") {
      throw new BadRequestException("expenseAccountId must reference an active EXPENSE account of the company");
    }
    if (!payableAccount || payableAccount.type !== "LIABILITY") {
      throw new BadRequestException("payableAccountId must reference an active LIABILITY account of the company");
    }

    const journalCode = input.journalCode ?? "PAY";
    const journal = await this.prisma.journal.findFirst({ where: { companyId, code: journalCode, isActive: true } });
    if (!journal) {
      throw new BadRequestException(`Salary journal "${journalCode}" not found; create it in Finance (Journals) first`);
    }

    const postDate = input.date ? new Date(input.date) : new Date();
    if (Number.isNaN(postDate.getTime())) throw new BadRequestException("Invalid posting date");
    const fiscalPeriod = await this.prisma.fiscalPeriod.findFirst({
      where: { companyId, startDate: { lte: postDate }, endDate: { gte: postDate } },
      select: { isClosed: true },
    });
    if (fiscalPeriod?.isClosed) {
      throw new BadRequestException("Fiscal period covering the posting date is closed");
    }

    const posted = await this.prisma.$transaction(async (tx) => {
      let journalEntryId: string | null = null;
      if (netTotal > 0) {
        const entry = await tx.journalEntry.create({
          data: {
            companyId,
            journalId: journal.id,
            journalNumber: await DocumentSequencesService.nextNumber(tx, companyId, "payroll"),
            date: postDate,
            reference: input.reference ?? run.code,
            memo: `ترحيل تلقائي من مسير رواتب ${run.code}`,
            status: "POSTED",
            createdById: actorId,
            postedById: actorId,
            postedAt: new Date(),
            totalDebit: netTotal,
            totalCredit: netTotal,
            currency,
            sourceType: "PayrollRun",
            sourceId: run.id,
            items: {
              create: [
                {
                  companyId,
                  account: { connect: { id: expenseAccount.id } },
                  description: `رواتب مسير ${run.code}`,
                  debit: netTotal,
                  credit: 0,
                  lineNumber: 1,
                },
                {
                  companyId,
                  account: { connect: { id: payableAccount.id } },
                  description: `مستحقات مسير ${run.code}`,
                  debit: 0,
                  credit: netTotal,
                  lineNumber: 2,
                },
              ],
            },
          },
        });
        journalEntryId = entry.id;
        // the stored account balance has to move with the entry, in the same
        // transaction: a ledger row without a balance update is how the two
        // sources of truth drift apart
        await tx.account.update({
          where: { id: expenseAccount.id },
          data: { currentBalance: { increment: netTotal } },
        });
        await tx.account.update({
          where: { id: payableAccount.id },
          data: { currentBalance: { decrement: netTotal } },
        });
      }

      const payslips = await tx.payrollPayslip.findMany({
        where: { companyId, runId: run.id },
        select: { deductionCaseIds: true },
      });
      const deductionIds = payslips.flatMap((p) => p.deductionCaseIds);
      if (deductionIds.length > 0) {
        // No status filter: a case that was already marked POSTED before the run
        // is still consumed by it, and it is the journalId that proves the link.
        await tx.deductionCase.updateMany({
          where: { id: { in: deductionIds }, companyId },
          data: { status: "POSTED", journalId: journalEntryId },
        });
      }

      return tx.payrollRun.update({
        where: { id: run.id },
        data: {
          status: "POSTED",
          postedById: actorId,
          postedAt: new Date(),
          journalEntryId,
        },
      });
    });

    await this.auditRecord(companyId, actorId, "PAYROLL_RUN_POSTED", run.id, {
      code: run.code,
      netTotal,
      journalEntryId: posted.journalEntryId,
      currency,
    });
    // the payroll left the books: the people who own the numbers hear about it
    await this.notifications
      .notifyCompanyAdmins({
        companyId,
        type: "payroll_posted",
        titleKey: "notifications.payroll_posted.title",
        bodyKey: "notifications.payroll_posted.body",
        title: `Payroll run posted ${run.code}`,
        message: `Net ${(netTotal / 100).toFixed(2)} ${currency} was posted to the ledger.`,
        link: `/payroll/runs/${run.id}`,
        params: {
          runId: run.id,
          code: run.code,
          netTotal,
          grossTotal: enrichedRun.grossTotal ?? null,
          currency,
          journalEntryId: posted.journalEntryId ?? null,
        },
        excludeUserId: actorId,
      })
      .catch(() => undefined);
    return this.enrichRun(companyId, posted);
  }
}
