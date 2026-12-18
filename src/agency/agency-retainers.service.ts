import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../common/prisma.service.js";
import { AuditService } from "../audit/audit.service.js";
import { InvoicesService } from "../finance/invoices.service.js";
import { assertTenantRefs } from "../common/tenant-refs.js";
import { orderByOf, parseSort } from "../common/dto/list-query.dto.js";
import {
  decimalOf,
  minorUnitsOf,
  money,
  pageParams,
  startOfMonth,
  startOfNextMonth,
  toIso,
} from "./agency.util.js";

const RETAINER_SORT_FIELDS = ["createdAt", "name", "code", "monthlyAmount", "startsAt"] as const;
const RETAINER_STATUSES = ["active", "paused", "ended"] as const;

export interface RetainerListQuery {
  page?: number | string;
  limit?: number | string;
  q?: string;
  sort?: string;
  status?: string;
  clientId?: string;
}

function presentRetainer(retainer: any) {
  return {
    id: retainer.id,
    code: retainer.code,
    name: retainer.name,
    clientId: retainer.clientId,
    contractId: retainer.contractId ?? null,
    monthlyAmount: money(retainer.monthlyAmount),
    currency: retainer.currency,
    billingDay: retainer.billingDay,
    startsAt: toIso(retainer.startsAt),
    endsAt: toIso(retainer.endsAt),
    status: retainer.status,
    autoInvoice: Boolean(retainer.autoInvoice),
    notes: retainer.notes ?? null,
    createdAt: toIso(retainer.createdAt),
    updatedAt: toIso(retainer.updatedAt),
  };
}

function presentRun(run: any) {
  return {
    id: run.id,
    retainerId: run.retainerId,
    periodStart: toIso(run.periodStart),
    periodEnd: toIso(run.periodEnd),
    amount: money(run.amount),
    currency: run.currency,
    status: run.status,
    invoiceId: run.invoiceId ?? null,
    generatedAt: toIso(run.generatedAt),
  };
}

@Injectable()
export class AgencyRetainersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly invoices: InvoicesService,
  ) {}

  async list(companyId: string, query: RetainerListQuery = {}) {
    const { page, limit, skip, take } = pageParams(query);
    const where: Prisma.MktRetainerWhereInput = {
      companyId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.clientId ? { clientId: query.clientId } : {}),
    };
    const term = (query.q ?? "").trim();
    if (term) {
      where.OR = [
        { name: { contains: term, mode: "insensitive" } },
        { code: { contains: term, mode: "insensitive" } },
      ];
    }
    const orderBy = orderByOf(parseSort(query.sort, RETAINER_SORT_FIELDS, "createdAt:desc"));
    const [rows, total] = await Promise.all([
      this.prisma.mktRetainer.findMany({ where, orderBy, skip, take }),
      this.prisma.mktRetainer.count({ where }),
    ]);
    return { items: rows.map(presentRetainer), total, page, limit };
  }

  async get(companyId: string, id: string) {
    const retainer = await this.prisma.mktRetainer.findFirst({
      where: { id, companyId },
      include: { runs: { orderBy: { periodStart: "desc" } } },
    });
    if (!retainer) throw new NotFoundException("Retainer not found");
    const invoiced = retainer.runs
      .filter((run) => run.status !== "void")
      .reduce((sum, run) => sum.plus(decimalOf(run.amount)), decimalOf(0));
    return {
      ...presentRetainer(retainer),
      runs: retainer.runs.map(presentRun),
      invoicedToDate: money(invoiced),
      nextPeriodStart: toIso(this.nextPeriodStart(retainer, retainer.runs)),
    };
  }

  async create(companyId: string, actorId: string, dto: Record<string, any>) {
    if (!dto?.name || String(dto.name).trim() === "") {
      throw new BadRequestException({
        message: "Retainer name is required",
        errors: { name: ["name is required"] },
      });
    }
    if (!dto?.clientId) {
      throw new BadRequestException({
        message: "Retainer client is required",
        errors: { clientId: ["clientId is required"] },
      });
    }
    await assertTenantRefs(companyId, [
      { value: dto.clientId, model: this.prisma.customer, label: "client", softDelete: true },
      { value: dto.contractId, model: this.prisma.crmContract, label: "contract" },
    ]);
    const amount = decimalOf(dto.monthlyAmount);
    if (amount.lte(0)) {
      throw new BadRequestException({
        message: "The retainer amount must be greater than zero",
        errors: { monthlyAmount: ["monthlyAmount must be greater than zero"] },
      });
    }
    const billingDay = Number(dto.billingDay ?? 1);
    // a retainer billed on the 30th would skip February; the day is capped at 28
    if (!Number.isInteger(billingDay) || billingDay < 1 || billingDay > 28) {
      throw new BadRequestException({
        message: "Billing day must be between 1 and 28",
        errors: { billingDay: ["billingDay must be an integer from 1 to 28"] },
      });
    }
    const startsAt = dto.startsAt ? new Date(dto.startsAt) : new Date();
    if (Number.isNaN(startsAt.getTime())) {
      throw new BadRequestException({
        message: "Invalid start date",
        errors: { startsAt: ["startsAt must be an ISO date"] },
      });
    }
    const endsAt = dto.endsAt ? new Date(dto.endsAt) : null;
    if (endsAt && endsAt < startsAt) {
      throw new BadRequestException({
        message: "The end date is before the start date",
        errors: { endsAt: ["endsAt must be on or after startsAt"] },
      });
    }

    let created: any;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        created = await this.prisma.$transaction(async (tx) => {
          const count = await tx.mktRetainer.count({ where: { companyId } });
          return tx.mktRetainer.create({
            data: {
              companyId,
              code: `RET-${String(count + 1 + attempt).padStart(4, "0")}`,
              name: String(dto.name).trim(),
              clientId: dto.clientId,
              contractId: dto.contractId ?? null,
              monthlyAmount: amount.toFixed(2),
              currency: dto.currency ?? "SAR",
              billingDay,
              startsAt,
              endsAt,
              status: "active",
              autoInvoice: dto.autoInvoice === undefined ? true : Boolean(dto.autoInvoice),
              notes: dto.notes ?? null,
            },
          });
        });
        break;
      } catch (error: any) {
        if (error?.code !== "P2002" || attempt === 4) throw error;
      }
    }
    if (!created) throw new ConflictException("Could not allocate a retainer code");

    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "MKT_RETAINER_CREATED",
      resourceType: "MktRetainer",
      resourceId: created.id,
      after: { code: created.code, monthlyAmount: money(created.monthlyAmount) },
    });
    return presentRetainer(created);
  }

  async update(companyId: string, actorId: string, id: string, dto: Record<string, any>) {
    const retainer = await this.prisma.mktRetainer.findFirst({ where: { id, companyId } });
    if (!retainer) throw new NotFoundException("Retainer not found");
    await assertTenantRefs(companyId, [
      { value: dto.clientId, model: this.prisma.customer, label: "client", softDelete: true },
      { value: dto.contractId, model: this.prisma.crmContract, label: "contract" },
    ]);
    if (dto.status !== undefined && !RETAINER_STATUSES.includes(dto.status)) {
      throw new BadRequestException({
        message: "Unknown retainer status",
        errors: { status: [`status must be one of: ${RETAINER_STATUSES.join(", ")}`] },
      });
    }
    if (dto.monthlyAmount !== undefined && decimalOf(dto.monthlyAmount).lte(0)) {
      throw new BadRequestException({
        message: "The retainer amount must be greater than zero",
        errors: { monthlyAmount: ["monthlyAmount must be greater than zero"] },
      });
    }
    const billingDay = dto.billingDay === undefined ? undefined : Number(dto.billingDay);
    if (billingDay !== undefined && (!Number.isInteger(billingDay) || billingDay < 1 || billingDay > 28)) {
      throw new BadRequestException({
        message: "Billing day must be between 1 and 28",
        errors: { billingDay: ["billingDay must be an integer from 1 to 28"] },
      });
    }

    const updated = await this.prisma.mktRetainer.update({
      where: { id: retainer.id },
      data: {
        ...(dto.name !== undefined && { name: String(dto.name).trim() }),
        ...(dto.clientId !== undefined && { clientId: dto.clientId }),
        ...(dto.contractId !== undefined && { contractId: dto.contractId }),
        ...(dto.monthlyAmount !== undefined && {
          monthlyAmount: decimalOf(dto.monthlyAmount).toFixed(2),
        }),
        ...(dto.currency !== undefined && { currency: dto.currency }),
        ...(billingDay !== undefined && { billingDay }),
        ...(dto.startsAt !== undefined && { startsAt: new Date(dto.startsAt) }),
        ...(dto.endsAt !== undefined && { endsAt: dto.endsAt ? new Date(dto.endsAt) : null }),
        ...(dto.status !== undefined && { status: dto.status }),
        ...(dto.autoInvoice !== undefined && { autoInvoice: Boolean(dto.autoInvoice) }),
        ...(dto.notes !== undefined && { notes: dto.notes }),
      },
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "MKT_RETAINER_UPDATED",
      resourceType: "MktRetainer",
      resourceId: retainer.id,
    });
    return presentRetainer(updated);
  }

  async listRuns(companyId: string, retainerId: string) {
    const retainer = await this.prisma.mktRetainer.findFirst({
      where: { id: retainerId, companyId },
      select: { id: true },
    });
    if (!retainer) throw new NotFoundException("Retainer not found");
    const rows = await this.prisma.mktRetainerRun.findMany({
      where: { companyId, retainerId },
      orderBy: { periodStart: "desc" },
    });
    return { items: rows.map(presentRun), total: rows.length };
  }

  /**
   * Generates the next period's invoice. The run row is written first: its
   * unique (retainer, periodStart) is what makes a second click, a retry, or
   * two callers at once produce one invoice instead of two.
   */
  async generate(companyId: string, actorId: string, retainerId: string, dto: Record<string, any> = {}) {
    const retainer = await this.prisma.mktRetainer.findFirst({
      where: { id: retainerId, companyId },
    });
    if (!retainer) throw new NotFoundException("Retainer not found");
    if (retainer.status !== "active") {
      throw new BadRequestException({
        message: `A ${retainer.status} retainer does not generate invoices`,
        errors: { status: [`retainer is ${retainer.status}`] },
      });
    }

    const runs = await this.prisma.mktRetainerRun.findMany({
      where: { companyId, retainerId: retainer.id },
      orderBy: { periodStart: "desc" },
      take: 1,
    });
    const periodStart = dto?.periodStart
      ? startOfMonth(new Date(dto.periodStart))
      : this.nextPeriodStart(retainer, runs);
    if (Number.isNaN(periodStart.getTime())) {
      throw new BadRequestException({
        message: "Invalid period",
        errors: { periodStart: ["periodStart must be an ISO date"] },
      });
    }
    if (periodStart < startOfMonth(retainer.startsAt)) {
      throw new BadRequestException({
        message: "The period starts before the retainer does",
        errors: { periodStart: ["periodStart must be on or after the retainer start"] },
      });
    }
    if (retainer.endsAt && periodStart > retainer.endsAt) {
      throw new BadRequestException({
        message: "The retainer has ended",
        errors: { periodStart: ["periodStart is after the retainer end"] },
      });
    }

    const existing = await this.prisma.mktRetainerRun.findFirst({
      where: { companyId, retainerId: retainer.id, periodStart },
    });
    if (existing) {
      return { ...presentRun(existing), alreadyGenerated: true };
    }

    let run: any;
    try {
      run = await this.prisma.mktRetainerRun.create({
        data: {
          companyId,
          retainerId: retainer.id,
          periodStart,
          periodEnd: startOfNextMonth(periodStart),
          amount: decimalOf(retainer.monthlyAmount).toFixed(2),
          currency: retainer.currency,
          status: "pending",
        },
      });
    } catch (error: any) {
      if (error?.code === "P2002") {
        const concurrent = await this.prisma.mktRetainerRun.findFirst({
          where: { companyId, retainerId: retainer.id, periodStart },
        });
        if (concurrent) return { ...presentRun(concurrent), alreadyGenerated: true };
      }
      throw error;
    }

    // the invoice is written through finance so numbering, tax and the ledger
    // stay in one place; a retainer invoice is a draft until finance issues it
    const invoice = await this.invoices.create(
      {
        companyId,
        customerId: retainer.clientId,
        status: "DRAFT",
        issueDate: periodStart,
        dueDate: startOfNextMonth(periodStart),
        currency: retainer.currency,
        notes: `${retainer.name} — ${periodStart.toISOString().slice(0, 7)}`,
      },
      [
        {
          description: `${retainer.name} (${periodStart.toISOString().slice(0, 7)})`,
          quantity: 1,
          unitPrice: minorUnitsOf(retainer.monthlyAmount),
        },
      ],
      companyId,
      actorId,
    );

    const invoiced = await this.prisma.mktRetainerRun.update({
      where: { id: run.id },
      data: { status: "invoiced", invoiceId: invoice.id },
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "MKT_RETAINER_INVOICED",
      resourceType: "MktRetainerRun",
      resourceId: invoiced.id,
      after: {
        retainerId: retainer.id,
        periodStart: invoiced.periodStart,
        invoiceId: invoice.id,
        amount: money(invoiced.amount),
      },
    });
    return { ...presentRun(invoiced), alreadyGenerated: false };
  }

  async markRunPaid(companyId: string, actorId: string, runId: string) {
    const run = await this.prisma.mktRetainerRun.findFirst({ where: { id: runId, companyId } });
    if (!run) throw new NotFoundException("Retainer run not found");
    if (run.status === "void") throw new ConflictException("This run is void");
    const updated = await this.prisma.mktRetainerRun.update({
      where: { id: run.id },
      data: { status: "paid" },
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "MKT_RETAINER_RUN_PAID",
      resourceType: "MktRetainerRun",
      resourceId: run.id,
    });
    return presentRun(updated);
  }

  /**
   * A run with an invoice on it is not voidable here: the invoice is a real
   * document in finance and cancelling it is finance's decision, not this
   * module's.
   */
  async voidRun(companyId: string, actorId: string, runId: string) {
    const run = await this.prisma.mktRetainerRun.findFirst({ where: { id: runId, companyId } });
    if (!run) throw new NotFoundException("Retainer run not found");
    if (run.invoiceId) {
      throw new ConflictException(
        "This run already produced an invoice; cancel it in finance before voiding the run",
      );
    }
    const updated = await this.prisma.mktRetainerRun.update({
      where: { id: run.id },
      data: { status: "void" },
    });
    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "MKT_RETAINER_RUN_VOIDED",
      resourceType: "MktRetainerRun",
      resourceId: run.id,
    });
    return presentRun(updated);
  }

  /** The money the active retainers are expected to bill next month. */
  async forecast(companyId: string) {
    const retainers = await this.prisma.mktRetainer.findMany({
      where: { companyId, status: "active" },
      orderBy: { startsAt: "asc" },
    });
    let total = decimalOf(0);
    const items = retainers.map((retainer) => {
      total = total.plus(decimalOf(retainer.monthlyAmount));
      return {
        ...presentRetainer(retainer),
        nextPeriodStart: toIso(startOfMonth(new Date())),
      };
    });
    return { items, total: items.length, monthlyTotal: money(total) };
  }

  private nextPeriodStart(retainer: any, runs: Array<{ periodStart: Date }>): Date {
    const latest = runs.length > 0 ? startOfMonth(new Date(runs[0].periodStart)) : null;
    if (!latest) return startOfMonth(new Date(retainer.startsAt));
    return startOfNextMonth(latest);
  }
}
