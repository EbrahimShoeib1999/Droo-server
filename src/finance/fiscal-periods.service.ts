import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { AuditService } from "../audit/audit.service.js";
import { Prisma } from "@prisma/client";

export interface CreateFiscalPeriodDto {
  name: string;
  startDate: Date | string;
  endDate: Date | string;
}

export interface UpdateFiscalPeriodDto {
  name?: string;
  isClosed?: boolean;
}

export interface CreateBillingSettingsDto {
  companyProfile?: Record<string, unknown>;
  currencies?: Record<string, unknown>;
  taxes?: Record<string, unknown>;
  paymentMethods?: Record<string, unknown>;
  invoiceSequence?: Record<string, unknown>;
  quotationSequence?: Record<string, unknown>;
  estimateSequence?: Record<string, unknown>;
  proposalSequence?: Record<string, unknown>;
}

export interface UpdateBillingSettingsDto {
  companyProfile?: Record<string, unknown>;
  currencies?: Record<string, unknown>;
  taxes?: Record<string, unknown>;
  paymentMethods?: Record<string, unknown>;
  invoiceSequence?: Record<string, unknown>;
  quotationSequence?: Record<string, unknown>;
  estimateSequence?: Record<string, unknown>;
  proposalSequence?: Record<string, unknown>;
}

export interface CreateDocumentSequenceDto {
  type: string;
  prefix: string;
  nextNumber?: number;
  padding?: number;
}

export interface UpdateDocumentSequenceDto {
  prefix?: string;
  nextNumber?: number;
  padding?: number;
}

@Injectable()
export class FiscalPeriodsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async list(companyId: string) {
    return this.prisma.fiscalPeriod.findMany({
      where: { companyId },
      orderBy: { startDate: "desc" },
    });
  }

  async get(companyId: string, id: string) {
    const period = await this.prisma.fiscalPeriod.findFirst({
      where: { id, companyId },
    });
    if (!period) throw new NotFoundException("Fiscal period not found");
    return period;
  }

  async create(companyId: string, actorId: string, dto: CreateFiscalPeriodDto) {
    const startDate = new Date(dto.startDate);
    const endDate = new Date(dto.endDate);

    if (startDate >= endDate) {
      throw new BadRequestException("Start date must be before end date");
    }

    const overlapping = await this.prisma.fiscalPeriod.findFirst({
      where: {
        companyId,
        OR: [
          { startDate: { lte: endDate }, endDate: { gte: startDate } },
        ],
      },
    });
    if (overlapping) throw new BadRequestException("Fiscal periods cannot overlap");

    const period = await this.prisma.fiscalPeriod.create({
      data: {
        companyId,
        name: dto.name,
        startDate,
        endDate,
        isClosed: false,
      },
    });

    await this.auditService.record(companyId, actorId, {
      action: "FISCAL_PERIOD_CREATED",
      resourceType: "FiscalPeriod",
      resourceId: period.id,
      after: { name: period.name, startDate: period.startDate.toISOString(), endDate: period.endDate.toISOString() },
    });

    return period;
  }

  async update(companyId: string, actorId: string, id: string, dto: UpdateFiscalPeriodDto) {
    const period = await this.prisma.fiscalPeriod.findFirst({
      where: { id, companyId },
    });
    if (!period) throw new NotFoundException("Fiscal period not found");

    if (period.isClosed && dto.isClosed === false) {
      throw new ForbiddenException("Cannot reopen a closed fiscal period");
    }

    if (dto.name !== undefined) {
      const existing = await this.prisma.fiscalPeriod.findFirst({
        where: { companyId, name: dto.name, id: { not: id } },
      });
      if (existing) throw new BadRequestException("Fiscal period name already exists");
    }

    const before = { ...period };
    const updated = await this.prisma.fiscalPeriod.update({
      where: { id },
      data: {
        ...(dto.name !== undefined && { name: dto.name }),
        ...(dto.isClosed !== undefined && { isClosed: dto.isClosed, closedAt: dto.isClosed ? new Date() : null, closedById: dto.isClosed ? actorId : null }),
      },
    });

    await this.auditService.record(companyId, actorId, {
      action: dto.isClosed ? "FISCAL_PERIOD_CLOSED" : "FISCAL_PERIOD_UPDATED",
      resourceType: "FiscalPeriod",
      resourceId: id,
      before: { isClosed: before.isClosed, name: before.name },
      after: { isClosed: updated.isClosed, name: updated.name },
    });

    return updated;
  }

  async close(companyId: string, actorId: string, id: string) {
    const period = await this.prisma.fiscalPeriod.findFirst({
      where: { id, companyId },
    });
    if (!period) throw new NotFoundException("Fiscal period not found");
    if (period.isClosed) throw new BadRequestException("Period already closed");

    const updated = await this.prisma.fiscalPeriod.update({
      where: { id },
      data: { isClosed: true, closedAt: new Date(), closedById: actorId },
    });

    await this.auditService.record(companyId, actorId, {
      action: "FISCAL_PERIOD_CLOSED",
      resourceType: "FiscalPeriod",
      resourceId: id,
      after: { isClosed: true, closedAt: updated.closedAt },
    });

    return updated;
  }
}

@Injectable()
export class BillingSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async get(companyId: string) {
    let settings = await this.prisma.billingSettings.findUnique({
      where: { companyId },
    });
    if (!settings) {
      settings = await this.prisma.billingSettings.create({
        data: {
          companyId,
          companyProfile: {},
          currencies: { base: "SAR", enabled: ["SAR"] },
          taxes: { defaultRate: 15 },
          paymentMethods: { enabled: ["CASH", "BANK_TRANSFER"] },
          invoiceSequence: { prefix: "INV-", nextNumber: 1, padding: 4 },
          quotationSequence: { prefix: "QUO-", nextNumber: 1, padding: 4 },
          estimateSequence: { prefix: "EST-", nextNumber: 1, padding: 4 },
          proposalSequence: { prefix: "PRO-", nextNumber: 1, padding: 4 },
        },
      });
    }
    return settings;
  }

  async update(companyId: string, actorId: string, dto: UpdateBillingSettingsDto) {
    const before = await this.get(companyId);
    const updated = await this.prisma.billingSettings.update({
      where: { companyId },
      data: {
        ...(dto.companyProfile !== undefined && { companyProfile: dto.companyProfile as any }),
        ...(dto.currencies !== undefined && { currencies: dto.currencies as any }),
        ...(dto.taxes !== undefined && { taxes: dto.taxes as any }),
        ...(dto.paymentMethods !== undefined && { paymentMethods: dto.paymentMethods as any }),
        ...(dto.invoiceSequence !== undefined && { invoiceSequence: dto.invoiceSequence as any }),
        ...(dto.quotationSequence !== undefined && { quotationSequence: dto.quotationSequence as any }),
        ...(dto.estimateSequence !== undefined && { estimateSequence: dto.estimateSequence as any }),
        ...(dto.proposalSequence !== undefined && { proposalSequence: dto.proposalSequence as any }),
      },
    });

    await this.auditService.record(companyId, actorId, {
      action: "BILLING_SETTINGS_UPDATED",
      resourceType: "BillingSettings",
      resourceId: companyId,
      before: { currencies: before.currencies, taxes: before.taxes },
      after: { currencies: updated.currencies, taxes: updated.taxes },
    });

    return updated;
  }
}

@Injectable()
export class DocumentSequencesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async list(companyId: string) {
    return this.prisma.documentSequence.findMany({
      where: { companyId },
      orderBy: { type: "asc" },
    });
  }

  async get(companyId: string, id: string) {
    const seq = await this.prisma.documentSequence.findFirst({
      where: { id, companyId },
    });
    if (!seq) throw new NotFoundException("Document sequence not found");
    return seq;
  }

  async getByType(companyId: string, type: string) {
    return this.prisma.documentSequence.findUnique({
      where: { companyId_type: { companyId, type } },
    });
  }

  async create(companyId: string, actorId: string, dto: CreateDocumentSequenceDto) {
    // get-or-create: a screen that asks for a sequence it already has gets it
    // back instead of a conflict it cannot resolve
    const existing = await this.prisma.documentSequence.findUnique({
      where: { companyId_type: { companyId, type: dto.type } },
    });
    if (existing) return existing;

    const seq = await this.prisma.documentSequence.create({
      data: {
        companyId,
        type: dto.type,
        prefix: dto.prefix,
        nextNumber: dto.nextNumber ?? 1,
        padding: dto.padding ?? 4,
      },
    });

    await this.auditService.record(companyId, actorId, {
      action: "DOCUMENT_SEQUENCE_CREATED",
      resourceType: "DocumentSequence",
      resourceId: seq.id,
      after: { type: seq.type, prefix: seq.prefix, nextNumber: seq.nextNumber },
    });

    return seq;
  }

  async update(companyId: string, actorId: string, id: string, dto: UpdateDocumentSequenceDto) {
    const seq = await this.prisma.documentSequence.findFirst({
      where: { id, companyId },
    });
    if (!seq) throw new NotFoundException("Document sequence not found");

    const before = { ...seq };
    const updated = await this.prisma.documentSequence.update({
      where: { id },
      data: {
        ...(dto.prefix !== undefined && { prefix: dto.prefix }),
        ...(dto.nextNumber !== undefined && { nextNumber: dto.nextNumber }),
        ...(dto.padding !== undefined && { padding: dto.padding }),
      },
    });

    await this.auditService.record(companyId, actorId, {
      action: "DOCUMENT_SEQUENCE_UPDATED",
      resourceType: "DocumentSequence",
      resourceId: id,
      before: { prefix: before.prefix, nextNumber: before.nextNumber },
      after: { prefix: updated.prefix, nextNumber: updated.nextNumber },
    });

    return updated;
  }

  /**
   * Draws the next number for a document type. One statement does the read and
   * the increment, so two callers never get the same number and a transaction
   * that rolls back does not burn a number twice. Callers inside a transaction
   * pass their client and the number rolls back with the rest of the work.
   */
  static async nextNumber(
    client: any,
    companyId: string,
    type: string,
  ): Promise<string> {
    // a qualified type ("invoice:2026") numbers per year but keeps the document
    // prefix: INV-2026-0001, not INVOICE:2026-0001
    const [base, qualifier] = type.split(":");
    const basePrefix = DocumentSequencesService.SEQUENCE_PREFIXES[base] ?? `${base.toUpperCase()}-`;
    const prefix = qualifier ? `${basePrefix.replace(/-+$/, "")}-${qualifier}-` : basePrefix;
    const rows: Array<{ used: number; prefix: string; padding: number }> = await client.$queryRaw`
      INSERT INTO "DocumentSequence" (id, "companyId", type, prefix, "nextNumber", padding, "createdAt", "updatedAt")
      VALUES (concat('seq-', md5(random()::text || clock_timestamp()::text)), ${companyId}, ${type}, ${prefix}, 2, 4, now(), now())
      ON CONFLICT ("companyId", type)
        DO UPDATE SET "nextNumber" = "DocumentSequence"."nextNumber" + 1, "updatedAt" = now()
      RETURNING ("nextNumber" - 1) AS used, prefix, padding
    `;
    const row = rows[0];
    return `${row.prefix}${String(Number(row.used)).padStart(Number(row.padding), "0")}`;
  }

  /** Default prefixes for the document types the app issues. */
  static readonly SEQUENCE_PREFIXES: Record<string, string> = {
    invoice: "INV-",
    bill: "BILL-",
    credit_note: "CN-",
    debit_note: "DN-",
    quotation: "QT-",
    voucher: "VCH-",
    payment: "PAY-",
    journal_entry: "JE-",
    journal_reversal: "JE-REV-",
    fixed_asset_purchase: "PUR-",
    depreciation: "DEP-",
    bank_reconciliation: "REC-",
    payroll: "PAY-",
    sales_return: "SR-",
    retail_sale: "POS-",
    retail_return: "PRT-",
    retail_transfer: "TRF-",
    retail_count: "CNT-",
  };

  async getNextNumber(companyId: string, type: string): Promise<string> {
    return DocumentSequencesService.nextNumber(this.prisma, companyId, type);
  }

}