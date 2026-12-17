import { BadRequestException } from "@nestjs/common";

/**
 * Allowed values for the text columns that behave like states.
 *
 * These columns are plain strings in the database, so any endpoint could write
 * any word into them ("bogus", "annual" instead of "ANNUAL"). One registry, one
 * Prisma middleware (see PrismaService), so every write path is covered without
 * a migration over existing rows.
 *
 * Matching is case-insensitive: the frontend speaks lower case ("todo",
 * "in_progress") and older rows are upper case ("TODO"), and both are the same
 * state. The value is stored exactly as the caller sent it; only invented values
 * are refused.
 */
export const STATE_VALUE_RULES: Record<string, Record<string, readonly string[]>> = {
  DepartmentTask: {
    status: ["TODO", "IN_PROGRESS", "IN_REVIEW", "DONE", "BLOCKED"],
    priority: ["LOW", "MEDIUM", "HIGH", "URGENT"],
    type: ["TASK", "SUBTASK", "PROJECT"],
  },
  Project: {
    status: ["PLANNING", "ACTIVE", "IN_PROGRESS", "ON_HOLD", "COMPLETED", "CANCELLED", "ARCHIVED"],
    priority: ["LOW", "MEDIUM", "HIGH", "URGENT"],
  },
  Sprint: {
    status: ["PLANNED", "ACTIVE", "COMPLETED"],
  },
  Lead: {
    priority: ["LOW", "MEDIUM", "HIGH"],
  },
  CrmTask: {
    status: ["PENDING", "IN_PROGRESS", "COMPLETED", "CANCELLED"],
    priority: ["LOW", "MEDIUM", "HIGH"],
  },
  Attendance: {
    status: ["PRESENT", "LATE", "ABSENT", "HALF_DAY", "HALF-DAY"],
  },
  PerformanceCycle: {
    status: ["DRAFT", "ACTIVE", "COMPLETED", "CLOSED"],
    type: ["ANNUAL", "SEMI_ANNUAL", "QUARTERLY", "MONTHLY"],
  },
};

/** Throws 400 when `data` carries a value outside the registry for that model. */
export function assertStateValues(model: string | undefined, data: unknown): void {
  if (!model || !data || typeof data !== "object") return;
  const rules = STATE_VALUE_RULES[model];
  if (!rules) return;

  const records = Array.isArray(data) ? data : [data];
  for (const record of records) {
    if (!record || typeof record !== "object") continue;
    for (const [field, allowed] of Object.entries(rules)) {
      const value = (record as Record<string, unknown>)[field];
      if (value === undefined || value === null) continue;
      if (typeof value !== "string") {
        throw new BadRequestException(
          `${model}.${field} must be a string; allowed: ${allowed.join(", ")}`,
        );
      }
      const normalised = value.trim().toLowerCase();
      if (!allowed.some((a) => a.toLowerCase() === normalised)) {
        throw new BadRequestException(
          `Invalid ${model}.${field} "${value}"; allowed: ${allowed.join(", ")}`,
        );
      }
    }
  }
}

/** The arguments a write carries its values in, per Prisma action. */
export function statePayloads(action: string, args: any): unknown[] {
  if (!args || typeof args !== "object") return [];
  switch (action) {
    case "create":
    case "update":
    case "updateMany":
    case "createMany":
      return [args.data];
    case "upsert":
      return [args.create, args.update];
    default:
      return [];
  }
}
