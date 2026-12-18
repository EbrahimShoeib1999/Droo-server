import { Injectable, Logger } from "@nestjs/common";
import { PrismaService } from "../../common/prisma.service.js";
import { phoneMatchKey } from "../whatsapp.types.js";
import type {
  TenantBalanceSummary,
  TenantDataPort,
  TenantLeaseSummary,
  TenantUnitSummary,
  TenantViewingSummary,
} from "./tenant-data.port.js";

function money(value: unknown, currency: string): string {
  const amount = Number(value ?? 0);
  const formatted = Number.isFinite(amount)
    ? amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : "0.00";
  return `${formatted} ${currency}`;
}

function isoDate(value: Date | null | undefined): string {
  if (!value) return "";
  return new Date(value).toISOString().slice(0, 10);
}

/**
 * Reads the tenant's own records for the bot. Only the models that exist today
 * are used; anything not modelled yet returns null so the bot hands off instead
 * of inventing an answer.
 */
@Injectable()
export class PrismaTenantData implements TenantDataPort {
  private readonly logger = new Logger(PrismaTenantData.name);

  constructor(private readonly prisma: PrismaService) {}

  async getLeaseStatus(companyId: string, phone: string): Promise<TenantLeaseSummary | null> {
    const key = phoneMatchKey(phone);
    if (!key) return null;
    const lease = await this.prisma.remLease.findFirst({
      where: { companyId, tenantPhone: { contains: key } },
      orderBy: [{ status: "asc" }, { endDate: "desc" }],
      include: { unit: { select: { code: true } } },
    });
    if (!lease) return null;
    return {
      code: lease.code,
      unitCode: lease.unit?.code ?? "",
      status: lease.status,
      startDate: isoDate(lease.startDate),
      endDate: isoDate(lease.endDate),
      annualRent: money(lease.annualRent, lease.currency),
      currency: lease.currency,
    };
  }

  async getOutstandingBalance(companyId: string, phone: string): Promise<TenantBalanceSummary | null> {
    const key = phoneMatchKey(phone);
    if (!key) return null;
    const leases = await this.prisma.remLease.findMany({
      where: { companyId, tenantPhone: { contains: key }, status: "active" },
      select: { id: true, currency: true },
    });
    if (leases.length === 0) return null;

    const installments = await this.prisma.remInstallment.findMany({
      where: { companyId, leaseId: { in: leases.map((lease) => lease.id) }, status: { in: ["pending", "overdue", "partial"] } },
      orderBy: { dueDate: "asc" },
    });
    if (installments.length === 0) {
      return { outstandingAmount: money(0, leases[0].currency), currency: leases[0].currency, installmentsDue: 0, nextDueDate: null };
    }
    const outstanding = installments.reduce(
      (total, installment) => total + (Number(installment.amount) - Number(installment.paidAmount ?? 0)),
      0,
    );
    return {
      outstandingAmount: money(outstanding, leases[0].currency),
      currency: leases[0].currency,
      installmentsDue: installments.length,
      nextDueDate: isoDate(installments[0].dueDate),
    };
  }

  async findUnit(companyId: string, query: string): Promise<TenantUnitSummary | null> {
    const code = (query ?? "").trim();
    if (!code) return null;
    const unit = await this.prisma.remUnit.findFirst({
      where: {
        companyId,
        archived: false,
        OR: [{ code: { equals: code, mode: "insensitive" } }, { code: { contains: code, mode: "insensitive" } }],
      },
      include: { property: { select: { nameEn: true, nameAr: true } } },
      orderBy: { code: "asc" },
    });
    if (!unit) return null;
    return {
      code: unit.code,
      name: unit.name,
      projectName: unit.property?.nameAr || unit.property?.nameEn || "",
      unitType: unit.unitType,
      bedrooms: unit.bedrooms,
      area: unit.area,
      occupancyStatus: unit.occupancyStatus,
      askingRent: unit.askingRent === null || unit.askingRent === undefined ? null : money(unit.askingRent, unit.currency),
      currency: unit.currency,
    };
  }

  /**
   * Viewing appointments are modelled with the real-estate sales slice (S3,
   * `RemViewing`). Until that table exists this returns null, which makes the bot
   * hand off to a human instead of promising a slot it cannot see.
   */
  async getUpcomingViewing(_companyId: string, _phone: string): Promise<TenantViewingSummary | null> {
    return null;
  }
}
