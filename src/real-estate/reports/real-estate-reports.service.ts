import { Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../common/prisma.service.js";
import { DEFAULT_COMPANY_TIMEZONE } from "../../common/company-time.js";
import { money, moneyTotal, pct, ratio, round2 } from "./money.js";
import {
  AGEING_BUCKETS,
  type AgeingBucket,
  ageingBucket,
  daysPast,
  endOfUtcDay,
  monthKeyIn,
  monthKeyUtc,
  padWindow,
  resolveRange,
  startOfUtcDay,
  toDateOnly,
} from "./periods.js";
import type {
  ArrearsReportQueryDto,
  CollectionReportQueryDto,
  OccupancyQueryDto,
  OwnerStatementReportQueryDto,
  ProjectProfitabilityQueryDto,
  SalesReportQueryDto,
} from "./dto.js";

/** Sale contracts that count as sold; draft and cancelled ones do not. */
const LIVE_SALE_STATUSES = ["active", "completed"];
/** A recorded payment; anything else is not money received. */
const POSTED = "posted";
/** An expense only counts once someone approved it. */
const APPROVED = "approved";
const UNASSIGNED = "__unassigned__";

type GroupBy = "month" | "quarter";

interface CompanyContext {
  currency: string;
  timeZone: string;
}

export interface OccupancyItem {
  key: string;
  projectId: string | null;
  projectName: string | null;
  propertyId: string | null;
  propertyName: string | null;
  buildingId: string | null;
  buildingName: string | null;
  totalUnits: number;
  occupied: number;
  vacant: number;
  hold: number;
  other: number;
  occupancyRate: number | null;
}

export interface OccupancyReport {
  groupBy: "project" | "property" | "building";
  asOf: string;
  items: OccupancyItem[];
  totals: {
    totalUnits: number;
    occupied: number;
    vacant: number;
    hold: number;
    other: number;
    occupancyRate: number | null;
  };
  basis: Record<string, string>;
}

export interface SalesPeriodItem {
  period: string;
  contractsCount: number;
  contractedValue: string;
  collectedValue: string;
  outstandingValue: string;
  currency: string;
}

export interface SalesReport {
  from: string;
  to: string;
  period: GroupBy;
  currency: string;
  items: SalesPeriodItem[];
  totals: {
    contractsCount: number;
    contractedValue: string;
    collectedValue: string;
    outstandingValue: string;
  };
  basis: Record<string, string>;
}

export interface CollectionPeriodItem {
  period: string;
  due: string;
  collected: string;
  collectionRate: number | null;
  leaseDue: string;
  saleDue: string;
  leaseCollected: string;
  saleCollected: string;
  currency: string;
}

export interface CollectionReport {
  from: string;
  to: string;
  period: GroupBy;
  currency: string;
  items: CollectionPeriodItem[];
  totals: {
    due: string;
    collected: string;
    collectionRate: number | null;
    leaseDue: string;
    saleDue: string;
    leaseCollected: string;
    saleCollected: string;
  };
  basis: Record<string, string>;
}

export interface ArrearsGroupItem {
  key: string;
  projectId: string | null;
  projectName: string | null;
  propertyId: string | null;
  propertyName: string | null;
  contractsCount: number;
  dueAmount: string;
  paidAmount: string;
  overdueAmount: string;
  oldestDueDate: string | null;
  buckets: Record<AgeingBucket, string>;
}

export interface ArrearsReport {
  asOf: string;
  groupBy: "project" | "property";
  currency: string;
  items: ArrearsGroupItem[];
  totals: {
    contractsCount: number;
    dueAmount: string;
    paidAmount: string;
    overdueAmount: string;
    buckets: Record<AgeingBucket, string>;
  };
  basis: Record<string, string>;
}

export interface ProjectProfitabilityItem {
  projectId: string;
  code: string;
  name: string;
  currency: string;
  revenue: string;
  expenses: string;
  net: string;
  margin: number | null;
  rentCollected: string;
  salesCollected: string;
  operatingExpenses: string;
  maintenanceExpenses: string;
}

export interface ProjectProfitabilityReport {
  from: string;
  to: string;
  currency: string;
  items: ProjectProfitabilityItem[];
  totals: {
    revenue: string;
    expenses: string;
    net: string;
    margin: number | null;
  };
  unattributed: { revenue: string; expenses: string };
  basis: Record<string, string>;
}

export interface OwnerStatementLine {
  type: "unit" | "property_expense" | "management_fee";
  propertyId: string | null;
  propertyName: string | null;
  unitId: string | null;
  unitCode: string | null;
  sharePercent: number;
  grossCollected: string;
  ownerShare: string;
  expenses: string;
  managementFees: string;
  net: string;
  note: string | null;
}

export interface OwnerStatementReport {
  owner: { id: string; code: string; nameEn: string; nameAr: string | null };
  from: string;
  to: string;
  currency: string;
  lines: OwnerStatementLine[];
  totals: {
    grossCollected: string;
    ownerShare: string;
    expenses: string;
    managementFees: string;
    netPayout: string;
  };
  basis: Record<string, string>;
}

@Injectable()
export class RealEstateReportsService {
  constructor(private readonly prisma: PrismaService) {}

  // ---------------------------------------------------------------- helpers

  private async companyContext(companyId: string, currency?: string): Promise<CompanyContext> {
    const company = await this.prisma.company.findUnique({
      where: { id: companyId },
      select: { defaultCurrency: true, timezone: true },
    });
    return {
      currency: (currency || company?.defaultCurrency || "SAR").toUpperCase(),
      timeZone: company?.timezone || DEFAULT_COMPANY_TIMEZONE,
    };
  }

  /**
   * A unit is in scope when it is in the project/property either directly or
   * through its building - the same single tree the API contract defines.
   */
  private unitScope(q: {
    projectId?: string;
    propertyId?: string;
    buildingId?: string;
  }): Prisma.RemUnitWhereInput {
    const parts: Prisma.RemUnitWhereInput[] = [];
    if (q.projectId) {
      parts.push({ OR: [{ projectId: q.projectId }, { building: { projectId: q.projectId } }] });
    }
    if (q.propertyId) {
      parts.push({ OR: [{ propertyId: q.propertyId }, { building: { propertyId: q.propertyId } }] });
    }
    if (q.buildingId) parts.push({ buildingId: q.buildingId });
    return parts.length ? { AND: parts } : {};
  }

  private async projectNames(companyId: string, ids: string[]): Promise<Map<string, string>> {
    if (!ids.length) return new Map();
    const rows = await this.prisma.remProject.findMany({
      where: { companyId, id: { in: ids } },
      select: { id: true, nameEn: true, code: true },
    });
    return new Map(rows.map((row) => [row.id, row.nameEn || row.code]));
  }

  private async propertyNames(companyId: string, ids: string[]): Promise<Map<string, string>> {
    if (!ids.length) return new Map();
    const rows = await this.prisma.remProperty.findMany({
      where: { companyId, id: { in: ids } },
      select: { id: true, nameEn: true, code: true },
    });
    return new Map(rows.map((row) => [row.id, row.nameEn || row.code]));
  }

  private async buildingNames(companyId: string, ids: string[]): Promise<Map<string, string>> {
    if (!ids.length) return new Map();
    const rows = await this.prisma.remBuilding.findMany({
      where: { companyId, id: { in: ids } },
      select: { id: true, nameEn: true, code: true },
    });
    return new Map(rows.map((row) => [row.id, row.nameEn || row.code]));
  }

  // ------------------------------------------------------------- occupancy

  /**
   * The occupancy grid: how many units exist in each group and what state they
   * are in. Every unit lands in exactly one of occupied / vacant / hold /
   * other, so the four counts always add up to totalUnits.
   */
  async occupancy(companyId: string, q: OccupancyQueryDto): Promise<OccupancyReport> {
    const groupBy = q.groupBy ?? "project";
    const units = await this.prisma.remUnit.findMany({
      where: { companyId, archived: false, ...this.unitScope(q) },
      select: {
        id: true,
        projectId: true,
        propertyId: true,
        buildingId: true,
        occupancyStatus: true,
        maintenanceHold: true,
        building: { select: { projectId: true, propertyId: true } },
      },
    });

    interface Bucket {
      projectId: string | null;
      propertyId: string | null;
      buildingId: string | null;
      totalUnits: number;
      occupied: number;
      vacant: number;
      hold: number;
      other: number;
    }

    const groups = new Map<string, Bucket>();
    for (const unit of units) {
      const projectId = unit.projectId ?? unit.building?.projectId ?? null;
      const propertyId = unit.propertyId ?? unit.building?.propertyId ?? null;
      const key =
        groupBy === "project"
          ? (projectId ?? UNASSIGNED)
          : groupBy === "property"
            ? (propertyId ?? UNASSIGNED)
            : (unit.buildingId ?? UNASSIGNED);
      let bucket = groups.get(key);
      if (!bucket) {
        bucket = {
          projectId: groupBy === "project" ? projectId : null,
          propertyId: groupBy === "property" ? propertyId : null,
          buildingId: groupBy === "building" ? (unit.buildingId ?? null) : null,
          totalUnits: 0,
          occupied: 0,
          vacant: 0,
          hold: 0,
          other: 0,
        };
        groups.set(key, bucket);
      }
      bucket.totalUnits += 1;
      bucket[occupancyClass(unit)] += 1;
    }

    const ids = [...groups.keys()].filter((key) => key !== UNASSIGNED);
    const [projectNames, propertyNames, buildingNames] = await Promise.all([
      groupBy === "project"
        ? this.projectNames(companyId, ids)
        : Promise.resolve(new Map<string, string>()),
      groupBy === "property"
        ? this.propertyNames(companyId, ids)
        : Promise.resolve(new Map<string, string>()),
      groupBy === "building"
        ? this.buildingNames(companyId, ids)
        : Promise.resolve(new Map<string, string>()),
    ]);

    const items: OccupancyItem[] = [...groups.entries()].map(([key, bucket]) => ({
      key,
      projectId: bucket.projectId,
      projectName: bucket.projectId ? (projectNames.get(bucket.projectId) ?? null) : null,
      propertyId: bucket.propertyId,
      propertyName: bucket.propertyId ? (propertyNames.get(bucket.propertyId) ?? null) : null,
      buildingId: bucket.buildingId,
      buildingName: bucket.buildingId ? (buildingNames.get(bucket.buildingId) ?? null) : null,
      totalUnits: bucket.totalUnits,
      occupied: bucket.occupied,
      vacant: bucket.vacant,
      hold: bucket.hold,
      other: bucket.other,
      occupancyRate: ratio(bucket.occupied, bucket.totalUnits),
    }));

    const label = (item: OccupancyItem) =>
      item.projectName ?? item.propertyName ?? item.buildingName ?? "";
    items.sort((a, b) => label(a).localeCompare(label(b)) || a.key.localeCompare(b.key));

    const totals = items.reduce(
      (acc, item) => ({
        totalUnits: acc.totalUnits + item.totalUnits,
        occupied: acc.occupied + item.occupied,
        vacant: acc.vacant + item.vacant,
        hold: acc.hold + item.hold,
        other: acc.other + item.other,
      }),
      { totalUnits: 0, occupied: 0, vacant: 0, hold: 0, other: 0 },
    );

    return {
      groupBy,
      asOf: new Date().toISOString(),
      items,
      totals: { ...totals, occupancyRate: ratio(totals.occupied, totals.totalUnits) },
      basis: {
        unit: "a unit is in scope when it is in the filtered project/property directly or through its building",
        occupied: 'occupancyStatus = "occupied"',
        hold: 'occupancyStatus = "hold" or "reserved", or maintenanceHold = true (and not occupied)',
        vacant: 'occupancyStatus = "vacant"',
        other: "any other occupancyStatus",
        occupancyRate: "occupied / totalUnits * 100, two decimals",
        archivedUnits: "excluded",
      },
    };
  }

  // ----------------------------------------------------------------- sales

  /**
   * Sales by period. `contractedValue` is the value of contracts whose date
   * falls in the period (activatedAt, else signedAt, else createdAt), and
   * `outstandingValue` is what is still unpaid on exactly those contracts as of
   * the end of the range. `collectedValue` is money received during the period,
   * which can pay down a contract from an earlier period - the two are flows
   * and stocks, and both are reported rather than mixed into one number.
   */
  async sales(companyId: string, q: SalesReportQueryDto): Promise<SalesReport> {
    const ctx = await this.companyContext(companyId, q.currency);
    const range = resolveRange(q.from, q.to);
    const period = q.groupBy ?? "month";
    const keys = periodKeys(range.months, period);
    const scope = this.unitScope(q);
    const window = padWindow(range.start, range.end);

    const contracts = await this.prisma.remSaleContract.findMany({
      where: {
        companyId,
        status: { in: LIVE_SALE_STATUSES },
        currency: ctx.currency,
        ...(Object.keys(scope).length ? { unit: scope } : {}),
        OR: [
          { activatedAt: { gte: window.start, lte: window.end } },
          { activatedAt: null, signedAt: { gte: window.start, lte: window.end } },
          { activatedAt: null, signedAt: null, createdAt: { gte: window.start, lte: window.end } },
        ],
      },
      select: { id: true, totalAmount: true, activatedAt: true, signedAt: true, createdAt: true },
    });

    const periodOfContract = new Map<string, string>();
    for (const contract of contracts) {
      const when = contract.activatedAt ?? contract.signedAt ?? contract.createdAt;
      const key = periodKey(when, ctx.timeZone, period);
      if (keys.includes(key)) periodOfContract.set(contract.id, key);
    }
    const inRange = contracts.filter((contract) => periodOfContract.has(contract.id));

    const payments = inRange.length
      ? await this.prisma.remPayment.findMany({
          where: {
            companyId,
            status: POSTED,
            saleContractId: { in: inRange.map((contract) => contract.id) },
            paidAt: { lte: range.end },
          },
          select: { saleContractId: true, amount: true, paidAt: true },
        })
      : [];

    const paidByContract = new Map<string, Prisma.Decimal>();
    const collectedByPeriod = new Map<string, Prisma.Decimal>();
    for (const payment of payments) {
      if (!payment.saleContractId) continue;
      const rounded = round2(payment.amount);
      paidByContract.set(
        payment.saleContractId,
        (paidByContract.get(payment.saleContractId) ?? new Prisma.Decimal(0)).plus(rounded),
      );
      const key = periodKey(payment.paidAt, ctx.timeZone, period);
      if (keys.includes(key)) {
        collectedByPeriod.set(
          key,
          (collectedByPeriod.get(key) ?? new Prisma.Decimal(0)).plus(rounded),
        );
      }
    }

    const acc = new Map<
      string,
      { contractsCount: number; contracted: Prisma.Decimal; outstanding: Prisma.Decimal }
    >();
    for (const key of keys) {
      acc.set(key, {
        contractsCount: 0,
        contracted: new Prisma.Decimal(0),
        outstanding: new Prisma.Decimal(0),
      });
    }
    for (const contract of inRange) {
      const key = periodOfContract.get(contract.id)!;
      const bucket = acc.get(key)!;
      const contracted = round2(contract.totalAmount);
      const paid = paidByContract.get(contract.id) ?? new Prisma.Decimal(0);
      bucket.contractsCount += 1;
      bucket.contracted = bucket.contracted.plus(contracted);
      bucket.outstanding = bucket.outstanding.plus(contracted.minus(paid));
    }

    const items: SalesPeriodItem[] = keys.map((key) => {
      const bucket = acc.get(key)!;
      return {
        period: key,
        contractsCount: bucket.contractsCount,
        contractedValue: money(bucket.contracted),
        collectedValue: money(collectedByPeriod.get(key) ?? 0),
        outstandingValue: money(bucket.outstanding),
        currency: ctx.currency,
      };
    });

    return {
      from: range.from,
      to: range.to,
      period,
      currency: ctx.currency,
      items,
      totals: {
        contractsCount: items.reduce((sum, item) => sum + item.contractsCount, 0),
        contractedValue: moneyTotal(items.map((item) => item.contractedValue)),
        collectedValue: moneyTotal(items.map((item) => item.collectedValue)),
        outstandingValue: moneyTotal(items.map((item) => item.outstandingValue)),
      },
      basis: {
        contractDate:
          "activatedAt, else signedAt, else createdAt; the month is read on the company's timezone",
        contracts: `status in (${LIVE_SALE_STATUSES.join(", ")}), currency = ${ctx.currency}`,
        contractedValue: "sum of totalAmount of contracts dated in the period",
        collectedValue: "sum of posted payments on those contracts received during the period",
        outstandingValue:
          "contractedValue of the period minus everything paid on those contracts up to the end of the range",
        totals: "sum of the rounded period values",
      },
    };
  }

  // ------------------------------------------------------------ collection

  /**
   * Collection by period: what fell due against what was actually collected,
   * for rent and for sale installments side by side.
   */
  async collection(companyId: string, q: CollectionReportQueryDto): Promise<CollectionReport> {
    const ctx = await this.companyContext(companyId, q.currency);
    const range = resolveRange(q.from, q.to);
    const period = q.groupBy ?? "month";
    const keys = periodKeys(range.months, period);
    const scope = this.unitScope(q);
    const window = padWindow(range.start, range.end);

    const [leaseInstallments, saleInstallments, payments] = await Promise.all([
      this.prisma.remInstallment.findMany({
        where: {
          companyId,
          // a void installment was cancelled with its contract: it never fell due
          status: { not: "void" },
          dueDate: { gte: range.start, lte: range.end },
          lease: { currency: ctx.currency, unit: scope },
        },
        select: { dueDate: true, amount: true },
      }),
      this.prisma.remSaleInstallment.findMany({
        where: {
          companyId,
          status: { not: "void" },
          dueDate: { gte: range.start, lte: range.end },
          contract: { currency: ctx.currency, unit: scope },
        },
        select: { dueDate: true, amount: true },
      }),
      this.prisma.remPayment.findMany({
        where: {
          companyId,
          status: POSTED,
          paidAt: { gte: window.start, lte: window.end },
          OR: [
            { lease: { currency: ctx.currency, unit: scope } },
            { saleContract: { currency: ctx.currency, unit: scope } },
          ],
        },
        select: { amount: true, paidAt: true, leaseId: true, saleContractId: true },
      }),
    ]);

    const due = new Map<string, { lease: Prisma.Decimal; sale: Prisma.Decimal }>();
    const collected = new Map<string, { lease: Prisma.Decimal; sale: Prisma.Decimal }>();
    for (const key of keys) {
      due.set(key, { lease: new Prisma.Decimal(0), sale: new Prisma.Decimal(0) });
      collected.set(key, { lease: new Prisma.Decimal(0), sale: new Prisma.Decimal(0) });
    }

    for (const installment of leaseInstallments) {
      const bucket = due.get(calendarPeriodKey(installment.dueDate, period));
      if (bucket) bucket.lease = bucket.lease.plus(round2(installment.amount));
    }
    for (const installment of saleInstallments) {
      const bucket = due.get(calendarPeriodKey(installment.dueDate, period));
      if (bucket) bucket.sale = bucket.sale.plus(round2(installment.amount));
    }
    for (const payment of payments) {
      const bucket = collected.get(periodKey(payment.paidAt, ctx.timeZone, period));
      if (!bucket) continue;
      const rounded = round2(payment.amount);
      if (payment.leaseId) bucket.lease = bucket.lease.plus(rounded);
      else if (payment.saleContractId) bucket.sale = bucket.sale.plus(rounded);
    }

    const items: CollectionPeriodItem[] = keys.map((key) => {
      const dueBucket = due.get(key)!;
      const collectedBucket = collected.get(key)!;
      const dueTotal = dueBucket.lease.plus(dueBucket.sale);
      const collectedTotal = collectedBucket.lease.plus(collectedBucket.sale);
      return {
        period: key,
        due: money(dueTotal),
        collected: money(collectedTotal),
        collectionRate: pct(collectedTotal, dueTotal),
        leaseDue: money(dueBucket.lease),
        saleDue: money(dueBucket.sale),
        leaseCollected: money(collectedBucket.lease),
        saleCollected: money(collectedBucket.sale),
        currency: ctx.currency,
      };
    });

    const totals = {
      due: moneyTotal(items.map((item) => item.due)),
      collected: moneyTotal(items.map((item) => item.collected)),
      leaseDue: moneyTotal(items.map((item) => item.leaseDue)),
      saleDue: moneyTotal(items.map((item) => item.saleDue)),
      leaseCollected: moneyTotal(items.map((item) => item.leaseCollected)),
      saleCollected: moneyTotal(items.map((item) => item.saleCollected)),
    };

    return {
      from: range.from,
      to: range.to,
      period,
      currency: ctx.currency,
      items,
      totals: { ...totals, collectionRate: pct(totals.collected, totals.due) },
      basis: {
        due: "installments whose dueDate falls in the period (rent installments + sale installments)",
        collected: "posted payments received during the period, read on the company's timezone",
        collectionRate: "collected / due * 100, two decimals; null when nothing fell due",
        totals: "sum of the rounded period values; the rate is recomputed from the totals",
      },
    };
  }

  // --------------------------------------------------------------- arrears

  /**
   * Rent arrears aged as of a day, grouped by project or property. Only
   * installments that still owe money are counted, so for every row
   * dueAmount - paidAmount = overdueAmount.
   */
  async arrears(companyId: string, q: ArrearsReportQueryDto): Promise<ArrearsReport> {
    const ctx = await this.companyContext(companyId, q.currency);
    const groupBy = q.groupBy ?? "project";
    const asOfDay = q.asOf ? toDateOnly(q.asOf) : new Date().toISOString().slice(0, 10);
    const asOf = startOfUtcDay(asOfDay);
    const scope = this.unitScope(q);

    const installments = await this.prisma.remInstallment.findMany({
      where: {
        companyId,
        // a void installment was cancelled with its lease: nothing is owed on it
        status: { not: "void" },
        dueDate: { lte: endOfUtcDay(asOfDay) },
        lease: { currency: ctx.currency, unit: scope },
      },
      select: {
        leaseId: true,
        dueDate: true,
        amount: true,
        paidAmount: true,
        lease: {
          select: {
            unit: {
              select: {
                code: true,
                projectId: true,
                propertyId: true,
                building: { select: { projectId: true, propertyId: true } },
              },
            },
          },
        },
      },
    });

    interface Bucket {
      projectId: string | null;
      propertyId: string | null;
      leases: Set<string>;
      due: Prisma.Decimal;
      paid: Prisma.Decimal;
      overdue: Prisma.Decimal;
      oldest: Date | null;
      buckets: Record<AgeingBucket, Prisma.Decimal>;
    }

    const groups = new Map<string, Bucket>();
    for (const installment of installments) {
      const outstanding = round2(installment.amount).minus(round2(installment.paidAmount));
      if (outstanding.lte(0)) continue;
      const projectId =
        installment.lease.unit.projectId ?? installment.lease.unit.building?.projectId ?? null;
      const propertyId =
        installment.lease.unit.propertyId ?? installment.lease.unit.building?.propertyId ?? null;
      const key = groupBy === "project" ? (projectId ?? UNASSIGNED) : (propertyId ?? UNASSIGNED);
      let bucket = groups.get(key);
      if (!bucket) {
        bucket = {
          projectId: groupBy === "project" ? projectId : null,
          propertyId: groupBy === "property" ? propertyId : null,
          leases: new Set<string>(),
          due: new Prisma.Decimal(0),
          paid: new Prisma.Decimal(0),
          overdue: new Prisma.Decimal(0),
          oldest: null,
          buckets: {
            d0_30: new Prisma.Decimal(0),
            d31_60: new Prisma.Decimal(0),
            d61_90: new Prisma.Decimal(0),
            d90plus: new Prisma.Decimal(0),
          },
        };
        groups.set(key, bucket);
      }
      bucket.leases.add(installment.leaseId);
      bucket.due = bucket.due.plus(round2(installment.amount));
      bucket.paid = bucket.paid.plus(round2(installment.paidAmount));
      bucket.overdue = bucket.overdue.plus(outstanding);
      const age = ageingBucket(daysPast(installment.dueDate, asOf));
      bucket.buckets[age] = bucket.buckets[age].plus(outstanding);
      if (!bucket.oldest || installment.dueDate < bucket.oldest) {
        bucket.oldest = installment.dueDate;
      }
    }

    const ids = [...groups.keys()].filter((key) => key !== UNASSIGNED);
    const [projectNames, propertyNames] = await Promise.all([
      groupBy === "project"
        ? this.projectNames(companyId, ids)
        : Promise.resolve(new Map<string, string>()),
      groupBy === "property"
        ? this.propertyNames(companyId, ids)
        : Promise.resolve(new Map<string, string>()),
    ]);

    const items: ArrearsGroupItem[] = [...groups.entries()].map(([key, bucket]) => ({
      key,
      projectId: bucket.projectId,
      projectName: bucket.projectId ? (projectNames.get(bucket.projectId) ?? null) : null,
      propertyId: bucket.propertyId,
      propertyName: bucket.propertyId ? (propertyNames.get(bucket.propertyId) ?? null) : null,
      contractsCount: bucket.leases.size,
      dueAmount: money(bucket.due),
      paidAmount: money(bucket.paid),
      overdueAmount: money(bucket.overdue),
      oldestDueDate: bucket.oldest ? bucket.oldest.toISOString().slice(0, 10) : null,
      buckets: {
        d0_30: money(bucket.buckets.d0_30),
        d31_60: money(bucket.buckets.d31_60),
        d61_90: money(bucket.buckets.d61_90),
        d90plus: money(bucket.buckets.d90plus),
      },
    }));

    items.sort(
      (a, b) =>
        (a.projectName ?? a.propertyName ?? "").localeCompare(
          b.projectName ?? b.propertyName ?? "",
        ) || a.key.localeCompare(b.key),
    );

    return {
      asOf: asOfDay,
      groupBy,
      currency: ctx.currency,
      items,
      totals: {
        contractsCount: items.reduce((sum, item) => sum + item.contractsCount, 0),
        dueAmount: moneyTotal(items.map((item) => item.dueAmount)),
        paidAmount: moneyTotal(items.map((item) => item.paidAmount)),
        overdueAmount: moneyTotal(items.map((item) => item.overdueAmount)),
        buckets: {
          d0_30: moneyTotal(items.map((item) => item.buckets.d0_30)),
          d31_60: moneyTotal(items.map((item) => item.buckets.d31_60)),
          d61_90: moneyTotal(items.map((item) => item.buckets.d61_90)),
          d90plus: moneyTotal(items.map((item) => item.buckets.d90plus)),
        },
      },
      basis: {
        scope: "rent installments that still owe money as of asOf, for leases in the reported currency",
        overdueAmount: "amount - paidAmount for each installment still owing",
        buckets: `days past due: ${AGEING_BUCKETS.join(" / ")} (0-30, 31-60, 61-90, 90+)`,
        contractsCount: "distinct leases with an outstanding installment",
        totals: "sum of the rounded group values",
      },
    };
  }

  // -------------------------------------------------------- profitability

  /**
   * Project profitability: money actually collected for the project against
   * money actually spent on it, inside the period.
   */
  async projectProfitability(
    companyId: string,
    q: ProjectProfitabilityQueryDto,
  ): Promise<ProjectProfitabilityReport> {
    const ctx = await this.companyContext(companyId, q.currency);
    const range = resolveRange(q.from, q.to);
    const window = padWindow(range.start, range.end);

    const projects = await this.prisma.remProject.findMany({
      where: { companyId, archived: false, ...(q.projectId ? { id: q.projectId } : {}) },
      select: { id: true, code: true, nameEn: true, currency: true },
      orderBy: { createdAt: "asc" },
    });
    const projectIds = projects.map((project) => project.id);
    const units = projectIds.length
      ? await this.prisma.remUnit.findMany({
          where: {
            companyId,
            OR: [
              { projectId: { in: projectIds } },
              { building: { projectId: { in: projectIds } } },
            ],
          },
          select: {
            id: true,
            projectId: true,
            propertyId: true,
            building: { select: { projectId: true, propertyId: true } },
          },
        })
      : [];

    const unitProject = new Map<string, string | null>();
    const propertyProjects = new Map<string, Set<string>>();
    for (const unit of units) {
      const projectId = unit.projectId ?? unit.building?.projectId ?? null;
      unitProject.set(unit.id, projectId);
      const propertyId = unit.propertyId ?? unit.building?.propertyId ?? null;
      if (propertyId && projectId) {
        const set = propertyProjects.get(propertyId) ?? new Set<string>();
        set.add(projectId);
        propertyProjects.set(propertyId, set);
      }
    }

    // Every payment and expense in the period is read, then attributed. Reading
    // only the projects' own units would silently drop the rest, which is the
    // one thing a profitability report must never do.
    const [leasePayments, salePayments, expenses, maintenance] = await Promise.all([
      this.prisma.remPayment.findMany({
        where: {
          companyId,
          status: POSTED,
          leaseId: { not: null },
          paidAt: { gte: window.start, lte: window.end },
          lease: { currency: ctx.currency },
        },
        select: { amount: true, paidAt: true, lease: { select: { unitId: true } } },
      }),
      this.prisma.remPayment.findMany({
        where: {
          companyId,
          status: POSTED,
          saleContractId: { not: null },
          paidAt: { gte: window.start, lte: window.end },
          saleContract: { currency: ctx.currency },
        },
        select: { amount: true, paidAt: true, saleContract: { select: { unitId: true } } },
      }),
      this.prisma.remExpense.findMany({
        where: {
          companyId,
          status: APPROVED,
          currency: ctx.currency,
          expenseDate: { gte: range.start, lte: range.end },
        },
        select: { amount: true, unitId: true, propertyId: true },
      }),
      this.prisma.remMaintenanceRequest.findMany({
        where: {
          companyId,
          status: "completed",
          completedAt: { gte: window.start, lte: window.end },
        },
        select: { costAmount: true, completedAt: true, unitId: true },
      }),
    ]);

    interface Acc {
      rent: Prisma.Decimal;
      sales: Prisma.Decimal;
      operating: Prisma.Decimal;
      maintenance: Prisma.Decimal;
    }
    const acc = new Map<string, Acc>();
    for (const project of projects) {
      acc.set(project.id, {
        rent: new Prisma.Decimal(0),
        sales: new Prisma.Decimal(0),
        operating: new Prisma.Decimal(0),
        maintenance: new Prisma.Decimal(0),
      });
    }
    const unattributed = { revenue: new Prisma.Decimal(0), expenses: new Prisma.Decimal(0) };

    const addRevenue = (projectId: string | null, amount: Prisma.Decimal, kind: "rent" | "sales") => {
      const bucket = projectId ? acc.get(projectId) : undefined;
      if (!bucket) {
        unattributed.revenue = unattributed.revenue.plus(amount);
        return;
      }
      bucket[kind] = bucket[kind].plus(amount);
    };
    const addExpense = (
      projectId: string | null,
      amount: Prisma.Decimal,
      kind: "operating" | "maintenance",
    ) => {
      const bucket = projectId ? acc.get(projectId) : undefined;
      if (!bucket) {
        unattributed.expenses = unattributed.expenses.plus(amount);
        return;
      }
      bucket[kind] = bucket[kind].plus(amount);
    };

    for (const payment of leasePayments) {
      const unitId = payment.lease?.unitId ?? null;
      addRevenue(unitId ? (unitProject.get(unitId) ?? null) : null, round2(payment.amount), "rent");
    }
    for (const payment of salePayments) {
      const unitId = payment.saleContract?.unitId ?? null;
      addRevenue(unitId ? (unitProject.get(unitId) ?? null) : null, round2(payment.amount), "sales");
    }
    for (const expense of expenses) {
      let projectId: string | null = expense.unitId
        ? (unitProject.get(expense.unitId) ?? null)
        : null;
      if (!projectId && expense.propertyId) {
        const candidates = propertyProjects.get(expense.propertyId);
        projectId = candidates && candidates.size === 1 ? [...candidates][0] : null;
      }
      addExpense(projectId, round2(expense.amount), "operating");
    }
    for (const request of maintenance) {
      addExpense(
        request.unitId ? (unitProject.get(request.unitId) ?? null) : null,
        round2(request.costAmount),
        "maintenance",
      );
    }

    const items: ProjectProfitabilityItem[] = projects.map((project) => {
      const bucket = acc.get(project.id)!;
      const revenue = bucket.rent.plus(bucket.sales);
      const expensesTotal = bucket.operating.plus(bucket.maintenance);
      const net = revenue.minus(expensesTotal);
      return {
        projectId: project.id,
        code: project.code,
        name: project.nameEn,
        currency: project.currency || ctx.currency,
        revenue: money(revenue),
        expenses: money(expensesTotal),
        net: money(net),
        margin: pct(net, revenue),
        rentCollected: money(bucket.rent),
        salesCollected: money(bucket.sales),
        operatingExpenses: money(bucket.operating),
        maintenanceExpenses: money(bucket.maintenance),
      };
    });

    const totals = {
      revenue: moneyTotal(items.map((item) => item.revenue)),
      expenses: moneyTotal(items.map((item) => item.expenses)),
      net: moneyTotal(items.map((item) => item.net)),
    };

    return {
      from: range.from,
      to: range.to,
      currency: ctx.currency,
      items,
      totals: { ...totals, margin: pct(totals.net, totals.revenue) },
      unattributed: {
        revenue: money(unattributed.revenue),
        expenses: money(unattributed.expenses),
      },
      basis: profitabilityBasis(ctx.currency),
    };
  }

  // ------------------------------------------------------- owner statement

  /**
   * An owner's statement for a period, computed on the fly: what was collected
   * on the units they own, their share of it, their share of the expenses, and
   * the management fee the agreement charges.
   */
  async ownerStatement(
    companyId: string,
    ownerId: string,
    q: OwnerStatementReportQueryDto,
  ): Promise<OwnerStatementReport> {
    const ctx = await this.companyContext(companyId, q.currency);
    const range = resolveRange(q.from, q.to);
    const window = padWindow(range.start, range.end);

    const owner = await this.prisma.remOwner.findFirst({
      where: { id: ownerId, companyId },
      select: { id: true, code: true, nameEn: true, nameAr: true },
    });
    if (!owner) throw new NotFoundException("Owner not found");

    const ownerships = await this.prisma.remUnitOwnership.findMany({
      where: {
        companyId,
        ownerId,
        ...(q.propertyId ? { unit: { propertyId: q.propertyId } } : {}),
      },
      select: {
        unitId: true,
        sharePercent: true,
        unit: {
          select: {
            id: true,
            code: true,
            propertyId: true,
            building: { select: { propertyId: true } },
          },
        },
      },
    });

    const agreements = await this.prisma.remManagementAgreement.findMany({
      where: {
        companyId,
        ownerId,
        status: "active",
        startsAt: { lte: range.end },
        OR: [{ endsAt: null }, { endsAt: { gte: range.start } }],
      },
      select: { scope: true, propertyId: true, unitId: true, feePercent: true, feeFixed: true },
    });

    const shares = new Map<
      string,
      { unitId: string; share: Prisma.Decimal; propertyId: string | null }
    >();
    for (const ownership of ownerships) {
      const propertyId = ownership.unit.propertyId ?? ownership.unit.building?.propertyId ?? null;
      shares.set(ownership.unitId, {
        unitId: ownership.unitId,
        share: round2(ownership.sharePercent),
        propertyId,
      });
    }
    // An agreement that covers a whole property but has no per-unit ownership
    // rows still entitles the owner to the property's units at 100%.
    const propertyAgreements = agreements.filter(
      (agreement) => agreement.scope === "property" && agreement.propertyId,
    );
    if (!shares.size && propertyAgreements.length) {
      const properties = propertyAgreements
        .map((agreement) => agreement.propertyId!)
        .filter((propertyId, index, all) => all.indexOf(propertyId) === index);
      const units = await this.prisma.remUnit.findMany({
        where: {
          companyId,
          archived: false,
          OR: [
            { propertyId: { in: properties } },
            { building: { propertyId: { in: properties } } },
          ],
        },
        select: { id: true, propertyId: true, building: { select: { propertyId: true } } },
      });
      for (const unit of units) {
        shares.set(unit.id, {
          unitId: unit.id,
          share: new Prisma.Decimal(100),
          propertyId: unit.propertyId ?? unit.building?.propertyId ?? null,
        });
      }
    }

    const unitIds = [...shares.keys()];
    const propertyIds = [
      ...new Set(
        [...shares.values()]
          .map((share) => share.propertyId)
          .filter((propertyId): propertyId is string => Boolean(propertyId)),
      ),
    ];

    const [payments, unitExpenses, propertyExpenses, propertyNames, unitCodes] = await Promise.all([
      unitIds.length
        ? this.prisma.remPayment.findMany({
            where: {
              companyId,
              status: POSTED,
              paidAt: { gte: window.start, lte: window.end },
              lease: { currency: ctx.currency, unitId: { in: unitIds } },
            },
            select: { amount: true, paidAt: true, lease: { select: { unitId: true } } },
          })
        : Promise.resolve([]),
      unitIds.length
        ? this.prisma.remExpense.findMany({
            where: {
              companyId,
              status: APPROVED,
              currency: ctx.currency,
              expenseDate: { gte: range.start, lte: range.end },
              unitId: { in: unitIds },
            },
            select: { amount: true, unitId: true },
          })
        : Promise.resolve([]),
      propertyIds.length
        ? this.prisma.remExpense.findMany({
            where: {
              companyId,
              status: APPROVED,
              currency: ctx.currency,
              expenseDate: { gte: range.start, lte: range.end },
              unitId: null,
              propertyId: { in: propertyIds },
            },
            select: { amount: true, propertyId: true },
          })
        : Promise.resolve([]),
      this.propertyNames(companyId, propertyIds),
      unitIds.length
        ? this.prisma.remUnit.findMany({
            where: { companyId, id: { in: unitIds } },
            select: { id: true, code: true },
          })
        : Promise.resolve([]),
    ]);

    const grossByUnit = new Map<string, Prisma.Decimal>();
    for (const payment of payments) {
      const unitId = payment.lease?.unitId;
      if (!unitId) continue;
      grossByUnit.set(
        unitId,
        (grossByUnit.get(unitId) ?? new Prisma.Decimal(0)).plus(round2(payment.amount)),
      );
    }
    const unitExpenseByUnit = new Map<string, Prisma.Decimal>();
    for (const expense of unitExpenses) {
      if (!expense.unitId) continue;
      unitExpenseByUnit.set(
        expense.unitId,
        (unitExpenseByUnit.get(expense.unitId) ?? new Prisma.Decimal(0)).plus(
          round2(expense.amount),
        ),
      );
    }
    const codeByUnit = new Map(unitCodes.map((unit) => [unit.id, unit.code]));

    const lines: OwnerStatementLine[] = [];
    const fixedFees: Array<{
      scope: string;
      propertyId: string | null;
      unitId: string | null;
      amount: Prisma.Decimal;
    }> = [];

    for (const share of shares.values()) {
      const gross = grossByUnit.get(share.unitId) ?? new Prisma.Decimal(0);
      const ownerShare = round2(gross.times(share.share).div(100));
      const unitExpense = unitExpenseByUnit.get(share.unitId) ?? new Prisma.Decimal(0);
      const ownExpenses = round2(unitExpense.times(share.share).div(100));

      const applicable = agreements.filter(
        (agreement) =>
          (agreement.scope === "unit" && agreement.unitId === share.unitId) ||
          (agreement.scope === "property" &&
            share.propertyId &&
            agreement.propertyId === share.propertyId),
      );
      let fees = new Prisma.Decimal(0);
      for (const agreement of applicable) {
        const percentFee = round2(gross.times(round2(agreement.feePercent)).div(100));
        if (!percentFee.isZero()) fees = fees.plus(percentFee);
        if (!round2(agreement.feeFixed).isZero()) {
          const already = fixedFees.some(
            (fee) =>
              fee.scope === agreement.scope &&
              fee.propertyId === (agreement.propertyId ?? null) &&
              fee.unitId === (agreement.unitId ?? null),
          );
          if (!already) {
            fixedFees.push({
              scope: agreement.scope,
              propertyId: agreement.propertyId ?? null,
              unitId: agreement.unitId ?? null,
              amount: round2(agreement.feeFixed),
            });
          }
        }
      }

      lines.push({
        type: "unit",
        propertyId: share.propertyId,
        propertyName: share.propertyId ? (propertyNames.get(share.propertyId) ?? null) : null,
        unitId: share.unitId,
        unitCode: codeByUnit.get(share.unitId) ?? null,
        sharePercent: share.share.toNumber(),
        grossCollected: money(gross),
        ownerShare: money(ownerShare),
        expenses: money(ownExpenses),
        managementFees: money(fees),
        net: money(ownerShare.minus(ownExpenses).minus(fees)),
        note: null,
      });
    }

    for (const expense of propertyExpenses) {
      if (!expense.propertyId) continue;
      const ownedShare = [...shares.values()]
        .filter((share) => share.propertyId === expense.propertyId)
        .reduce((sum, share) => sum.plus(share.share), new Prisma.Decimal(0));
      if (ownedShare.isZero()) continue;
      const capped = ownedShare.gt(100) ? new Prisma.Decimal(100) : ownedShare;
      const amount = round2(round2(expense.amount).times(capped).div(100));
      lines.push({
        type: "property_expense",
        propertyId: expense.propertyId,
        propertyName: propertyNames.get(expense.propertyId) ?? null,
        unitId: null,
        unitCode: null,
        sharePercent: capped.toNumber(),
        grossCollected: "0.00",
        ownerShare: "0.00",
        expenses: money(amount),
        managementFees: "0.00",
        net: money(amount.negated()),
        note: "property-level expense, split by the owner's share of the property",
      });
    }

    for (const fee of fixedFees) {
      lines.push({
        type: "management_fee",
        propertyId: fee.propertyId,
        propertyName: fee.propertyId ? (propertyNames.get(fee.propertyId) ?? null) : null,
        unitId: fee.unitId,
        unitCode: fee.unitId ? (codeByUnit.get(fee.unitId) ?? null) : null,
        sharePercent: 100,
        grossCollected: "0.00",
        ownerShare: "0.00",
        expenses: "0.00",
        managementFees: money(fee.amount),
        net: money(fee.amount.negated()),
        note: "fixed management fee for the period",
      });
    }

    return {
      owner: { id: owner.id, code: owner.code, nameEn: owner.nameEn, nameAr: owner.nameAr },
      from: range.from,
      to: range.to,
      currency: ctx.currency,
      lines,
      totals: {
        grossCollected: moneyTotal(lines.map((line) => line.grossCollected)),
        ownerShare: moneyTotal(lines.map((line) => line.ownerShare)),
        expenses: moneyTotal(lines.map((line) => line.expenses)),
        managementFees: moneyTotal(lines.map((line) => line.managementFees)),
        netPayout: moneyTotal(lines.map((line) => line.net)),
      },
      basis: {
        scope:
          "units the owner holds through unit ownership rows; a property-scoped management agreement without unit shares falls back to all units of that property at 100%",
        grossCollected: "posted rent payments received during the period on leases of those units",
        ownerShare: "grossCollected * sharePercent / 100",
        expenses:
          "unit-level approved expenses * share, plus property-level expenses * the owner's total share of that property",
        managementFees: "active management agreements: feePercent * gross, or feeFixed once per period",
        netPayout: "ownerShare - expenses - managementFees",
        totals: "sum of the rounded lines; netPayout equals the sum of the line nets",
      },
    };
  }
}

function occupancyClass(unit: {
  occupancyStatus: string;
  maintenanceHold: boolean;
}): "occupied" | "vacant" | "hold" | "other" {
  if (unit.occupancyStatus === "occupied") return "occupied";
  if (
    unit.maintenanceHold ||
    unit.occupancyStatus === "hold" ||
    unit.occupancyStatus === "reserved"
  ) {
    return "hold";
  }
  if (unit.occupancyStatus === "vacant") return "vacant";
  return "other";
}

function periodKey(date: Date, timeZone: string, period: GroupBy): string {
  const month = monthKeyIn(date, timeZone);
  return period === "month" ? month : quarterKey(month);
}

function calendarPeriodKey(date: Date, period: GroupBy): string {
  const month = monthKeyUtc(date);
  return period === "month" ? month : quarterKey(month);
}

function quarterKey(month: string): string {
  const [year, monthNumber] = month.split("-").map(Number);
  return `${year}-Q${Math.floor((monthNumber - 1) / 3) + 1}`;
}

function periodKeys(months: string[], period: GroupBy): string[] {
  if (period === "month") return months;
  const keys: string[] = [];
  for (const month of months) {
    const key = quarterKey(month);
    if (keys[keys.length - 1] !== key) keys.push(key);
  }
  return keys;
}

function profitabilityBasis(currency: string): Record<string, string> {
  return {
    revenue: `posted rent and sale payments received during the period for units of the project, in ${currency}`,
    expenses:
      "approved expenses dated in the period plus completed maintenance cost, attributed to the unit's project",
    net: "revenue - expenses",
    margin: "net / revenue * 100, two decimals; null when revenue is zero",
    unattributed:
      "money whose unit or property could not be tied to exactly one project; reported outside the totals so the totals stay the sum of the rows",
    totals: "sum of the rounded project values",
  };
}
