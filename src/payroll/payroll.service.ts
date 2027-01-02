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
import { countryKeyOf, employeePayCurrency, normalizeCountryKey } from "../common/country.js";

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
  /** Only employees of this country; empty applies to everyone. */
  countryKey?: string | null;
}

export interface UpdatePayrollComponentInput {
  countryKey?: string | null;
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
  notes?: string;
}

export interface PayPayrollRunInput {
  /** Cash or bank account the salaries were paid from; defaults to the bank account of the chart. */
  paymentAccountId?: string;
  date?: string;
  reference?: string;
}

export interface PostPayrollRunInput {
  /** Company-currency units per one unit of the run's currency; required when they differ. */
  exchangeRate?: number;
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
    const unfinished = await this.prisma.payrollRun.findFirst({
      where: { companyId, periodId: period.id, deletedAt: null, status: { notIn: ["POSTED", "CANCELLED"] } },
      select: { code: true, status: true },
    });
    if (unfinished) {
      throw new ConflictException(
        `Payroll run ${unfinished.code} is still ${unfinished.status}; post or cancel it before closing the period`,
      );
    }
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
          countryKey: input.countryKey?.trim() ? normalizeCountryKey(input.countryKey) : null,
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
        ...(input.countryKey !== undefined
          ? { countryKey: input.countryKey?.trim() ? normalizeCountryKey(input.countryKey) : null }
          : {}),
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
    const companyCurrency = companyRow?.defaultCurrency ?? "SAR";
    const currency = input.currency?.trim().toUpperCase() || companyCurrency;

    // a month is paid once per currency: any live run in this currency whose
    // period overlaps this one blocks it, so a second period covering the same
    // days cannot pay it again. Each employee is paid in exactly one currency.
    const assertNoOverlap = async (db: Pick<PrismaService, "payrollRun">) => {
      const overlapping = await db.payrollRun.findFirst({
        where: {
          companyId,
          currency,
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
    };
    await assertNoOverlap(this.prisma);

    const employees = await this.prisma.employee.findMany({
      where: {
        companyId,
        deletedAt: null,
        employmentStatus: "ACTIVE",
        joiningDate: { lte: period.endDate },
      },
      orderBy: { employeeNumber: "asc" },
    });
    // salaries are never added across currencies: a run pays the employees who
    // are paid in its currency and names the ones who need their own run
    const inCurrency = employees.filter((e) => employeePayCurrency(e, companyCurrency) === currency);
    const otherCurrencyEmployees = employees
      .filter((e) => employeePayCurrency(e, companyCurrency) !== currency)
      .map((e) => ({
        employeeId: e.id,
        employeeNumber: e.employeeNumber,
        currency: employeePayCurrency(e, companyCurrency),
      }));
    const eligible = inCurrency.filter((e) => e.salary !== null && e.salary !== undefined);
    const skippedEmployeeIds = inCurrency.filter((e) => e.salary === null || e.salary === undefined).map((e) => e.id);
    const eligibleEmployeeIds = new Set(eligible.map((employee) => employee.id));
    const approvedOvertimeRequests = await this.prisma.overtimeRequest.findMany({
      where: {
        companyId,
        status: "APPROVED",
        payrollRunId: null,
        // No lower bound: overtime approved after its month was paid belongs to
        // the next run. The link to the run is what stops it being paid twice.
        date: { lte: period.endDate },
      },
      select: {
        id: true,
        employeeId: true,
        approvedAmountMinor: true,
        approvedMinutes: true,
        currency: true,
      },
    });
    const overtimeByEmployeeId = new Map<
      string,
      { amount: number; minutes: number; requestIds: string[] }
    >();
    // Overtime this run cannot pay (the person left, has no salary, or is paid in
    // another currency) stays unpaid and is reported, instead of blocking
    // everybody else's salary.
    const unpaidOvertimeRequestIds: string[] = [];
    const includedOvertimeIds: string[] = [];
    let overtimeTotal = 0;
    for (const request of approvedOvertimeRequests) {
      if (!eligibleEmployeeIds.has(request.employeeId) || request.currency !== currency) {
        unpaidOvertimeRequestIds.push(request.id);
        continue;
      }
      if (
        request.approvedAmountMinor === null ||
        !Number.isInteger(request.approvedAmountMinor) ||
        request.approvedAmountMinor < 0 ||
        request.approvedMinutes === null ||
        !Number.isInteger(request.approvedMinutes) ||
        request.approvedMinutes < 0
      ) {
        throw new ConflictException(
          `Approved overtime ${request.id} has no valid calculated amount`,
        );
      }
      const current = overtimeByEmployeeId.get(request.employeeId) ?? {
        amount: 0,
        minutes: 0,
        requestIds: [],
      };
      current.amount += request.approvedAmountMinor;
      current.minutes += request.approvedMinutes;
      current.requestIds.push(request.id);
      overtimeByEmployeeId.set(request.employeeId, current);
      includedOvertimeIds.push(request.id);
      overtimeTotal += request.approvedAmountMinor;
    }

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

    // Lateness judged by a deduction case is settled by that case, whatever was
    // decided; charging the same minutes again here would deduct them twice.
    const judgedCases = await this.prisma.deductionCase.findMany({
      where: {
        companyId,
        kind: "PROPOSE_DEDUCTION",
        status: { in: ["APPROVED", "POSTED", "REJECTED", "REVERSED"] },
        accumulatedMinutes: { gt: 0 },
        periodKey: {
          gte: period.startDate.toISOString().slice(0, 7),
          lte: period.endDate.toISOString().slice(0, 7),
        },
      },
      select: { employeeId: true },
    });
    const latenessJudged = new Set(judgedCases.map((c) => c.employeeId));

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
      const salaryBasis = employee.salaryBasis ?? "MONTHLY";
      const summary = attendanceByEmployee.get(employee.id);
      const salaryRate = employee.salary ?? 0;
      const overtime = overtimeByEmployeeId.get(employee.id);
      const basicSalary = salaryBasis === "HOURLY"
        ? Math.round((salaryRate * Math.max(0, (summary?.workedMinutes ?? 0) - (overtime?.minutes ?? 0))) / 60)
        : salaryBasis === "DAILY"
          ? salaryRate * ((summary?.presentDays ?? 0) + Math.max(0, (summary?.leaveDays ?? 0) - (summary?.unpaidLeaveDays ?? 0)))
          : salaryRate;
      const lines: Array<{ code: string; name: string; kind: string; type: string; amount: number }> = [];
      let allowancesTotal = 0;
      let componentDeductions = 0;
      const employeeCountry = countryKeyOf(employee.country);
      for (const component of components) {
        if (component.countryKey && component.countryKey !== employeeCountry) continue;
        const amount =
          component.type === "PERCENT_OF_BASIC"
            ? Math.round((basicSalary * (component.percentBasisPoints ?? 0)) / 10000)
            : (component.amountMinor ?? 0);
        lines.push({ code: component.code, name: component.name, kind: component.kind, type: component.type, amount });
        if (component.kind === "EARNING") allowancesTotal += amount;
        else componentDeductions += amount;
      }
      const overtimeAmount = overtime?.amount ?? 0;
      if (overtimeAmount > 0) {
        lines.push({ code: "OVERTIME", name: "Overtime", kind: "EARNING", type: "FIXED", amount: overtimeAmount });
      }
      const caseBucket = caseTotals.get(employee.id);
      const caseAmount = caseBucket?.total ?? 0;

      let absenceAmount = 0;
      let timeAmount = 0;
      let unpaidLeaveAmount = 0;
      if (summary && salaryRate > 0) {
        const dailyRate = salaryBasis === "MONTHLY" ? Math.round(salaryRate / 30) : salaryBasis === "DAILY" ? salaryRate : Math.round(salaryRate * 8);
        const minuteRate = salaryBasis === "MONTHLY" ? dailyRate / (8 * 60) : salaryBasis === "DAILY" ? salaryRate / (8 * 60) : salaryRate / 60;
        if (salaryBasis === "MONTHLY" && summary.absentDays > 0) {
          absenceAmount = Math.round(summary.absentDays * dailyRate);
          lines.push({
            code: "ABSENCE",
            name: `خصم غياب (${summary.absentDays} يوم)`,
            kind: "DEDUCTION",
            type: "COMPUTED",
            amount: absenceAmount,
          });
        }
        const unpaidLeaveDays = summary.unpaidLeaveDays ?? 0;
        if (salaryBasis === "MONTHLY" && unpaidLeaveDays > 0) {
          unpaidLeaveAmount = Math.round(unpaidLeaveDays * dailyRate);
          lines.push({
            code: "UNPAID_LEAVE",
            name: `إجازة بدون أجر (${unpaidLeaveDays} يوم)`,
            kind: "DEDUCTION",
            type: "COMPUTED",
            amount: unpaidLeaveAmount,
          });
        }
        const lateMinutes = latenessJudged.has(employee.id) ? 0 : (summary.lateMinutes ?? 0);
        const lateAndEarly = lateMinutes + (summary.earlyLeaveMinutes ?? 0);
        if (lateAndEarly > 0) {
          timeAmount = Math.round(lateAndEarly * minuteRate);
          lines.push({
            // the code says whether late minutes were charged here: a deduction
            // case for the same month is refused when they were
            code: lateMinutes > 0 ? "LATENESS" : "EARLY_LEAVE",
            name:
              lateMinutes > 0
                ? `خصم تأخير وانصراف مبكر (${lateAndEarly} دقيقة)`
                : `خصم انصراف مبكر (${lateAndEarly} دقيقة)`,
            kind: "DEDUCTION",
            type: "COMPUTED",
            amount: timeAmount,
          });
        }
      }

      const payslipGross = basicSalary + allowancesTotal + overtimeAmount;
      const payslipDeductions = componentDeductions + caseAmount + absenceAmount + unpaidLeaveAmount + timeAmount;
      grossTotal += payslipGross;
      deductionsTotal += payslipDeductions;
      return {
        companyId,
        employeeId: employee.id,
        userId: employee.userId,
        employeeNumber: employee.employeeNumber,
        basicSalary,
        salaryBasis,
        paymentMethod: employee.paymentMethod ?? "BANK_TRANSFER",
        overtimeAmount,
        overtimeRequestIds: overtime?.requestIds ?? [],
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
        // two "generate" clicks at once: the second waits here, then sees the first
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"payroll:" + companyId}))`;
        await assertNoOverlap(tx as never);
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
        const requestIds = includedOvertimeIds;
        if (requestIds.length > 0) {
          const linked = await tx.overtimeRequest.updateMany({
            where: {
              id: { in: requestIds },
              companyId,
              status: "APPROVED",
              payrollRunId: null,
            },
            data: { payrollRunId: created.id },
          });
          if (linked.count !== requestIds.length) {
            throw new ConflictException(
              "Approved overtime changed while the payroll run was being generated",
            );
          }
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
      overtimeRequestCount: includedOvertimeIds.length,
      overtimeTotal,
      unpaidOvertimeRequestIds,
      grossTotal,
      deductionsTotal,
      netTotal,
      currency,
    });
    // the run comes back with its own totals and currency, so the screen that
    // just generated it does not have to re-read the list to show them
    const enriched = await this.enrichRun(companyId, run);
    return { ...enriched, run: enriched, currency: enriched.currency ?? currency, payslipCount: payslipRows.length, skippedEmployeeIds, otherCurrencyEmployees, unpaidOvertimeRequestIds };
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
    // A SAR run in a company that books in another currency is either an old row
    // holding the schema default or a real run for the Saudi staff; the country
    // of the people on it tells the two apart.
    const ambiguous = runs.filter((run) => run.currency === "SAR" && companyCurrency !== "SAR");
    const saudiRuns = new Set<string>();
    if (ambiguous.length > 0) {
      const rows = await this.prisma.payrollPayslip.findMany({
        where: { companyId, runId: { in: ambiguous.map((run) => run.id) } },
        select: { runId: true, employee: { select: { country: true } } },
      });
      for (const row of rows) {
        if (countryKeyOf(row.employee?.country) === "SA") saudiRuns.add(row.runId);
      }
    }

    return runs.map((run) => {
      const agg = byRun.get(run.id);
      const payslips = agg?._count?._all ?? 0;
      const currency =
        run.currency === "SAR" && companyCurrency !== "SAR" && !saudiRuns.has(run.id)
          ? companyCurrency
          : run.currency;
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
      // Approval alone does not publish a payslip. Keep it private until the
      // payroll has been posted to the ledger (and is final for employees).
      where: { companyId, employeeId: employee.id, run: { status: "POSTED", deletedAt: null } },
      orderBy: { createdAt: "desc" },
      take: 50,
      include: {
        run: {
          select: {
            code: true,
            status: true,
            periodId: true,
            currency: true,
            paidAt: true,
            period: { select: { name: true, startDate: true, endDate: true } },
          },
        },
      },
    });
  }

  async approveRun(companyId: string, actorId: string, runId: string) {
    const run = await this.prisma.payrollRun.findFirst({ where: { id: runId, companyId, deletedAt: null } });
    if (!run) throw new NotFoundException("Payroll run not found");
    if (run.status !== "DRAFT") {
      throw new ConflictException(`Only DRAFT runs can be approved (current: ${run.status})`);
    }
    const approved = await this.prisma.payrollRun.updateMany({
      where: { id: run.id, companyId, status: "DRAFT" },
      data: { status: "APPROVED", approvedById: actorId, approvedAt: new Date() },
    });
    if (approved.count !== 1) throw new ConflictException("Payroll run changed while it was being approved");
    const updated = await this.prisma.payrollRun.findUniqueOrThrow({ where: { id: run.id } });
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
    const updated = await this.prisma.$transaction(async (tx) => {
      // guarded on the status: a run that was posted meanwhile keeps its entry
      const cancelled = await tx.payrollRun.updateMany({
        where: { id: run.id, companyId, status: { in: ["DRAFT", "PENDING_APPROVAL", "APPROVED"] } },
        data: { status: "CANCELLED" },
      });
      if (cancelled.count !== 1) {
        throw new ConflictException("Payroll run changed while it was being cancelled");
      }
      await tx.overtimeRequest.updateMany({
        where: {
          companyId,
          payrollRunId: run.id,
          status: "APPROVED",
        },
        data: { payrollRunId: null },
      });
      return tx.payrollRun.findUniqueOrThrow({ where: { id: run.id } });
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
    // The ledger is kept in the company's currency. A run in another one needs
    // the rate it is booked at; adding its raw figures would mix currencies.
    const ledgerCurrency = enrichedRun.companyCurrency ?? currency;
    const sameCurrency = ledgerCurrency === currency;
    if (!sameCurrency && !(Number.isFinite(input.exchangeRate) && (input.exchangeRate as number) > 0)) {
      throw new BadRequestException({
        message: `This run is in ${currency} but the ledger is in ${ledgerCurrency}: pass exchangeRate (${ledgerCurrency} per 1 ${currency})`,
        code: "PAYROLL_EXCHANGE_RATE_REQUIRED",
      });
    }
    const ledgerTotal = sameCurrency ? netTotal : Math.round(netTotal * (input.exchangeRate as number));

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
      // Claim the run first. Of two simultaneous posts only one can move it out
      // of APPROVED, so the ledger is written exactly once.
      const claimed = await tx.payrollRun.updateMany({
        where: { id: run.id, companyId, status: "APPROVED" },
        data: { status: "POSTED", postedById: actorId, postedAt: new Date() },
      });
      if (claimed.count !== 1) {
        throw new ConflictException("Payroll run was already posted or changed");
      }
      let journalEntryId: string | null = null;
      if (netTotal > 0) {
        const entry = await tx.journalEntry.create({
          data: {
            companyId,
            journalId: journal.id,
            journalNumber: await DocumentSequencesService.nextNumber(tx, companyId, "payroll"),
            date: postDate,
            reference: input.reference ?? run.code,
            memo: sameCurrency
              ? `ترحيل تلقائي من مسير رواتب ${run.code}`
              : `ترحيل تلقائي من مسير رواتب ${run.code} (${(netTotal / 100).toFixed(2)} ${currency} × ${input.exchangeRate})`,
            status: "POSTED",
            createdById: actorId,
            postedById: actorId,
            postedAt: new Date(),
            totalDebit: ledgerTotal,
            totalCredit: ledgerTotal,
            currency: ledgerCurrency,
            sourceType: "PayrollRun",
            sourceId: run.id,
            items: {
              create: [
                {
                  companyId,
                  account: { connect: { id: expenseAccount.id } },
                  description: `رواتب مسير ${run.code}`,
                  debit: ledgerTotal,
                  credit: 0,
                  lineNumber: 1,
                },
                {
                  companyId,
                  account: { connect: { id: payableAccount.id } },
                  description: `مستحقات مسير ${run.code}`,
                  debit: 0,
                  credit: ledgerTotal,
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
          data: { currentBalance: { increment: ledgerTotal } },
        });
        await tx.account.update({
          where: { id: payableAccount.id },
          data: { currentBalance: { decrement: ledgerTotal } },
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
        data: { journalEntryId },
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
        link: "/people/payroll",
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

  /**
   * Records that a posted run was actually paid: the liability the posting
   * created is settled against cash or bank. One payment per run.
   */
  async payRun(companyId: string, actorId: string, runId: string, input: PayPayrollRunInput) {
    const run = await this.prisma.payrollRun.findFirst({ where: { id: runId, companyId, deletedAt: null } });
    if (!run) throw new NotFoundException("Payroll run not found");
    if (run.paidAt) return this.enrichRun(companyId, run);
    if (run.status !== "POSTED" || !run.journalEntryId) {
      throw new ConflictException(`Only POSTED runs can be paid (current: ${run.status})`);
    }
    const accrual = await this.prisma.journalEntry.findFirst({
      where: { id: run.journalEntryId, companyId },
      include: { items: true, reversal: { select: { id: true } } },
    });
    const payable = accrual?.items.find((item) => item.credit > 0);
    if (!accrual || !payable) throw new ConflictException("The posted payroll entry could not be found");
    if (accrual.reversal) throw new ConflictException("The payroll entry was reversed; there is nothing to pay");

    const candidates = await this.prisma.account.findMany({
      where: {
        companyId,
        type: "ASSET",
        isActive: true,
        deletedAt: null,
        ...(input.paymentAccountId
          ? { id: input.paymentAccountId }
          : { code: { in: ["1120", "1102", "1110", "1101"] } }),
      },
    });
    const paymentAccount = input.paymentAccountId
      ? candidates[0]
      : ["1120", "1102", "1110", "1101"]
          .map((code) => candidates.find((account) => account.code === code))
          .find(Boolean);
    if (!paymentAccount) {
      throw new BadRequestException("paymentAccountId must reference an active cash or bank (ASSET) account of the company");
    }
    const paidAt = input.date ? new Date(input.date) : new Date();
    if (Number.isNaN(paidAt.getTime())) throw new BadRequestException("Invalid payment date");
    const fiscalPeriod = await this.prisma.fiscalPeriod.findFirst({
      where: { companyId, startDate: { lte: paidAt }, endDate: { gte: paidAt } },
      select: { isClosed: true },
    });
    if (fiscalPeriod?.isClosed) {
      throw new BadRequestException("Fiscal period covering the payment date is closed");
    }
    const amount = accrual.totalCredit;

    const paid = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.payrollRun.updateMany({
        where: { id: run.id, companyId, status: "POSTED", paidAt: null },
        data: { paidAt, paidById: actorId, paymentReference: input.reference?.trim() || null },
      });
      if (claimed.count !== 1) throw new ConflictException("Payroll run was already paid");
      const entry = await tx.journalEntry.create({
        data: {
          companyId,
          journalId: accrual.journalId,
          journalNumber: await DocumentSequencesService.nextNumber(tx, companyId, "payroll"),
          date: paidAt,
          reference: input.reference?.trim() || `${run.code}-PAY`,
          memo: `سداد مسير رواتب ${run.code}`,
          status: "POSTED",
          createdById: actorId,
          postedById: actorId,
          postedAt: new Date(),
          totalDebit: amount,
          totalCredit: amount,
          currency: accrual.currency,
          sourceType: "PayrollPayment",
          sourceId: run.id,
          items: {
            create: [
              {
                companyId,
                account: { connect: { id: payable.accountId } },
                description: `سداد مستحقات مسير ${run.code}`,
                debit: amount,
                credit: 0,
                lineNumber: 1,
              },
              {
                companyId,
                account: { connect: { id: paymentAccount.id } },
                description: `صرف رواتب مسير ${run.code}`,
                debit: 0,
                credit: amount,
                lineNumber: 2,
              },
            ],
          },
        },
      });
      await tx.account.update({
        where: { id: payable.accountId },
        data: { currentBalance: { increment: amount } },
      });
      await tx.account.update({
        where: { id: paymentAccount.id },
        data: { currentBalance: { decrement: amount } },
      });
      return tx.payrollRun.update({
        where: { id: run.id },
        data: { paymentJournalEntryId: entry.id },
      });
    });
    await this.auditRecord(companyId, actorId, "PAYROLL_RUN_PAID", run.id, {
      code: run.code,
      amount,
      currency: accrual.currency,
      paymentAccountId: paymentAccount.id,
      journalEntryId: paid.paymentJournalEntryId,
    });
    return this.enrichRun(companyId, paid);
  }
}
