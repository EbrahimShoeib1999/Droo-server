import { Injectable } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service";

@Injectable()
export class PlatformAuditService {
  constructor(private readonly prisma: PrismaService) {}

  async record(actorId: string, action: string, target: string, companyId?: string, reason?: string, before?: any, after?: any) {
    return this.prisma.platformAuditLog.create({
      data: { actorId, actorEmail: "", action, category: "PLATFORM_ADMIN", targetTenant: companyId ?? null, targetEntity: target, targetId: target, details: { reason, before, after } as any },
    });
  }

  async list(page = 1, limit = 20) {
    const p = Math.max(1, page); const l = Math.min(100, Math.max(1, limit));
    const [items, total] = await Promise.all([
      this.prisma.platformAuditLog.findMany({ skip: (p - 1) * l, take: l, orderBy: { timestamp: "desc" } }),
      this.prisma.platformAuditLog.count(),
    ]);
    return { items, total, page: p, limit: l };
  }
}
