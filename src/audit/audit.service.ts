import { BadRequestException, NotFoundException, Injectable } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service.js";
import { AuditLog, Prisma } from "@prisma/client";

/** Redaction list: keys/paths that must be omitted from before/after Json fields. */
const SENSITIVE_PATTERNS = [
  "password",
  "passw",
  "token",
  "secret",
  "api_key",
  "api-key",
  "ssn",
  "social_security",
  "salary",
  "credit_card",
  "cvv",
  " bank_account",
];

/**
 * Sanitize a JSON value by removing or redacting sensitive fields.
 * Recursively processes objects and arrays.
 * Gate B1: returns a Prisma-compatible JSON input value (no `any` casts).
 * Non-JSON primitives (bigint/symbol/function) are coerced to strings so the
 * result is always serializable; undefined object entries are omitted, which
 * matches JSON serialization semantics.
 */
function sanitizeJsonValue(value: unknown): Prisma.InputJsonValue | null | undefined {
  if (value === null || value === undefined) return value;

  if (typeof value === "string") {
    // Mask potential secret strings that look like values
    const lower = value.toLowerCase();
    if (
      lower.includes("password") ||
      lower.includes("token") ||
      lower.includes("secret") ||
      lower.includes("api_key") ||
      lower.includes("ssn") ||
      lower.includes("salary")
    ) {
      return value.replace(/./g, "*");
    }
    return value;
  }

  if (typeof value === "number" || typeof value === "boolean") {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((entry) => sanitizeJsonValue(entry) ?? null);
  }

  if (typeof value === "object") {
    const sanitized: Record<string, Prisma.InputJsonValue | null> = {};
    for (const [key, val] of Object.entries(value) as [string, unknown][]) {
      // Check if the key itself is a sensitive field name
      const lowerKey = key.toLowerCase();
      if (
        SENSITIVE_PATTERNS.some((pattern) => lowerKey.includes(pattern))
      ) {
        // Omit this key entirely if it's clearly sensitive
        continue;
      }
      const sanitizedVal = sanitizeJsonValue(val);
      if (sanitizedVal !== undefined) {
        sanitized[key] = sanitizedVal;
      }
    }
    return sanitized;
  }

  // Non-JSON primitive (bigint, symbol, function): store a string representation
  return String(value);
}

/** WP-10: Create a new audit log entry */
interface CreateAuditDto {
  actorUserId?: string;
  action: string;
  resourceType: string;
  resourceId?: string;
  before?: unknown;
  after?: unknown;
  ip?: string;
  companyId?: string;
}

/** WP-10: Response DTO for audit log entries */
interface AuditLogResponse {
  id: string;
  companyId?: string;
  actorUserId?: string;
  action: string;
  resourceType: string;
  resourceId?: string;
  before?: unknown;
  after?: unknown;
  ip?: string;
  createdAt: string;
}

/** WP-10: Sanitize before/after data before persisting */
function redactSensitiveData(data: unknown): Prisma.InputJsonValue | null | undefined {
  return sanitizeJsonValue(data);
}

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  /** Convenience wrapper for services passing a single audit payload object. */
  async log(dto: CreateAuditDto & { companyId: string; actorUserId: string }): Promise<AuditLogResponse> {
    return this.record(dto.companyId, dto.actorUserId, dto);
  }

  /** Create a new audit log entry (with sensitive data redaction) */
  async record(
    companyId: string,
    actorUserId: string,
    dto: CreateAuditDto
  ): Promise<AuditLogResponse> {
    const sanitizedBefore = redactSensitiveData(dto.before);
    const sanitizedAfter = redactSensitiveData(dto.after);

    const created = await this.prisma.auditLog.create({
      data: {
        companyId,
        actorUserId,
        action: dto.action,
        resourceType: dto.resourceType,
        resourceId: dto.resourceId,
        // Gate B1: Prisma nullable Json columns require explicit null markers
        // (DbNull = SQL NULL when absent; JsonNull = JSON null when sanitized).
        before: dto.before !== undefined ? (sanitizedBefore ?? Prisma.JsonNull) : Prisma.DbNull,
        after: dto.after !== undefined ? (sanitizedAfter ?? Prisma.JsonNull) : Prisma.DbNull,
        ip: dto.ip,
        createdAt: new Date(),
      },
    });

    return {
      id: created.id,
      companyId: created.companyId ?? undefined,
      actorUserId: created.actorUserId ?? undefined,
      action: created.action,
      resourceType: created.resourceType,
      resourceId: created.resourceId ?? undefined,
      before: created.before,
      after: created.after,
      ip: created.ip ?? undefined,
      createdAt: created.createdAt.toISOString(),
    };
  }

  /**
   * Gate B1: public membership check used by the controller before recording.
   * Replaces the controller's former direct access to the private prisma field.
   * Behavior preserved: throws BadRequestException when the actor is not an
   * ACTIVE member of the company.
   */
  async assertActiveMembership(companyId: string, actorUserId: string): Promise<void> {
    const membership = await this.prisma.companyMembership.findFirst({
      where: {
        userId: actorUserId,
        companyId,
        status: "ACTIVE",
      },
    });
    if (!membership) {
      throw new BadRequestException("Actor is not an active member of this company");
    }
  }

  /** Get recent audit logs with pagination and filtering */
  async getRecent(
    companyId: string,
    options: {
      limit?: number;
      offset?: number;
      actorUserId?: string;
      action?: string;
      resourceType?: string;
      startDate?: Date;
      endDate?: Date;
    } = {}
  ): Promise<{ records: AuditLogResponse[]; total: number }> {
    const {
      limit = 100,
      offset = 0,
      actorUserId,
      action,
      resourceType,
      startDate,
      endDate,
    } = options;

    const where: any = {
      companyId,
    };

    if (actorUserId) {
      where.actorUserId = actorUserId;
    }
    if (action) {
      where.action = action;
    }
    if (resourceType) {
      where.resourceType = resourceType;
    }
    if (startDate || endDate) {
      where.createdAt = {};
      if (startDate) {
        where.createdAt!.gte = startDate;
      }
      if (endDate) {
        where.createdAt!.lte = endDate;
      }
    }

    const [records, total] = await Promise.all([
      this.prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: offset,
        take: limit,
        select: {
          id: true,
          companyId: true,
          actorUserId: true,
          action: true,
          resourceType: true,
          resourceId: true,
          before: true,
          after: true,
          ip: true,
          createdAt: true,
        },
      }),
      this.prisma.auditLog.count({ where }),
    ]);

    const responseRecords: AuditLogResponse[] = records.map((r) => ({
      id: r.id,
      companyId: r.companyId ?? undefined,
      actorUserId: r.actorUserId ?? undefined,
      action: r.action,
      resourceType: r.resourceType,
      resourceId: r.resourceId ?? undefined,
      before: r.before,
      after: r.after,
      ip: r.ip ?? undefined,
      createdAt: r.createdAt.toISOString(),
    }));

    return { records: responseRecords, total };
  }

  /** Get audit logs for a specific company with company scoping */
  async getCompanyLogs(companyId: string, options: {
    limit?: number;
    offset?: number;
    actorUserId?: string;
    action?: string;
    resourceType?: string;
    startDate?: Date;
    endDate?: Date;
  } = {}): Promise<{ records: AuditLogResponse[]; total: number }> {
    return this.getRecent(companyId, options);
  }
}