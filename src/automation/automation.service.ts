import { Injectable } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { NotificationsService } from "../notifications/notifications.service.js";

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: string }).code === "P2002";
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

@Injectable()
export class AutomationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  async listEvents(companyId: string, ruleId?: string) {
    return this.prisma.automationEvent.findMany({
      where: { companyId, ...(ruleId ? { ruleId } : {}) },
      orderBy: { firedAt: "desc" },
      take: 100,
    });
  }

  async fireIdempotent(params: {
    companyId: string;
    ruleId: string;
    entityId: string;
    period?: "day" | "hour" | "once";
    recipientUserIds: string[];
    title: string;
    message: string;
    link?: string;
  }) {
    const now = new Date();
    const token =
      params.period === "hour"
        ? now.toISOString().slice(0, 13)
        : params.period === "once"
          ? "always"
          : now.toISOString().slice(0, 10);
    const eventKey = `${params.ruleId}:${params.entityId}:${token}`;

    const requested = Array.from(new Set(params.recipientUserIds)).filter(Boolean);
    let recipients = requested;
    if (requested.length > 0) {
      const members = await this.prisma.companyMembership.findMany({
        where: { companyId: params.companyId, userId: { in: requested }, status: "ACTIVE" },
        select: { userId: true },
      });
      const allowed = new Set(members.map((m) => m.userId));
      recipients = requested.filter((userId) => allowed.has(userId));
    }

    let event: { id: string };
    try {
      event = await this.prisma.automationEvent.create({
        data: {
          companyId: params.companyId,
          eventKey,
          ruleId: params.ruleId,
          entityId: params.entityId,
          outcome: "in_progress",
          notifiedCount: 0,
        },
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        const existing = await this.prisma.automationEvent.findUnique({
          where: { companyId_eventKey: { companyId: params.companyId, eventKey } },
        });
        return { ...existing, outcome: "skipped_duplicate" };
      }
      throw error;
    }

    if (recipients.length === 0) {
      return this.prisma.automationEvent.update({
        where: { id: event.id },
        data: { outcome: "skipped_no_recipients", notifiedCount: 0 },
      });
    }

    const results = await Promise.allSettled(
      recipients.map((userId) =>
        this.notifications.create({
          companyId: params.companyId,
          userId,
          type: "automation_reminder",
          titleKey: "notifications.automation_reminder.title",
          bodyKey: "notifications.automation_reminder.body",
          title: params.title,
          message: params.message,
          params: { automationEventId: event.id, ruleId: (event as any).ruleId ?? null },
          link: params.link,
        }),
      ),
    );
    const successCount = results.filter((r) => r.status === "fulfilled").length;
    const failures = results
      .filter((r): r is PromiseRejectedResult => r.status === "rejected")
      .map((r) => errorMessage(r.reason))
      .slice(0, 3);

    return this.prisma.automationEvent.update({
      where: { id: event.id },
      data: {
        outcome: successCount > 0 ? "notified" : "failed",
        notifiedCount: successCount,
        errorMessage: failures.length > 0 ? failures.join("; ") : null,
      },
    });
  }

  async scanOverdueInvoices(companyId: string) {
    const now = new Date();
    const overdue = await this.prisma.invoice.findMany({
      where: {
        companyId,
        deletedAt: null,
        status: { in: ["PENDING", "SENT"] },
        dueDate: { lt: now },
      },
      take: 50,
    });

    const admins = await this.prisma.companyMembership.findMany({
      where: { companyId, status: "ACTIVE", role: { in: ["SUPER_ADMIN", "ADMIN", "MANAGER"] } },
      select: { userId: true },
    });
    const adminIds = admins.map((a) => a.userId);

    const results: Array<Record<string, unknown>> = [];
    for (const inv of overdue) {
      try {
        const ev = await this.fireIdempotent({
          companyId,
          ruleId: "invoice_overdue",
          entityId: inv.id,
          period: "day",
          recipientUserIds: adminIds,
          title: `فاتورة متأخرة: ${inv.invoiceNumber}`,
          message: `الفاتورة ${inv.invoiceNumber} تجاوزت تاريخ الاستحقاق.`,
          link: `/finance/invoices/${inv.id}`,
        });
        results.push(ev as Record<string, unknown>);
      } catch (error) {
        results.push({
          invoiceId: inv.id,
          invoiceNumber: inv.invoiceNumber,
          outcome: "failed",
          errorMessage: errorMessage(error),
        });
      }
    }
    return { scanned: overdue.length, events: results };
  }
}
