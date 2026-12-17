import { Injectable } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { EntitlementService } from "../entitlements/entitlement.service.js";

export const SEARCHABLE_TYPES = [
  "employee",
  "customer",
  "lead",
  "deal",
  "task",
  "project",
  "invoice",
] as const;
export type SearchEntityType = (typeof SEARCHABLE_TYPES)[number];

export interface SearchResultItem {
  type: SearchEntityType;
  id: string;
  title: string;
  metadata: Record<string, unknown>;
}

const PER_TYPE_TAKE = 10;

const TYPE_PERMISSIONS: Record<SearchEntityType, string[]> = {
  employee: ["people.view"],
  customer: ["crm.view"],
  lead: ["crm.view"],
  deal: ["crm.view"],
  task: ["tasks.view"],
  project: ["projects.view"],
  invoice: ["portals.billing", "company.view", "company.manage"],
};

@Injectable()
export class SearchService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly entitlements: EntitlementService,
  ) {}

  private async can(companyId: string, moduleKey: string): Promise<boolean> {
    return this.entitlements.hasModuleAccess(companyId, moduleKey);
  }

  async search(
    companyId: string,
    q: string,
    types: SearchEntityType[] | undefined,
    page: number,
    limit: number,
    permissions?: string[],
  ): Promise<{ items: SearchResultItem[]; total: number; page: number; limit: number }> {
    const wanted = types && types.length > 0 ? types : [...SEARCHABLE_TYPES];
    const perms = permissions ?? null;
    const hasPerm = (t: SearchEntityType) => {
      if (perms === null) return true;
      const needed = TYPE_PERMISSIONS[t];
      return needed.some((p) => perms.includes(p));
    };
    const contains = { contains: q, mode: "insensitive" as const };

    // Normalize defensively: the DTO validates page/limit, but this service is
    // also callable from other code paths (and unit tests).
    const safePage = Number.isFinite(page) && page > 0 ? Math.floor(page) : 1;
    const safeLimit = Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : 20;

    // F-09: each type must fetch enough candidates that a later page can still
    // contain rows. Without this, page > 1 always returned an empty slice once
    // the per-type cap divided out.
    const perTypeTake = Math.max(PER_TYPE_TAKE, safePage * safeLimit);

    const collected: SearchResultItem[] = [];
    let total = 0;

    if (wanted.includes("employee") && hasPerm("employee") && (await this.can(companyId, "hr_core"))) {
      const where: any = { companyId, deletedAt: null, OR: [{ firstName: contains }, { lastName: contains }, { employeeNumber: contains }] };
      const [count, rows] = await Promise.all([
        this.prisma.employee.count({ where }),
        this.prisma.employee.findMany({
          where,
          select: { id: true, firstName: true, lastName: true, employeeNumber: true, jobTitle: true },
          take: perTypeTake,
        }),
      ]);
      total += count;
      collected.push(...rows.map((r) => ({ type: "employee" as const, id: r.id, title: [r.firstName, r.lastName].filter(Boolean).join(" ") || r.employeeNumber, metadata: { employeeNumber: r.employeeNumber, jobTitle: r.jobTitle } })));
    }

    if (wanted.includes("customer") && hasPerm("customer") && (await this.can(companyId, "crm"))) {
      const where: any = { companyId, deletedAt: null, OR: [{ firstName: contains }, { lastName: contains }, { accountName: contains }, { legalName: contains }, { email: contains }, { phone: contains }] };
      const [count, rows] = await Promise.all([
        this.prisma.customer.count({ where }),
        this.prisma.customer.findMany({
          where,
          select: { id: true, firstName: true, lastName: true, accountName: true, legalName: true, email: true, phone: true },
          take: perTypeTake,
        }),
      ]);
      total += count;
      collected.push(...rows.map((r) => ({ type: "customer" as const, id: r.id, title: r.accountName || r.legalName || [r.firstName, r.lastName].filter(Boolean).join(" ") || r.email || r.id, metadata: { email: r.email, phone: r.phone } })));
    }

    if (wanted.includes("lead") && hasPerm("lead") && (await this.can(companyId, "crm"))) {
      const where: any = { companyId, deletedAt: null, OR: [{ name: contains }, { email: contains }, { companyName: contains }] };
      const [count, rows] = await Promise.all([
        this.prisma.lead.count({ where }),
        this.prisma.lead.findMany({
          where,
          select: { id: true, name: true, email: true, companyName: true, status: true },
          take: perTypeTake,
        }),
      ]);
      total += count;
      collected.push(...rows.map((r) => ({ type: "lead" as const, id: r.id, title: r.name, metadata: { email: r.email, companyName: r.companyName, status: r.status } })));
    }

    if (wanted.includes("deal") && hasPerm("deal") && (await this.can(companyId, "crm"))) {
      const where: any = { companyId, deletedAt: null, title: contains };
      const [count, rows] = await Promise.all([
        this.prisma.deal.count({ where }),
        this.prisma.deal.findMany({
          where,
          select: { id: true, title: true, stage: true },
          take: perTypeTake,
        }),
      ]);
      total += count;
      collected.push(...rows.map((r) => ({ type: "deal" as const, id: r.id, title: r.title, metadata: { stage: r.stage } })));
    }

    if (wanted.includes("task") && hasPerm("task") && (await this.can(companyId, "tasks"))) {
      const where: any = { companyId, deletedAt: null, OR: [{ title: contains }, { description: contains }] };
      const [count, rows] = await Promise.all([
        this.prisma.departmentTask.count({ where }),
        this.prisma.departmentTask.findMany({
          where,
          select: { id: true, title: true, status: true, priority: true },
          take: perTypeTake,
        }),
      ]);
      total += count;
      collected.push(...rows.map((r) => ({ type: "task" as const, id: r.id, title: r.title, metadata: { status: r.status, priority: r.priority } })));
    }

    if (wanted.includes("project") && hasPerm("project") && (await this.can(companyId, "projects"))) {
      const where: any = { companyId, deletedAt: null, name: contains };
      const [count, rows] = await Promise.all([
        this.prisma.project.count({ where }),
        this.prisma.project.findMany({
          where,
          select: { id: true, name: true, status: true },
          take: perTypeTake,
        }),
      ]);
      total += count;
      collected.push(...rows.map((r) => ({ type: "project" as const, id: r.id, title: r.name, metadata: { status: r.status } })));
    }

    if (wanted.includes("invoice") && hasPerm("invoice") && (await this.can(companyId, "finance"))) {
      const where: any = { companyId, deletedAt: null, OR: [{ invoiceNumber: contains }, { customerName: contains }] };
      const [count, rows] = await Promise.all([
        this.prisma.invoice.count({ where }),
        this.prisma.invoice.findMany({
          where,
          select: { id: true, invoiceNumber: true, customerName: true, status: true, grandTotal: true },
          take: perTypeTake,
        }),
      ]);
      total += count;
      collected.push(...rows.map((r) => ({ type: "invoice" as const, id: r.id, title: r.invoiceNumber ?? "", metadata: { customerName: r.customerName, status: r.status, grandTotal: r.grandTotal } })));
    }

    const start = (safePage - 1) * safeLimit;
    return { items: collected.slice(start, start + safeLimit), total, page: safePage, limit: safeLimit };
  }
}




