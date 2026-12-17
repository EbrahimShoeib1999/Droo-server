import {
  Injectable,
  BadRequestException,
} from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { Prisma } from "@prisma/client";

/**
 * PlatformAuditService — WP-SaaS-08A platform-level audit logging for privileged actions.
 *
 * Records immutable audit events for platform-control-plane operations:
 * company created, company status changed, plan created/updated, subscription changed,
 * module enabled/disabled, entitlement changed, platform-admin privileged action,
 * suspension/activation, important configuration changes.
 *
 * Audit records identify actor, action, target entity, company/tenant context where
 * applicable, timestamp, and relevant metadata. Sensitive secrets are never stored.
 */
export interface PlatformAuditRecordInput {
  actorId: string;
  actorEmail?: string;
  action: string;
  category?: string;
  targetTenant?: string | null;
  targetEntity?: string | null;
  targetId?: string | null;
  correlationId?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  details?: Record<string, unknown> | null;
}

@Injectable()
export class PlatformAuditService {
  constructor(private readonly prisma: PrismaService) {}

  async record(input: PlatformAuditRecordInput) {
    // Sanitize sensitive keys from details before persisting.
    const sanitizedDetails = input.details
      ? this.sanitizeDetails(input.details)
      : null;

    return this.prisma.platformAuditLog.create({
      data: {
        actorId: input.actorId,
        actorEmail: input.actorEmail ?? "",
        action: input.action,
        category: input.category ?? "PLATFORM_ADMIN",
        targetTenant: input.targetTenant ?? null,
        targetEntity: input.targetEntity ?? null,
        targetId: input.targetId ?? null,
        correlationId: input.correlationId ?? null,
        details: sanitizedDetails !== null ? (sanitizedDetails as Prisma.InputJsonValue) : Prisma.DbNull,
        ipAddress: input.ipAddress ?? null,
        userAgent: input.userAgent ?? null,
      },
    });
  }

  async list(page = 1, limit = 20) {
    const p = Math.max(1, page);
    const l = Math.min(100, Math.max(1, limit));
    const [items, total] = await Promise.all([
      this.prisma.platformAuditLog.findMany({
        skip: (p - 1) * l,
        take: l,
        orderBy: { timestamp: "desc" },
      }),
      this.prisma.platformAuditLog.count(),
    ]);
    // the console reads entity / entityId / userId / userName
    const shaped = items.map((row) => ({
      ...row,
      entity: row.targetEntity,
      entityId: row.targetId,
      userId: row.actorId,
      userName: row.actorEmail,
    }));
    return { items: shaped, total, page: p, limit: l };
  }

  private sanitizeDetails(details: Record<string, unknown>): Record<string, unknown> {
    const SENSITIVE_PATTERNS = [
      "password", "passw", "token", "secret", "api_key", "api-key",
      "ssn", "social_security", "salary", "credit_card", "cvv",
      "bank_account",
    ];
    const sanitized: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(details)) {
      const lowerKey = key.toLowerCase();
      if (SENSITIVE_PATTERNS.some((p) => lowerKey.includes(p))) {
        continue; // omit sensitive fields entirely
      }
      sanitized[key] = value;
    }
    return sanitized;
  }

  /** Validate that the actor is a platform admin (used by controllers before recording). */
  async assertPlatformAdmin(actorId: string): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { id: actorId },
      select: { isPlatformAdmin: true, deletedAt: true },
    });
    if (!user || user.deletedAt || user.isPlatformAdmin !== true) {
      throw new BadRequestException("Actor is not an active platform administrator");
    }
  }
}
