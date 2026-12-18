import { BadRequestException, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../common/prisma.service.js";
import {
  decimalOf,
  money,
  moneyFromMinorUnits,
  parseDateBound,
  percent,
  startOfMonth,
  startOfNextMonth,
  toIso,
} from "./agency.util.js";

const BILLED_INVOICE_STATUSES = ["PENDING", "SENT", "POSTED", "PAID", "OVERDUE"];
const WORKING_DAYS_PER_MONTH = 30;
const HOURS_PER_WORK_DAY = 8;

export interface ProfitabilityQuery {
  groupBy?: "client" | "project";
  from?: string;
  to?: string;
}

@Injectable()
export class AgencyReportsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Client and project profitability, computed from the rows: invoices are the
   * revenue, logged time is the largest cost, and campaign expenses are the
   * rest. The hourly cost of a person comes from their salary at the same day
   * rate payroll uses (salary / 30), spread over an eight hour day; that
   * assumption is returned with the numbers so nobody has to guess it.
   *
   * A project has no invoice of its own: finance invoices the client, not the
   * project. So a project's revenue is the billable value of the time logged
   * against it, and the response says so instead of splitting the client's
   * invoices across projects by a rule nobody agreed to.
   */
  /**
   * A report with no invoices still has to name a currency: the tenant's own,
   * never a hardcoded one, so an Egyptian company does not read its figures in SAR.
   */
  private async companyCurrency(companyId: string): Promise<string> {
    const company = await this.prisma.company.findUnique({
      where: { id: companyId },
      select: { defaultCurrency: true },
    });
    return company?.defaultCurrency ?? "SAR";
  }

  async profitability(companyId: string, query: ProfitabilityQuery = {}) {
    const groupBy = query.groupBy ?? "client";
    if (groupBy !== "client" && groupBy !== "project") {
      throw new BadRequestException({
        message: "Unknown grouping",
        errors: { groupBy: ["groupBy must be client or project"] },
      });
    }
    const from = parseDateBound(query.from, "from") ?? startOfMonth(new Date());
    const to = parseDateBound(query.to, "to") ?? startOfNextMonth(from);
    if (to <= from) {
      throw new BadRequestException({
        message: "The end of the window is before its start",
        errors: { to: ["to must be after from"] },
      });
    }

    const [invoices, timeLogs, agencyTime, expenses, campaigns, employees, projects, customers] =
      await Promise.all([
        this.prisma.invoice.findMany({
          where: {
            companyId,
            deletedAt: null,
            status: { in: BILLED_INVOICE_STATUSES as any },
            issueDate: { gte: from, lt: to },
          },
          select: { customerId: true, grandTotal: true, amountPaid: true, currency: true },
        }),
        this.prisma.taskTimeLog.findMany({
          where: { companyId, date: { gte: from, lt: to } },
          select: { projectId: true, userId: true, hours: true, minutes: true },
        }),
        this.prisma.mktTimeEntry.findMany({
          where: { companyId, startedAt: { gte: from, lt: to } },
          select: {
            projectId: true,
            userId: true,
            minutes: true,
            billable: true,
            hourlyRate: true,
          },
        }),
        this.prisma.mktExpense.findMany({
          where: {
            companyId,
            status: { not: "void" },
            expenseDate: { gte: from, lt: to },
          },
          select: { campaignId: true, amount: true },
        }),
        this.prisma.mktCampaign.findMany({
          where: { companyId },
          select: { id: true, clientId: true, name: true },
        }),
        this.prisma.employee.findMany({
          where: { companyId, deletedAt: null },
          select: { userId: true, salary: true },
        }),
        this.prisma.project.findMany({
          where: { companyId, deletedAt: null },
          select: { id: true, name: true, contactId: true, contractId: true },
        }),
        this.prisma.customer.findMany({
          where: { companyId, deletedAt: null },
          select: { id: true, accountName: true, legalName: true, firstName: true, lastName: true },
        }),
      ]);

    // salary is a monthly figure in currency units; payroll's own day rate is
    // salary / 30, so an hour is salary / 30 / 8
    const hourlyCost = new Map<string, Prisma.Decimal>();
    for (const employee of employees) {
      if (employee.salary === null || employee.salary === undefined) continue;
      hourlyCost.set(
        employee.userId,
        decimalOf(employee.salary).div(WORKING_DAYS_PER_MONTH).div(HOURS_PER_WORK_DAY),
      );
    }

    const campaignClient = new Map(campaigns.map((campaign) => [campaign.id, campaign.clientId]));
    const projectById = new Map(projects.map((project) => [project.id, project]));
    const customerName = new Map(
      customers.map((customer) => [
        customer.id,
        customer.accountName ||
          customer.legalName ||
          [customer.firstName, customer.lastName].filter(Boolean).join(" ") ||
          customer.id,
      ]),
    );

    type Bucket = {
      key: string;
      name: string;
      invoicedMinor: number;
      collectedMinor: number;
      costTime: Prisma.Decimal;
      costExpenses: Prisma.Decimal;
      billableValue: Prisma.Decimal;
      minutes: number;
    };
    const buckets = new Map<string, Bucket>();
    const bucketFor = (key: string, name: string): Bucket => {
      const existing = buckets.get(key);
      if (existing) return existing;
      const created: Bucket = {
        key,
        name,
        invoicedMinor: 0,
        collectedMinor: 0,
        costTime: decimalOf(0),
        costExpenses: decimalOf(0),
        billableValue: decimalOf(0),
        minutes: 0,
      };
      buckets.set(key, created);
      return created;
    };

    if (groupBy === "client") {
      for (const invoice of invoices) {
        const key = invoice.customerId ?? "unassigned";
        const bucket = bucketFor(key, customerName.get(key) ?? "Unassigned");
        bucket.invoicedMinor += invoice.grandTotal;
        bucket.collectedMinor += invoice.amountPaid;
      }
    }

    const timeBucketKey = (projectId: string | null): { key: string; name: string } => {
      if (groupBy === "project") {
        if (!projectId) return { key: "unassigned", name: "No project" };
        return { key: projectId, name: projectById.get(projectId)?.name ?? projectId };
      }
      const project = projectId ? projectById.get(projectId) : undefined;
      const clientId = project?.contactId ?? null;
      if (!clientId) return { key: "unassigned", name: "No client" };
      return { key: clientId, name: customerName.get(clientId) ?? clientId };
    };

    for (const log of timeLogs) {
      const { key, name } = timeBucketKey(log.projectId ?? null);
      const bucket = bucketFor(key, name);
      const minutes = log.hours * 60 + log.minutes;
      bucket.minutes += minutes;
      const rate = hourlyCost.get(log.userId);
      if (rate) bucket.costTime = bucket.costTime.plus(rate.mul(minutes).div(60));
    }

    for (const entry of agencyTime) {
      const { key, name } = timeBucketKey(entry.projectId ?? null);
      const bucket = bucketFor(key, name);
      bucket.minutes += entry.minutes;
      const rate = hourlyCost.get(entry.userId);
      if (rate) bucket.costTime = bucket.costTime.plus(rate.mul(entry.minutes).div(60));
      if (entry.billable && entry.hourlyRate !== null && entry.hourlyRate !== undefined) {
        bucket.billableValue = bucket.billableValue.plus(
          decimalOf(entry.hourlyRate).mul(entry.minutes).div(60),
        );
      }
    }

    for (const expense of expenses) {
      const clientId = campaignClient.get(expense.campaignId) ?? null;
      if (groupBy === "client") {
        const key = clientId ?? "unassigned";
        const bucket = bucketFor(key, customerName.get(key) ?? "Unassigned");
        bucket.costExpenses = bucket.costExpenses.plus(decimalOf(expense.amount));
      }
      // campaign spend belongs to a client, not to one project: grouping by
      // project would need an allocation rule nobody set, so it is left out of
      // the project rows and stays in the client rows
    }

    const items = [...buckets.values()]
      .map((bucket) => {
        const revenue =
          groupBy === "client" ? decimalOf(bucket.invoicedMinor).div(100) : bucket.billableValue;
        const cost = bucket.costTime.plus(bucket.costExpenses);
        const margin = revenue.minus(cost);
        return {
          key: bucket.key,
          name: bucket.name,
          revenue: money(revenue),
          collected:
            groupBy === "client" ? moneyFromMinorUnits(bucket.collectedMinor) : null,
          costTime: money(bucket.costTime),
          costExpenses: money(bucket.costExpenses),
          cost: money(cost),
          margin: money(margin),
          marginPercent: percent(margin, revenue),
          hours: (bucket.minutes / 60).toFixed(2),
        };
      })
      .sort((a, b) => decimalOf(b.margin).comparedTo(decimalOf(a.margin)));

    const totals = items.reduce(
      (sum, item) => ({
        revenue: sum.revenue.plus(decimalOf(item.revenue)),
        collected: sum.collected.plus(decimalOf(item.collected ?? 0)),
        costTime: sum.costTime.plus(decimalOf(item.costTime)),
        costExpenses: sum.costExpenses.plus(decimalOf(item.costExpenses)),
        cost: sum.cost.plus(decimalOf(item.cost)),
        margin: sum.margin.plus(decimalOf(item.margin)),
        minutes: sum.minutes + Number(item.hours) * 60,
      }),
      {
        revenue: decimalOf(0),
        collected: decimalOf(0),
        costTime: decimalOf(0),
        costExpenses: decimalOf(0),
        cost: decimalOf(0),
        margin: decimalOf(0),
        minutes: 0,
      },
    );

    return {
      groupBy,
      from: from.toISOString(),
      to: to.toISOString(),
      currency: invoices[0]?.currency ?? (await this.companyCurrency(companyId)),
      revenueBasis: groupBy === "client" ? "invoices" : "billable_time",
      assumptions: {
        hourlyCost: `salary / ${WORKING_DAYS_PER_MONTH} / ${HOURS_PER_WORK_DAY}`,
        expensesIncluded: groupBy === "client" ? "campaign expenses" : "none (campaign spend is per client)",
      },
      items,
      totals: {
        revenue: money(totals.revenue),
        collected: money(totals.collected),
        costTime: money(totals.costTime),
        costExpenses: money(totals.costExpenses),
        cost: money(totals.cost),
        margin: money(totals.margin),
        marginPercent: percent(totals.margin, totals.revenue),
        hours: (totals.minutes / 60).toFixed(2),
      },
    };
  }

  /**
   * Who is carrying what: open and overdue tasks, hours logged in the window,
   * and how full that makes their week. Capacity is a parameter because a
   * four-day week is a real arrangement, not an exception.
   */
  async teamLoad(
    companyId: string,
    query: { from?: string; to?: string; capacityHoursPerWeek?: number | string } = {},
  ) {
    const from = parseDateBound(query.from, "from") ?? startOfMonth(new Date());
    const to = parseDateBound(query.to, "to") ?? startOfNextMonth(from);
    if (to <= from) {
      throw new BadRequestException({
        message: "The end of the window is before its start",
        errors: { to: ["to must be after from"] },
      });
    }
    const capacityPerWeek = Number(query.capacityHoursPerWeek ?? 40);
    if (!Number.isFinite(capacityPerWeek) || capacityPerWeek <= 0) {
      throw new BadRequestException({
        message: "Capacity must be a positive number of hours",
        errors: { capacityHoursPerWeek: ["capacityHoursPerWeek must be greater than zero"] },
      });
    }
    const weeks = (to.getTime() - from.getTime()) / (7 * 24 * 60 * 60 * 1000);
    const capacityHours = decimalOf(capacityPerWeek).mul(weeks);

    const [memberships, openTaskGroups, overdueTaskGroups, taskTimeGroups, agencyTimeGroups] =
      await Promise.all([
        this.prisma.companyMembership.findMany({
          where: { companyId, status: "ACTIVE" },
          select: { userId: true, user: { select: { id: true, name: true, email: true } } },
        }),
        this.prisma.departmentTask.groupBy({
          by: ["assigneeId"],
          where: {
            companyId,
            deletedAt: null,
            status: { notIn: ["done", "cancelled"] },
            assigneeId: { not: null },
          },
          _count: { _all: true },
        }),
        this.prisma.departmentTask.groupBy({
          by: ["assigneeId"],
          where: {
            companyId,
            deletedAt: null,
            status: { notIn: ["done", "cancelled"] },
            assigneeId: { not: null },
            dueDate: { lt: new Date() },
          },
          _count: { _all: true },
        }),
        this.prisma.taskTimeLog.groupBy({
          by: ["userId"],
          where: { companyId, date: { gte: from, lt: to } },
          _sum: { hours: true, minutes: true },
        }),
        this.prisma.mktTimeEntry.groupBy({
          by: ["userId"],
          where: { companyId, startedAt: { gte: from, lt: to } },
          _sum: { minutes: true },
        }),
      ]);

    const openByUser = new Map(
      openTaskGroups.map((group) => [group.assigneeId as string, group._count?._all ?? 0]),
    );
    const overdueByUser = new Map(
      overdueTaskGroups.map((group) => [group.assigneeId as string, group._count?._all ?? 0]),
    );
    const minutesByUser = new Map<string, number>();
    for (const group of taskTimeGroups) {
      minutesByUser.set(group.userId, (group._sum?.hours ?? 0) * 60 + (group._sum?.minutes ?? 0));
    }
    for (const group of agencyTimeGroups) {
      minutesByUser.set(group.userId, (minutesByUser.get(group.userId) ?? 0) + (group._sum?.minutes ?? 0));
    }

    const items = memberships
      .map((membership) => {
        const userId = membership.userId;
        const minutes = minutesByUser.get(userId) ?? 0;
        const loggedHours = decimalOf(minutes).div(60);
        return {
          userId,
          name: membership.user?.name ?? membership.user?.email ?? userId,
          email: membership.user?.email ?? null,
          openTasks: openByUser.get(userId) ?? 0,
          overdueTasks: overdueByUser.get(userId) ?? 0,
          loggedHours: loggedHours.toFixed(2),
          capacityHours: capacityHours.toFixed(2),
          utilizationPercent: percent(loggedHours, capacityHours),
          overCapacity: loggedHours.gt(capacityHours),
        };
      })
      .sort((a, b) => Number(b.utilizationPercent) - Number(a.utilizationPercent));

    return {
      from: from.toISOString(),
      to: to.toISOString(),
      capacityHoursPerWeek: capacityPerWeek,
      weeks: weeks.toFixed(2),
      items,
      totals: {
        people: items.length,
        openTasks: items.reduce((sum, item) => sum + item.openTasks, 0),
        overdueTasks: items.reduce((sum, item) => sum + item.overdueTasks, 0),
        loggedHours: (
          items.reduce((sum, item) => sum + Number(item.loggedHours), 0)
        ).toFixed(2),
      },
    };
  }
}
