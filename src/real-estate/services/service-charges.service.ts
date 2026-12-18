import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../../common/prisma.service.js";
import { AuditService } from "../../audit/audit.service.js";
import { assertTenantRefs } from "../../common/tenant-refs.js";
import { createWithSeriesCode } from "../owners/code-series.js";
import { containsAny, ListQuery, pageOf, parseDate } from "../owners/list-query.js";
import { assertMoneyScale, Decimal, dec, moneyString, sumDecimals } from "../owners/money.js";

export const CHARGE_FREQUENCIES = ["monthly", "quarterly", "yearly", "one_off"] as const;
export const CHARGE_STATUSES = ["pending", "invoiced", "paid", "waived"] as const;
export const CHARGE_SORT_FIELDS = ["dueDate", "amount", "createdAt", "status"] as const;

export interface CreateServiceChargeDto {
  code?: string;
  propertyId?: string | null;
  unitId?: string | null;
  nameEn: string;
  nameAr?: string;
  amount: string | number;
  currency?: string;
  frequency?: string;
  dueDate?: string | null;
  periodStart?: string | null;
  periodEnd?: string | null;
  notes?: string;
}

function bad(field: string, message: string): never {
  throw new BadRequestException({ message, errors: { [field]: [message] } });
}

/**
 * Service charges are what the building costs each unit to run — the charge raised on a unit (or
 * on a property, before it is split) with its own lifecycle: `pending` when raised, `invoiced`
 * when approved for collection, `paid` when the money is in, `waived` when it is written off.
 *
 * The state moves forward only: a paid charge cannot be approved again, and an overpayment is
 * refused rather than clamped, because `paidAmount` is what the collection report reads.
 */
@Injectable()
export class ServiceChargesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(
    companyId: string,
    query: ListQuery,
    filters: {
      propertyId?: string;
      unitId?: string;
      status?: string;
      period?: string;
      from?: string;
      to?: string;
    } = {},
  ) {
    const where: Record<string, unknown> = { companyId };
    if (filters.propertyId) where.propertyId = filters.propertyId;
    if (filters.unitId) where.unitId = filters.unitId;
    if (filters.status) where.status = this.assertStatus(filters.status);
    const search = containsAny(query.q, ["code", "nameEn", "nameAr"]);
    if (search) where.OR = search;

    const from = parseDate(filters.from, "from");
    const to = parseDate(filters.to, "to");
    if (from || to) where.dueDate = { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) };
    if (filters.period) {
      const start = parseDate(`${filters.period}-01`, "period");
      if (!start) bad("period", "period must be YYYY-MM");
      const end = new Date(start);
      end.setUTCMonth(end.getUTCMonth() + 1);
      where.periodStart = { gte: start, lt: end };
    }

    const [charges, total] = await Promise.all([
      this.prisma.remServiceCharge.findMany({
        where,
        orderBy: { [query.sort.field]: query.sort.direction } as never,
        skip: query.skip,
        take: query.take,
      }),
      this.prisma.remServiceCharge.count({ where }),
    ]);

    return pageOf(
      charges.map((charge) => ({
        ...charge,
        amount: moneyString(charge.amount.toString()),
        paidAmount: moneyString(charge.paidAmount.toString()),
      })),
      total,
      query,
    );
  }

  async findOne(companyId: string, id: string) {
    const charge = await this.prisma.remServiceCharge.findFirst({ where: { id, companyId } });
    if (!charge) throw new NotFoundException("Service charge not found");
    return {
      ...charge,
      amount: moneyString(charge.amount.toString()),
      paidAmount: moneyString(charge.paidAmount.toString()),
    };
  }

  async create(companyId: string, actorId: string, dto: CreateServiceChargeDto) {
    if (!dto.propertyId && !dto.unitId) {
      bad("unitId", "a service charge needs a propertyId or a unitId");
    }
    await assertTenantRefs(companyId, [
      { value: dto.propertyId, model: this.prisma.remProperty, label: "propertyId" },
      { value: dto.unitId, model: this.prisma.remUnit, label: "unitId" },
    ]);

    const amount = dec(dto.amount, "amount");
    assertMoneyScale(amount, "amount");
    if (!amount.greaterThan(0)) bad("amount", "amount must be greater than 0");

    const frequency = (dto.frequency ?? "monthly").trim().toLowerCase();
    if (!(CHARGE_FREQUENCIES as readonly string[]).includes(frequency)) {
      bad("frequency", `allowed: ${CHARGE_FREQUENCIES.join(", ")}`);
    }

    const periodStart = parseDate(dto.periodStart ?? undefined, "periodStart") ?? null;
    const periodEnd = parseDate(dto.periodEnd ?? undefined, "periodEnd") ?? null;
    if (periodStart && periodEnd && periodEnd < periodStart) {
      bad("periodEnd", "periodEnd cannot be before periodStart");
    }

    const created = await createWithSeriesCode(
      this.prisma.remServiceCharge,
      companyId,
      "SVC",
      dto.code,
      (code) =>
        this.prisma.remServiceCharge.create({
          data: {
            companyId,
            code,
            propertyId: dto.propertyId ?? null,
            unitId: dto.unitId ?? null,
            nameEn: dto.nameEn,
            nameAr: dto.nameAr,
            amount,
            currency: (dto.currency ?? "SAR").trim().toUpperCase(),
            frequency,
            dueDate: parseDate(dto.dueDate ?? undefined, "dueDate") ?? null,
            periodStart,
            periodEnd,
            notes: dto.notes,
          },
        }),
      "Service charge",
    );

    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_SERVICE_CHARGE_CREATED",
      resourceType: "RemServiceCharge",
      resourceId: created.id,
      after: {
        code: created.code,
        amount: moneyString(created.amount.toString()),
        unitId: created.unitId,
        propertyId: created.propertyId,
      },
    });
    return this.findOne(companyId, created.id);
  }

  /** Approving raises the invoice: `pending` → `invoiced`. */
  async approve(companyId: string, actorId: string, id: string) {
    const charge = await this.getOwned(companyId, id);
    if (charge.status !== "pending") {
      throw new ConflictException({
        message: `Service charge ${charge.code} is ${charge.status}; only a pending charge can be approved`,
        errors: { _form: [`Service charge ${charge.code} is ${charge.status}`] },
      });
    }
    const updated = await this.prisma.remServiceCharge.update({
      where: { id },
      data: { status: "invoiced" },
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_SERVICE_CHARGE_APPROVED",
      resourceType: "RemServiceCharge",
      resourceId: id,
      before: { status: charge.status },
      after: { status: "invoiced" },
    });
    return this.findOne(companyId, updated.id);
  }

  /** Records a collection against an invoiced charge; partial payments accumulate. */
  async pay(companyId: string, actorId: string, id: string, amount?: string | number) {
    const charge = await this.getOwned(companyId, id);
    if (charge.status !== "invoiced" && charge.status !== "pending") {
      throw new ConflictException({
        message: `Service charge ${charge.code} is ${charge.status} and cannot be paid`,
        errors: { _form: [`Service charge ${charge.code} is ${charge.status}`] },
      });
    }
    const total = new Decimal(charge.amount.toString());
    const alreadyPaid = new Decimal(charge.paidAmount.toString());
    const outstanding = total.minus(alreadyPaid);
    const payment = amount === undefined ? outstanding : dec(amount, "amount");
    assertMoneyScale(payment, "amount");
    if (!payment.greaterThan(0)) bad("amount", "amount must be greater than 0");
    if (payment.greaterThan(outstanding)) {
      bad("amount", `amount exceeds the outstanding ${moneyString(outstanding)}`);
    }

    const paidAmount = alreadyPaid.plus(payment);
    const updated = await this.prisma.remServiceCharge.update({
      where: { id },
      data: {
        paidAmount,
        status: paidAmount.equals(total) ? "paid" : charge.status,
      },
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_SERVICE_CHARGE_PAID",
      resourceType: "RemServiceCharge",
      resourceId: id,
      after: { paidAmount: moneyString(paidAmount), status: updated.status },
    });
    return this.findOne(companyId, updated.id);
  }

  /** Writes a charge off. The row stays so the waiver is visible in the collection report. */
  async waive(companyId: string, actorId: string, id: string, reason?: string) {
    const charge = await this.getOwned(companyId, id);
    if (charge.status === "paid") {
      throw new ConflictException({
        message: `Service charge ${charge.code} is already paid`,
        errors: { _form: [`Service charge ${charge.code} is already paid`] },
      });
    }
    const updated = await this.prisma.remServiceCharge.update({
      where: { id },
      data: { status: "waived", notes: reason ?? charge.notes },
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "REM_SERVICE_CHARGE_WAIVED",
      resourceType: "RemServiceCharge",
      resourceId: id,
      before: { status: charge.status },
      after: { status: "waived", reason: reason ?? null },
    });
    return this.findOne(companyId, updated.id);
  }

  /** Server-side totals for the collection screen, from the same filter as the list. */
  async summary(companyId: string, filters: { propertyId?: string; unitId?: string } = {}) {
    const where: Record<string, unknown> = { companyId };
    if (filters.propertyId) where.propertyId = filters.propertyId;
    if (filters.unitId) where.unitId = filters.unitId;

    const groups = await this.prisma.remServiceCharge.groupBy({
      by: ["status", "currency"],
      where,
      _sum: { amount: true, paidAmount: true },
      _count: { _all: true },
    });

    const byStatus = groups.map((group) => ({
      status: group.status,
      currency: group.currency,
      count: group._count._all,
      amount: moneyString((group._sum.amount ?? new Decimal(0)).toString()),
      paidAmount: moneyString((group._sum.paidAmount ?? new Decimal(0)).toString()),
    }));
    return {
      items: byStatus,
      totals: {
        amount: moneyString(
          sumDecimals(groups.map((group) => new Decimal((group._sum.amount ?? 0).toString()))),
        ),
        paidAmount: moneyString(
          sumDecimals(groups.map((group) => new Decimal((group._sum.paidAmount ?? 0).toString()))),
        ),
      },
    };
  }

  private async getOwned(companyId: string, id: string) {
    const charge = await this.prisma.remServiceCharge.findFirst({ where: { id, companyId } });
    if (!charge) throw new NotFoundException("Service charge not found");
    return charge;
  }

  private assertStatus(value: string): string {
    const status = value.trim().toLowerCase();
    if (!(CHARGE_STATUSES as readonly string[]).includes(status)) {
      bad("status", `allowed: ${CHARGE_STATUSES.join(", ")}`);
    }
    return status;
  }
}
