import { Injectable } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { EntitlementService } from "../entitlements/entitlement.service.js";

/**
 * Reports use ONLY persisted data. Formulas are explicit:
 * - completionRate = tasksCompleted / max(tasksCreated, 1)
 * All counts are company-scoped; date bounds are UTC day boundaries.
 */
@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly entitlements: EntitlementService,
  ) {}

  private dayBounds(dateStr?: string): { start: Date; end: Date } {
    const base = dateStr ? new Date(dateStr) : new Date();
    const start = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate()));
    const end = new Date(start.getTime() + 24 * 3600 * 1000);
    return { start, end };
  }

  async daily(companyId: string, dateStr?: string) {
    const { start, end } = this.dayBounds(dateStr);
    const inRange = { gte: start, lt: end };

    const [tasksCreated, tasksCompleted, projectsActive, attendancePresent] = await Promise.all([
      this.prisma.departmentTask.count({ where: { companyId, createdAt: inRange } }),
      this.prisma.departmentTask.count({ where: { companyId, completedAt: inRange } }),
      this.prisma.project.count({ where: { companyId, status: "active" } }),
      this.prisma.attendance.count({ where: { companyId, date: inRange } }),
    ]);

    let crmActivities: number | null = null;
    if (await this.entitlements.hasModuleAccess(companyId, "crm")) {
      crmActivities = await this.prisma.crmActivity.count({ where: { companyId, createdAt: inRange } });
    }

    let invoicesIssued: number | null = null;
    if (await this.entitlements.hasModuleAccess(companyId, "finance")) {
      invoicesIssued = await this.prisma.invoice.count({ where: { companyId, issueDate: inRange } });
    }

    return {
      date: start.toISOString().slice(0, 10),
      tasksCreated,
      tasksCompleted,
      projectsActive,
      attendancePresent,
      crmActivities,
      invoicesIssued,
    };
  }

  async performance(
    companyId: string,
    fromStr: string,
    toStr: string,
    departmentId?: string,
    branchId?: string,
  ) {
    const from = new Date(fromStr);
    const to = new Date(toStr);
    const inRange = { gte: from, lte: to };

    const taskWhere: any = { companyId, createdAt: inRange };
    if (departmentId) taskWhere.departmentId = departmentId;
    if (branchId) taskWhere.branchId = branchId;

    const [tasksCreated, tasksCompleted, projectsCompleted, projectsActive, attendanceDays] = await Promise.all([
      this.prisma.departmentTask.count({ where: taskWhere }),
      this.prisma.departmentTask.count({ where: { ...taskWhere, completedAt: inRange } }),
      this.prisma.project.count({ where: { companyId, status: "completed" } }),
      this.prisma.project.count({ where: { companyId, status: "active" } }),
      this.prisma.attendance.count({ where: { companyId, date: inRange } }),
    ]);

    const completionRate = tasksCompleted / Math.max(tasksCreated, 1);
    return {
      from: from.toISOString(),
      to: to.toISOString(),
      tasksCreated,
      tasksCompleted,
      completionRate: Number(completionRate.toFixed(4)),
      projectsCompleted,
      projectsActive,
      attendanceDays,
      filters: { departmentId: departmentId ?? null, branchId: branchId ?? null },
    };
  }
}