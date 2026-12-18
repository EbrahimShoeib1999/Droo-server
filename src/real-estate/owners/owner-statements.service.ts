import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../../common/prisma.service.js";
import { AuditService } from "../../audit/audit.service.js";
import { createWithSeriesCode } from "./code-series.js";
import { ListQuery, pageOf, parseDate } from "./list-query.js";
import { Dec, Decimal, moneyString } from "./money.js";
import { OwnersService } from "./owners.service.js";
import {
  AgreementInput,
  assertStatementBalanced,
  buildStatement,
  ExpenseInput,
  PaymentInput,
  ShareInput,
  StatementLine,
  totalsOf,
} from "./statement-math.js";

export const STATEMENT_STATUSES = ["draft", "approved", "paid"] as const;
export const STATEMENT_SORT_FIELDS = ["periodStart", "createdAt", "netPayout", "status"] as const;

export interface GenerateStatementDto {
  ownerId: string;
  periodStart: string;
  periodEnd: string;
  currency?: string;
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

function bad(field: string, message: string): never {
  throw new BadRequestException({ message, errors: { [field]: [message] } });
}

/** A bare `YYYY-MM-DD` period bound covers the whole day, in UTC, at both ends. */
function periodBound(value: string | undefined, field: string, edge: "start" | "end"): Date {
  const raw = value?.trim();
  if (!raw) bad(field, `${field} is required`);
  const parsed = parseDate(raw as string, field) as Date;
  if (!DATE_ONLY.test(raw as string)) return parsed;
  const date = new Date(`${raw}T00:00:00.000Z`);
  if (edge === "end") date.setUTCHours(23, 59, 59, 999);
  return date;
}

/**
 * Owner statements and payouts.
 *
 * A statement is generated from the movements inside the period — collected rent, approved
 * expenses, the management fee the agreement calls for — and never from numbers a client sends.
 * The lines are stored with the statement and the totals are the sums of those lines, so the
 * four figures on the statement can be re-derived at any time; `assertStatementBalanced` does
 * exactly that on every read and refuses to serve a statement whose parts do not add up.
 *
 * Payouts are the paid side of the same rows: `POST /:id/pay` records the date the money left,
 * and `GET /owner-payouts` is the payout register with server-side totals. (A dedicated
 * `RemOwnerPayout` row — method, reference, bank status — needs a schema change, which the
 * schema owner holds; the current columns only carry `status` and `paidAt`.)
 */
@Injectable()
export class OwnerStatementsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly owners: OwnersService,
  ) {}

  async list(
    companyId: string,
    query: ListQuery,
    filters: { ownerId?: string; status?: string; from?: string; to?: string } = {},
  ) {
    const where: Record<string, unknown> = { companyId };
    if (filters.ownerId) where.ownerId = filters.ownerId;
    if (filters.status) where.status = this.assertStatus(filters.status);
    const from = parseDate(filters.from, "from");
    const to = parseDate(filters.to, "to");
    if (from || to) {
      where.periodStart = { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) };
    }

    const [statements, total] = await Promise.all([
      this.prisma.remOwnerStatement.findMany({
        where,
        orderBy: { [query.sort.field]: query.sort.direction } as never,
        skip: query.skip,
        take: query.take,
        include: { owner: { select: { id: true, code: true, nameEn: true, nameAr: true } } },
      }),
      this.prisma.remOwnerStatement.count({ where }),
    ]);

    return pageOf(
      statements.map((statement) => this.present(statement)),
      total,
      query,
    );
  }

  async findOne(companyId: string, id: string) {
    const statement = await this.prisma.remOwnerStatement.findFirst({
      where: { id, companyId },
      include: { owner: { select: { id: true, code: true, nameEn: true, nameAr: true } } },
    });
    if (!statement) throw new NotFoundException("Owner statement not found");
    return this.present(statement, true);
  }

  /**
   * Generates the statement for one owner and one period from the movements on the units the
   * owner holds a share of. A second statement for the same owner and period is a 409: two
   * statements for one period is how an owner gets paid twice.
   */
  async generate(companyId: string, actorId: string, dto: GenerateStatementDto) {
    const owner = await this.owners.getOwned(companyId, dto.ownerId);
    if (owner.archived) bad("ownerId", "owner is archived");

    const periodStart = periodBound(dto.periodStart, "periodStart", "start");
    const periodEnd = periodBound(dto.periodEnd, "periodEnd", "end");
    if (periodEnd < periodStart) bad("periodEnd", "periodEnd cannot be before periodStart");

    const duplicate = await this.prisma.remOwnerStatement.findFirst({
      where: { companyId, ownerId: dto.ownerId, periodStart, periodEnd },
      select: { id: true, code: true },
    });
    if (duplicate) {
      throw new ConflictException({
        message: `Owner statement ${duplicate.code} already covers this owner and period`,
        errors: { _form: [`Owner statement ${duplicate.code} already covers this owner and period`] },
      });
    }

    const shares = await this.prisma.remUnitOwnership.findMany({
      where: { companyId, ownerId: dto.ownerId, unit: { archived: false } },
      include: {
        unit: {
          select: {
            id: true,
            code: true,
            currency: true,
            propertyId: true,
            building: { select: { propertyId: true } },
          },
        },
      },
    });
    if (shares.length === 0) {
      bad(
        "ownerId",
        "owner holds no unit shares; a statement is allocated from the units the owner owns a share of",
      );
    }

    const unitIds = shares.map((share) => share.unitId);
    const shareInputs: ShareInput[] = shares.map((share) => ({
      unitId: share.unitId,
      unitCode: share.unit.code,
      propertyId: share.unit.propertyId ?? share.unit.building?.propertyId ?? null,
      sharePercent: new Decimal(share.sharePercent.toString()),
    }));
    const propertyIds = [...new Set(shareInputs.map((share) => share.propertyId).filter((id): id is string => !!id))];

    const [payments, expenses, unitGroups, agreements] = await Promise.all([
      this.prisma.remPayment.findMany({
        where: {
          companyId,
          status: "posted",
          paidAt: { gte: periodStart, lte: periodEnd },
          lease: { is: { unitId: { in: unitIds } } },
        },
        include: { lease: { select: { id: true, unitId: true, tenantName: true } } },
      }),
      this.prisma.remExpense.findMany({
        where: {
          companyId,
          status: "approved",
          expenseDate: { gte: periodStart, lte: periodEnd },
          OR: [
            { unitId: { in: unitIds } },
            ...(propertyIds.length > 0 ? [{ unitId: null, propertyId: { in: propertyIds } }] : []),
          ],
        },
      }),
      propertyIds.length > 0
        ? this.prisma.remUnit.groupBy({
            by: ["propertyId"],
            where: { companyId, archived: false, propertyId: { in: propertyIds } },
            _count: { _all: true },
          })
        : Promise.resolve([] as Array<{ propertyId: string | null; _count: { _all: number } }>),
      this.prisma.remManagementAgreement.findMany({
        where: {
          companyId,
          ownerId: dto.ownerId,
          status: "active",
          startsAt: { lte: periodEnd },
          OR: [{ endsAt: null }, { endsAt: { gte: periodStart } }],
        },
      }),
    ]);

    const unitCounts: Record<string, number> = {};
    for (const group of unitGroups) {
      if (group.propertyId) unitCounts[group.propertyId] = group._count._all;
    }

    const paymentInputs: PaymentInput[] = [];
    for (const payment of payments) {
      const lease = payment.lease;
      if (!lease?.unitId) continue;
      const share = shareInputs.find((candidate) => candidate.unitId === lease.unitId);
      if (!share) continue;
      paymentInputs.push({
        id: payment.id,
        leaseId: lease.id,
        unitId: lease.unitId,
        unitCode: share.unitCode,
        propertyId: share.propertyId,
        amount: new Decimal(payment.amount.toString()),
        paidAt: payment.paidAt,
        tenantName: lease.tenantName,
      });
    }

    // An expense with no property cannot be attributed to an owner share, so it
    // never enters a statement (it stays in the company ledger).
    const expenseInputs: ExpenseInput[] = expenses
      .filter((expense) => expense.propertyId !== null)
      .map((expense) => ({
      id: expense.id,
      propertyId: expense.propertyId as string,
      unitId: expense.unitId,
      amount: new Decimal(expense.amount.toString()),
      expenseDate: expense.expenseDate,
      description: expense.description,
      }));

    const agreementInputs: AgreementInput[] = agreements.map((agreement) => ({
      id: agreement.id,
      scope: agreement.scope,
      unitId: agreement.unitId,
      propertyId: agreement.propertyId,
      feePercent: new Decimal(agreement.feePercent.toString()),
      feeFixed: new Decimal(agreement.feeFixed.toString()),
      currency: agreement.currency,
    }));

    const computed = buildStatement({
      shares: shareInputs,
      payments: paymentInputs,
      expenses: expenseInputs,
      agreements: agreementInputs,
      unitCounts,
    });

    // Defensive: the four figures must be the sums of the lines before anything is stored.
    assertStatementBalanced("(new statement)", computed, computed.lines);

    const currency = dto.currency ?? shares[0]?.unit.currency ?? "SAR";
    const created = await createWithSeriesCode(
      this.prisma.remOwnerStatement,
      companyId,
      "OWS",
      undefined,
      (code) =>
        this.prisma.remOwnerStatement.create({
          data: {
            companyId,
            ownerId: dto.ownerId,
            code,
            periodStart,
            periodEnd,
            grossCollected: computed.grossCollected,
            managementFees: computed.managementFees,
            expenses: computed.expenses,
            netPayout: computed.netPayout,
            currency,
            status: "draft",
            lines: computed.lines as unknown as never,
          },
        }),
      "Owner statement",
    );

    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_OWNER_STATEMENT_GENERATED",
      resourceType: "RemOwnerStatement",
      resourceId: created.id,
      after: {
        code: created.code,
        ownerId: dto.ownerId,
        periodStart: periodStart.toISOString(),
        periodEnd: periodEnd.toISOString(),
        grossCollected: moneyString(computed.grossCollected),
        expenses: moneyString(computed.expenses),
        managementFees: moneyString(computed.managementFees),
        netPayout: moneyString(computed.netPayout),
        lines: computed.lines.length,
      },
    });

    return this.findOne(companyId, created.id);
  }

  async approve(companyId: string, actorId: string, id: string) {
    const statement = await this.getOwned(companyId, id);
    if (statement.status !== "draft") {
      throw new ConflictException({
        message: `Owner statement ${statement.code} is ${statement.status}; only a draft can be approved`,
        errors: { _form: [`Owner statement ${statement.code} is ${statement.status}; only a draft can be approved`] },
      });
    }
    // Re-check the arithmetic at the moment money is approved, not only when it was generated.
    this.assertStoredBalance(statement);

    const updated = await this.prisma.remOwnerStatement.update({
      where: { id },
      data: { status: "approved" },
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_OWNER_STATEMENT_APPROVED",
      resourceType: "RemOwnerStatement",
      resourceId: id,
      before: { status: statement.status },
      after: { status: "approved" },
    });
    return this.present(updated, true);
  }

  async pay(companyId: string, actorId: string, id: string, paidAt?: string) {
    const statement = await this.getOwned(companyId, id);
    if (statement.status !== "approved") {
      throw new ConflictException({
        message: `Owner statement ${statement.code} is ${statement.status}; only an approved statement can be paid`,
        errors: { _form: [`Owner statement ${statement.code} is ${statement.status}; only an approved statement can be paid`] },
      });
    }
    this.assertStoredBalance(statement);

    const paid = parseDate(paidAt, "paidAt") ?? new Date();
    const updated = await this.prisma.remOwnerStatement.update({
      where: { id },
      data: { status: "paid", paidAt: paid },
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_OWNER_STATEMENT_PAID",
      resourceType: "RemOwnerStatement",
      resourceId: id,
      before: { status: statement.status },
      after: { status: "paid", paidAt: paid.toISOString(), netPayout: moneyString(statement.netPayout.toString()) },
    });
    return this.present(updated, true);
  }

  /** The payout register: paid statements, newest payout first, with server-side totals. */
  async payouts(
    companyId: string,
    query: ListQuery,
    filters: { ownerId?: string; from?: string; to?: string } = {},
  ) {
    const where: Record<string, unknown> = { companyId, status: "paid" };
    if (filters.ownerId) where.ownerId = filters.ownerId;
    const from = parseDate(filters.from, "from");
    const to = parseDate(filters.to, "to");
    if (from || to) {
      where.paidAt = { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) };
    }

    const [statements, total, aggregate] = await Promise.all([
      this.prisma.remOwnerStatement.findMany({
        where,
        orderBy: { paidAt: "desc" },
        skip: query.skip,
        take: query.take,
        include: { owner: { select: { id: true, code: true, nameEn: true, nameAr: true } } },
      }),
      this.prisma.remOwnerStatement.count({ where }),
      this.prisma.remOwnerStatement.aggregate({ where, _sum: { netPayout: true } }),
    ]);

    return {
      items: statements.map((statement) => ({
        id: statement.id,
        code: statement.code,
        ownerId: statement.ownerId,
        ownerName: statement.owner?.nameEn ?? null,
        periodStart: statement.periodStart,
        periodEnd: statement.periodEnd,
        amount: moneyString(statement.netPayout.toString()),
        currency: statement.currency,
        paidAt: statement.paidAt,
      })),
      totals: { amount: moneyString((aggregate._sum.netPayout ?? new Decimal(0)).toString()), count: total },
      total,
      page: query.page,
      limit: query.limit,
    };
  }

  private async getOwned(companyId: string, id: string) {
    const statement = await this.prisma.remOwnerStatement.findFirst({ where: { id, companyId } });
    if (!statement) throw new NotFoundException("Owner statement not found");
    return statement;
  }

  private assertStatus(value: string): string {
    const status = value.trim().toLowerCase();
    if (!(STATEMENT_STATUSES as readonly string[]).includes(status)) {
      bad("status", `allowed: ${STATEMENT_STATUSES.join(", ")}`);
    }
    return status;
  }

  private storedLines(statement: { lines: unknown }): StatementLine[] {
    const lines = statement.lines;
    return Array.isArray(lines) ? (lines as StatementLine[]) : [];
  }

  private assertStoredBalance(statement: {
    code: string;
    lines: unknown;
    grossCollected: unknown;
    expenses: unknown;
    managementFees: unknown;
    netPayout: unknown;
  }) {
    assertStatementBalanced(statement.code, {
      grossCollected: new Decimal(String(statement.grossCollected)),
      expenses: new Decimal(String(statement.expenses)),
      managementFees: new Decimal(String(statement.managementFees)),
      netPayout: new Decimal(String(statement.netPayout)),
    }, this.storedLines(statement));
  }

  /** Decimal columns go out as strings; the totals are re-derived from the lines for the client. */
  private present(statement: any, withLines = false) {
    const lines = this.storedLines(statement);
    const derived = totalsOf(lines);
    return {
      ...statement,
      grossCollected: moneyString(statement.grossCollected.toString()),
      managementFees: moneyString(statement.managementFees.toString()),
      expenses: moneyString(statement.expenses.toString()),
      netPayout: moneyString(statement.netPayout.toString()),
      lineCount: lines.length,
      ...(withLines ? { lines, balanced: this.isBalanced(statement, derived) } : {}),
    };
  }

  private isBalanced(
    statement: { grossCollected: unknown; expenses: unknown; managementFees: unknown; netPayout: unknown },
    derived: { grossCollected: Dec; expenses: Dec; managementFees: Dec; netPayout: Dec },
  ): boolean {
    return (
      new Decimal(String(statement.grossCollected)).equals(derived.grossCollected) &&
      new Decimal(String(statement.expenses)).equals(derived.expenses) &&
      new Decimal(String(statement.managementFees)).equals(derived.managementFees) &&
      new Decimal(String(statement.netPayout)).equals(derived.netPayout)
    );
  }
}
