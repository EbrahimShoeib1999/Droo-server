import { Injectable } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { NotificationsService } from "../notifications/notifications.service.js";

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

    const existing = await this.prisma.automationEvent.findUnique({
      where: { companyId_eventKey: { companyId: params.companyId, eventKey } },
    });
    if (existing) {
      return { ...existing, outcome: "skipped_duplicate" };
    }

    const recipients = Array.from(new Set(params.recipientUserIds)).filter(Boolean);
    if (recipients.length === 0) {
      return this.prisma.automationEvent.create({
        data: {
          companyId: params.companyId,
          eventKey,
          ruleId: params.ruleId,
          entityId: params.entityId,
          outcome: "skipped_no_recipients",
          notifiedCount: 0,
        },
      });
    }

    await Promise.all(
      recipients.map((userId) =>
        this.notifications.create({
          companyId: params.companyId,
          userId,
          title: params.title,
          message: params.message,
          type: "reminder",
          link: params.link,
        }),
      ),
    );

    return this.prisma.automationEvent.create({
      data: {
        companyId: params.companyId,
        eventKey,
        ruleId: params.ruleId,
        entityId: params.entityId,
        outcome: "notified",
        notifiedCount: recipients.length,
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

    const results = [];
    for (const inv of overdue) {
      const ev = await this.fireIdempotent({
        companyId,
        ruleId: "invoice_overdue",
        entityId: inv.id,
        period: "day",
        recipientUserIds: adminIds,
        title: `Invoice overdue: ${inv.invoiceNumber}`,
        message: `Invoice ${inv.invoiceNumber} passed due date.`,
        link: `/finance/invoices/${inv.id}`,
      });
      results.push(ev);
    }
    return { scanned: overdue.length, events: results };
  }
}
