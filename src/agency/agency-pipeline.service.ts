import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../common/prisma.service.js";
import { AuditService } from "../audit/audit.service.js";
import { assertTenantRefs } from "../common/tenant-refs.js";
import { orderByOf, parseSort } from "../common/dto/list-query.dto.js";
import {
  decimalOf,
  formLineTitle,
  formTotal,
  money,
  moneyFromMinorUnits,
  pageParams,
  searchFilter,
  toIso,
} from "./agency.util.js";

const CLIENT_SORT_FIELDS = ["createdAt", "accountName", "legalName", "status"] as const;

/** Invoice states that are money the company has actually billed. */
const BILLED_INVOICE_STATUSES = ["PENDING", "SENT", "POSTED", "PAID", "OVERDUE"];

export interface ClientListQuery {
  page?: number | string;
  limit?: number | string;
  q?: string;
  sort?: string;
  status?: string;
}

function clientName(customer: any): string {
  return (
    customer.accountName ||
    customer.legalName ||
    [customer.firstName, customer.lastName].filter(Boolean).join(" ") ||
    customer.email ||
    customer.id
  );
}

@Injectable()
export class AgencyPipelineService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /**
   * The funnel the agency runs on, in one read: how many leads, what the open
   * quotations are worth, what is contracted, and what has been billed and
   * collected. Every number is summed on the server from the rows themselves.
   */
  async board(companyId: string, query: { from?: string; to?: string } = {}) {
    const window: Prisma.DateTimeFilter = {
      ...(query.from ? { gte: new Date(query.from) } : {}),
      ...(query.to ? { lte: new Date(query.to) } : {}),
    };
    const hasWindow = Boolean(query.from || query.to);

    const [leadGroups, quotationGroups, contractGroups, projectGroups, openTasks, overdueTasks, invoiceTotals, clientCount] =
      await Promise.all([
        this.prisma.lead.groupBy({
          by: ["status"],
          where: { companyId, deletedAt: null, ...(hasWindow ? { createdAt: window } : {}) },
          _count: { _all: true },
        }),
        this.prisma.crmQuotation.groupBy({
          by: ["status"],
          where: { companyId, deletedAt: null, ...(hasWindow ? { createdAt: window } : {}) },
          _count: { _all: true },
          _sum: { total: true },
        }),
        this.prisma.crmContract.groupBy({
          by: ["status"],
          where: { companyId, deletedAt: null, ...(hasWindow ? { createdAt: window } : {}) },
          _count: { _all: true },
        }),
        this.prisma.project.groupBy({
          by: ["status"],
          where: { companyId, deletedAt: null },
          _count: { _all: true },
        }),
        this.prisma.departmentTask.count({
          where: { companyId, deletedAt: null, status: { notIn: ["done", "cancelled"] } },
        }),
        this.prisma.departmentTask.count({
          where: {
            companyId,
            deletedAt: null,
            status: { notIn: ["done", "cancelled"] },
            dueDate: { lt: new Date() },
          },
        }),
        this.prisma.invoice.aggregate({
          where: {
            companyId,
            deletedAt: null,
            status: { in: BILLED_INVOICE_STATUSES as any },
            ...(hasWindow ? { issueDate: window } : {}),
          },
          _sum: { grandTotal: true, amountPaid: true },
          _count: { _all: true },
        }),
        this.prisma.customer.count({
          where: {
            companyId,
            deletedAt: null,
            OR: [
              { contracts: { some: { deletedAt: null } } },
              { deals: { some: { deletedAt: null } } },
            ],
          },
        }),
      ]);

    const countMap = (groups: Array<{ status?: string; _count?: { _all?: number } }>) => {
      const map: Record<string, number> = {};
      for (const group of groups) {
        if (!group.status) continue;
        map[String(group.status).toLowerCase()] = group._count?._all ?? 0;
      }
      return map;
    };

    const leadCounts = countMap(leadGroups as any[]);
    const quotationCounts = countMap(quotationGroups as any[]);
    const contractCounts = countMap(contractGroups as any[]);
    const projectCounts = countMap(projectGroups as any[]);

    const openQuotationValue = quotationGroups
      .filter((group) => ["draft", "sent", "pending"].includes(String(group.status).toLowerCase()))
      .reduce((sum, group) => sum.plus(decimalOf(group._sum?.total ?? 0)), decimalOf(0));

    const sum = (map: Record<string, number>, keys: string[]) =>
      keys.reduce((total, key) => total + (map[key] ?? 0), 0);

    return {
      from: query.from ? new Date(query.from).toISOString() : null,
      to: query.to ? new Date(query.to).toISOString() : null,
      stages: {
        leads: {
          total: sum(leadCounts, Object.keys(leadCounts)),
          byStatus: leadCounts,
          won: leadCounts["closed_won"] ?? 0,
          lost: leadCounts["closed_lost"] ?? 0,
        },
        quotations: {
          total: sum(quotationCounts, Object.keys(quotationCounts)),
          byStatus: quotationCounts,
          openValue: money(openQuotationValue),
        },
        clients: { total: clientCount },
        contracts: {
          total: sum(contractCounts, Object.keys(contractCounts)),
          byStatus: contractCounts,
        },
        projects: {
          total: sum(projectCounts, Object.keys(projectCounts)),
          byStatus: projectCounts,
          active: projectCounts["active"] ?? projectCounts["in_progress"] ?? 0,
        },
        tasks: { open: openTasks, overdue: overdueTasks },
        invoicing: {
          invoices: invoiceTotals._count?._all ?? 0,
          invoiced: moneyFromMinorUnits(invoiceTotals._sum?.grandTotal ?? 0),
          collected: moneyFromMinorUnits(invoiceTotals._sum?.amountPaid ?? 0),
          outstanding: moneyFromMinorUnits(
            (invoiceTotals._sum?.grandTotal ?? 0) - (invoiceTotals._sum?.amountPaid ?? 0),
          ),
        },
      },
    };
  }

  /** The clients that carry agency work, with what they are worth so far. */
  async listClients(companyId: string, query: ClientListQuery = {}) {
    const { page, limit, skip, take } = pageParams(query);
    const where: Prisma.CustomerWhereInput = {
      companyId,
      deletedAt: null,
      ...(query.status ? { status: query.status } : {}),
      OR: [
        { contracts: { some: { deletedAt: null } } },
        { deals: { some: { deletedAt: null } } },
        { invoices: { some: { deletedAt: null } } },
      ],
    };
    const search = searchFilter(query.q, ["accountName", "legalName", "firstName", "lastName", "email"]);
    if (search) where.AND = [{ OR: search as Prisma.CustomerWhereInput[] }];

    const orderBy = orderByOf(parseSort(query.sort, CLIENT_SORT_FIELDS, "createdAt:desc"));
    const [rows, total] = await Promise.all([
      this.prisma.customer.findMany({
        where,
        orderBy,
        skip,
        take,
        select: {
          id: true,
          accountName: true,
          legalName: true,
          firstName: true,
          lastName: true,
          email: true,
          phone: true,
          status: true,
          createdAt: true,
        },
      }),
      this.prisma.customer.count({ where }),
    ]);

    const ids = rows.map((row) => row.id);
    const revenue = new Map<string, { invoiced: number; collected: number }>();
    if (ids.length > 0) {
      const grouped = await this.prisma.invoice.groupBy({
        by: ["customerId"],
        where: {
          companyId,
          deletedAt: null,
          customerId: { in: ids },
          status: { in: BILLED_INVOICE_STATUSES as any },
        },
        _sum: { grandTotal: true, amountPaid: true },
      });
      for (const row of grouped) {
        if (!row.customerId) continue;
        revenue.set(row.customerId, {
          invoiced: row._sum?.grandTotal ?? 0,
          collected: row._sum?.amountPaid ?? 0,
        });
      }
    }

    const items = rows.map((row) => {
      const figures = revenue.get(row.id) ?? { invoiced: 0, collected: 0 };
      return {
        id: row.id,
        name: clientName(row),
        accountName: row.accountName ?? null,
        email: row.email ?? null,
        phone: row.phone ?? null,
        status: row.status,
        createdAt: toIso(row.createdAt),
        invoiced: moneyFromMinorUnits(figures.invoiced),
        collected: moneyFromMinorUnits(figures.collected),
        outstanding: moneyFromMinorUnits(figures.invoiced - figures.collected),
      };
    });
    return { items, total, page, limit };
  }

  /** One client in full: what they signed, what is running, what they owe. */
  async clientOverview(companyId: string, customerId: string) {
    const customer = await this.prisma.customer.findFirst({
      where: { id: customerId, companyId, deletedAt: null },
    });
    if (!customer) throw new NotFoundException("Client not found");

    const [contracts, projects, invoices, campaigns, contentCounts] = await Promise.all([
      this.prisma.crmContract.findMany({
        where: { companyId, contactId: customerId, deletedAt: null },
        orderBy: { createdAt: "desc" },
      }),
      this.prisma.project.findMany({
        where: { companyId, contactId: customerId, deletedAt: null },
        orderBy: { createdAt: "desc" },
      }),
      this.prisma.invoice.findMany({
        where: { companyId, customerId, deletedAt: null },
        orderBy: { issueDate: "desc" },
      }),
      this.prisma.mktCampaign.findMany({
        where: { companyId, clientId: customerId },
        orderBy: { createdAt: "desc" },
      }),
      this.prisma.mktContentItem.groupBy({
        by: ["status"],
        where: { companyId, clientId: customerId, archived: false },
        _count: { _all: true },
      }),
    ]);

    const projectIds = projects.map((project) => project.id);
    const [openTasks, overdueTasks, timeLogs, agencyTime] = await Promise.all([
      projectIds.length
        ? this.prisma.departmentTask.count({
            where: {
              companyId,
              projectId: { in: projectIds },
              deletedAt: null,
              status: { notIn: ["done", "cancelled"] },
            },
          })
        : Promise.resolve(0),
      projectIds.length
        ? this.prisma.departmentTask.count({
            where: {
              companyId,
              projectId: { in: projectIds },
              deletedAt: null,
              status: { notIn: ["done", "cancelled"] },
              dueDate: { lt: new Date() },
            },
          })
        : Promise.resolve(0),
      projectIds.length
        ? this.prisma.taskTimeLog.findMany({
            where: { companyId, projectId: { in: projectIds } },
            select: { hours: true, minutes: true },
          })
        : Promise.resolve([] as Array<{ hours: number; minutes: number }>),
      projectIds.length
        ? this.prisma.mktTimeEntry.findMany({
            where: { companyId, projectId: { in: projectIds } },
            select: { minutes: true },
          })
        : Promise.resolve([] as Array<{ minutes: number }>),
    ]);

    const invoicedMinor = invoices
      .filter((invoice) => BILLED_INVOICE_STATUSES.includes(invoice.status as string))
      .reduce((sum, invoice) => sum + invoice.grandTotal, 0);
    const collectedMinor = invoices
      .filter((invoice) => BILLED_INVOICE_STATUSES.includes(invoice.status as string))
      .reduce((sum, invoice) => sum + invoice.amountPaid, 0);
    const campaignSpend = await this.campaignSpend(companyId, campaigns.map((c) => c.id));
    const loggedMinutes =
      timeLogs.reduce((sum, log) => sum + log.hours * 60 + log.minutes, 0) +
      agencyTime.reduce((sum, entry) => sum + entry.minutes, 0);

    const contentByStatus: Record<string, number> = {};
    for (const group of contentCounts) {
      contentByStatus[group.status] = group._count?._all ?? 0;
    }

    return {
      client: {
        id: customer.id,
        name: clientName(customer),
        email: customer.email ?? null,
        phone: customer.phone ?? null,
        status: customer.status,
      },
      contracts: contracts.map((contract) => ({
        id: contract.id,
        title: contract.title,
        status: contract.status,
        approvalStatus: contract.approvalStatus,
        currency: contract.currency,
        approvedAt: toIso(contract.approvedAt),
        createdAt: toIso(contract.createdAt),
      })),
      projects: projects.map((project) => ({
        id: project.id,
        name: project.name,
        status: project.status,
        progress: project.progress,
        startDate: toIso(project.startDate),
        dueDate: toIso(project.dueDate),
        budget: project.budget === null || project.budget === undefined ? null : money(project.budget),
        currency: project.currency ?? null,
      })),
      work: {
        openTasks,
        overdueTasks,
        loggedHours: (loggedMinutes / 60).toFixed(2),
      },
      campaigns: campaigns.map((campaign) => ({
        id: campaign.id,
        code: campaign.code,
        name: campaign.name,
        status: campaign.status,
        budget: money(campaign.budgetAmount),
        currency: campaign.currency,
      })),
      campaignSpend: money(campaignSpend),
      content: { total: Object.values(contentByStatus).reduce((a, b) => a + b, 0), byStatus: contentByStatus },
      billing: {
        invoices: invoices.length,
        invoiced: moneyFromMinorUnits(invoicedMinor),
        collected: moneyFromMinorUnits(collectedMinor),
        outstanding: moneyFromMinorUnits(invoicedMinor - collectedMinor),
        currency: invoices[0]?.currency ?? "SAR",
      },
    };
  }

  /**
   * A quotation the client accepted becomes a contract draft. The contract
   * keeps a pointer to the quotation it came from, so asking twice returns the
   * contract that already exists instead of writing a second one.
   */
  async acceptQuotation(
    companyId: string,
    actorId: string,
    quotationId: string,
    dto: Record<string, any> = {},
  ) {
    const quotation = await this.prisma.crmQuotation.findFirst({
      where: { id: quotationId, companyId, deletedAt: null },
    });
    if (!quotation) throw new NotFoundException("Quotation not found");

    const clientId = quotation.contactId ?? dto?.clientId ?? null;
    if (!clientId) {
      throw new BadRequestException({
        message: "This quotation has no client; send clientId to accept it for one",
        errors: { clientId: ["clientId is required when the quotation has no contact"] },
      });
    }
    await assertTenantRefs(companyId, [
      { value: clientId, model: this.prisma.customer, label: "client", softDelete: true },
    ]);

    const existing = await this.prisma.crmContract.findFirst({
      where: {
        companyId,
        deletedAt: null,
        form: { path: ["sourceQuotationId"], equals: quotation.id },
      },
    });
    if (existing) {
      return {
        quotation: {
          id: quotation.id,
          title: quotation.title,
          total: money(quotation.total),
          currency: quotation.currency,
          approvalStatus: quotation.approvalStatus,
        },
        contract: this.presentContract(existing),
        alreadyConverted: true,
      };
    }

    const accepted = await this.prisma.crmQuotation.update({
      where: { id: quotation.id },
      data: {
        approvalStatus: "approved",
        approvedAt: new Date(),
        approvedBy: actorId,
        contactId: clientId,
      },
    });

    const form = {
      ...((quotation.form ?? {}) as Record<string, unknown>),
      sourceQuotationId: quotation.id,
      sourceQuotationTotal: Number(quotation.total),
    };
    const contract = await this.prisma.crmContract.create({
      data: {
        companyId,
        title: quotation.title,
        status: "draft",
        form: form as Prisma.InputJsonValue,
        currency: quotation.currency,
        contactId: clientId,
        dealId: quotation.dealId ?? null,
        createdBy: actorId,
        approvalStatus: "pending",
      },
    });

    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "MKT_QUOTATION_ACCEPTED",
      resourceType: "CrmContract",
      resourceId: contract.id,
      after: { quotationId: quotation.id, total: money(accepted.total) },
    });
    return {
      quotation: {
        id: accepted.id,
        title: accepted.title,
        total: money(accepted.total),
        currency: accepted.currency,
        approvalStatus: accepted.approvalStatus,
      },
      contract: this.presentContract(contract),
      alreadyConverted: false,
    };
  }

  /**
   * A signed contract starts the delivery: one project, one task per contract
   * line, and the people who will do the work. Launching the same contract
   * twice is refused with the project that already exists, because two projects
   * for one contract split the hours and the profitability across both.
   */
  async launchProject(
    companyId: string,
    actorId: string,
    contractId: string,
    dto: Record<string, any> = {},
  ) {
    const contract = await this.prisma.crmContract.findFirst({
      where: { id: contractId, companyId, deletedAt: null },
    });
    if (!contract) throw new NotFoundException("Contract not found");
    if (contract.approvalStatus !== "approved") {
      throw new BadRequestException({
        message: "The contract must be approved before delivery starts",
        errors: { approvalStatus: [`contract is ${contract.approvalStatus}`] },
      });
    }
    const already = await this.prisma.project.findFirst({
      where: { companyId, contractId: contract.id, deletedAt: null },
      select: { id: true, name: true },
    });
    if (already) {
      throw new ConflictException({
        message: "This contract already has a project",
        projectId: already.id,
        projectName: already.name,
      });
    }

    const ownerId = dto?.ownerUserId ?? actorId;
    const memberIds: string[] = Array.isArray(dto?.memberIds) ? dto.memberIds : [];
    await this.assertMembers(companyId, [ownerId, ...memberIds]);

    const lines = Array.isArray((contract.form as any)?.lines) ? (contract.form as any).lines : [];
    const taskInputs: Array<Record<string, any>> = lines.length
      ? lines.map((line: Record<string, any>, index: number) => ({
          title: formLineTitle(line, index),
          estimatedHours: Number(line?.hours ?? line?.estimatedHours ?? 0) || 0,
          assigneeId: dto?.assigneeId ?? null,
          dueDate: dto?.dueDate ? new Date(dto.dueDate) : null,
        }))
      : Array.isArray(dto?.tasks)
        ? dto.tasks.map((task: Record<string, any>, index: number) => ({
            title: formLineTitle(task, index),
            estimatedHours: Number(task?.estimatedHours ?? 0) || 0,
            assigneeId: task?.assigneeId ?? dto?.assigneeId ?? null,
            dueDate: task?.dueDate ? new Date(task.dueDate) : null,
          }))
        : [];

    const budget =
      dto?.budget === undefined || dto?.budget === null
        ? Math.round(formTotal(contract.form).toNumber())
        : Math.round(Number(dto.budget));

    const created = await this.prisma.$transaction(async (tx) => {
      const project = await tx.project.create({
        data: {
          companyId,
          name: dto?.name ? String(dto.name).trim() : contract.title,
          description: dto?.description ?? "",
          status: "planning",
          priority: dto?.priority ?? "medium",
          category: dto?.category ?? "agency",
          startDate: dto?.startDate ? new Date(dto.startDate) : null,
          dueDate: dto?.dueDate ? new Date(dto.dueDate) : null,
          ownerId,
          createdById: actorId,
          budget,
          currency: contract.currency,
          contactId: contract.contactId ?? null,
          contractId: contract.id,
          dealId: contract.dealId ?? null,
        },
      });
      await tx.projectMember.create({
        data: { companyId, projectId: project.id, userId: ownerId, role: "owner" },
      });
      for (const memberId of memberIds) {
        if (memberId === ownerId) continue;
        await tx.projectMember.create({
          data: { companyId, projectId: project.id, userId: memberId, role: "member" },
        });
      }
      const tasks = [];
      for (const input of taskInputs) {
        tasks.push(
          await tx.departmentTask.create({
            data: {
              companyId,
              title: input.title,
              description: "",
              status: "todo",
              priority: "medium",
              type: "task",
              projectId: project.id,
              contactId: contract.contactId ?? null,
              contractId: contract.id,
              reporterId: actorId,
              assigneeId: input.assigneeId,
              estimatedHours: input.estimatedHours,
              dueDate: input.dueDate,
            },
          }),
        );
      }
      const updatedContract = await tx.crmContract.update({
        where: { id: contract.id },
        data: {
          convertedToTasks: true,
          createdTaskIds: tasks.map((task) => task.id) as Prisma.InputJsonValue,
        },
      });
      return { project, tasks, contract: updatedContract };
    });

    await this.audit.log({
      companyId,
      actorUserId: actorId,
      action: "MKT_CONTRACT_LAUNCHED",
      resourceType: "Project",
      resourceId: created.project.id,
      after: {
        contractId: contract.id,
        tasks: created.tasks.length,
        budget,
      },
    });

    return {
      project: {
        id: created.project.id,
        name: created.project.name,
        status: created.project.status,
        budget: money(budget),
        currency: created.project.currency,
        startDate: toIso(created.project.startDate),
        dueDate: toIso(created.project.dueDate),
        contactId: created.project.contactId ?? null,
        contractId: created.project.contractId ?? null,
      },
      tasks: created.tasks.map((task) => ({
        id: task.id,
        title: task.title,
        status: task.status,
        assigneeId: task.assigneeId ?? null,
        estimatedHours: task.estimatedHours,
        dueDate: toIso(task.dueDate),
      })),
      contract: this.presentContract(created.contract),
    };
  }

  private presentContract(contract: any) {
    return {
      id: contract.id,
      title: contract.title,
      status: contract.status,
      approvalStatus: contract.approvalStatus,
      currency: contract.currency,
      contactId: contract.contactId ?? null,
      dealId: contract.dealId ?? null,
      convertedToTasks: Boolean(contract.convertedToTasks),
      approvedAt: toIso(contract.approvedAt),
      createdAt: toIso(contract.createdAt),
    };
  }

  private async campaignSpend(companyId: string, campaignIds: string[]) {
    if (campaignIds.length === 0) return decimalOf(0);
    const grouped = await this.prisma.mktExpense.groupBy({
      by: ["campaignId"],
      where: { companyId, campaignId: { in: campaignIds }, status: { not: "void" } },
      _sum: { amount: true },
    });
    return grouped.reduce((sum, row) => sum.plus(decimalOf(row._sum?.amount ?? 0)), decimalOf(0));
  }

  private async assertMembers(companyId: string, userIds: string[]) {
    const unique = [...new Set(userIds.filter(Boolean))];
    if (unique.length === 0) return;
    const memberships = await this.prisma.companyMembership.findMany({
      where: { companyId, userId: { in: unique }, status: "ACTIVE" },
      select: { userId: true },
    });
    const active = new Set(memberships.map((membership) => membership.userId));
    const missing = unique.filter((userId) => !active.has(userId));
    if (missing.length > 0) {
      throw new BadRequestException({
        message: "Some users are not active members of this company",
        errors: { memberIds: [`not a member: ${missing.join(", ")}`] },
      });
    }
  }
}
