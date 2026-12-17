import { BadRequestException } from "@nestjs/common";

/**
 * Allowed values for the text columns that behave like states, in their
 * canonical form.
 *
 * These columns are plain strings in the database, so any endpoint could write
 * any word into them ("bogus", "annual" instead of "annual"). One registry, and
 * every write path calls it: the value is matched case-insensitively, stored in
 * the canonical form below, and anything outside the vocabulary is a 400 that
 * lists what is allowed.
 *
 * The canonical form is the one the frontend speaks (lower case: "todo",
 * "in_progress"), because the screens compare against those literals; the rows
 * written earlier in upper case were normalised by
 * 20261217200000_normalise_state_values.
 */
export const STATE_VALUE_RULES: Record<string, Record<string, readonly string[]>> = {
  DepartmentTask: {
    status: ["todo", "in_progress", "in_review", "done", "blocked"],
    priority: ["low", "medium", "high", "urgent"],
    type: ["task", "subtask", "project"],
  },
  Project: {
    status: ["planning", "active", "in_progress", "on_hold", "completed", "cancelled", "archived"],
    priority: ["low", "medium", "high", "urgent"],
  },
  Sprint: {
    status: ["planned", "active", "completed"],
  },
  Lead: {
    priority: ["low", "medium", "high"],
  },
  CrmTask: {
    status: ["pending", "in_progress", "completed", "cancelled"],
    priority: ["low", "medium", "high"],
  },
  CrmContract: {
    status: ["draft", "final", "active"],
  },
  CrmQuotation: {
    status: ["draft", "sent"],
  },
  Attendance: {
    status: ["present", "late", "absent", "half-day", "half_day"],
  },
  PerformanceCycle: {
    status: ["draft", "active", "completed", "closed"],
    type: ["annual", "semi_annual", "quarterly", "monthly"],
  },
  FmWorkOrder: {
    status: ["requested", "assigned", "in_progress", "on_hold", "completed", "cancelled"],
    priority: ["low", "medium", "high", "urgent"],
  },
  RemProperty: {
    status: ["active", "under_development", "archived"],
  },
  MktCampaign: {
    status: ["draft", "approved", "active", "paused", "completed", "cancelled"],
  },
  Meeting: {
    status: ["scheduled", "cancelled"],
  },
  UserPresence: {
    status: ["online", "away", "busy", "offline"],
  },
  ChatConversation: {
    type: ["dm", "channel"],
  },
};

/**
 * Validates the state fields on `data` and rewrites them to the canonical form
 * in place. Throws 400 naming the field and the allowed values.
 */
export function assertStateValues(model: string | undefined, data: unknown): void {
  if (!model || !data || typeof data !== "object") return;
  const rules = STATE_VALUE_RULES[model];
  if (!rules) return;

  const records = Array.isArray(data) ? data : [data];
  for (const record of records) {
    if (!record || typeof record !== "object") continue;
    for (const [field, allowed] of Object.entries(rules)) {
      const target = record as Record<string, unknown>;
      const value = target[field];
      if (value === undefined || value === null) continue;
      if (typeof value !== "string") {
        throw new BadRequestException(
          `${model}.${field} must be a string; allowed: ${allowed.join(", ")}`,
        );
      }
      const match = allowed.find((a) => a.toLowerCase() === value.trim().toLowerCase());
      if (!match) {
        throw new BadRequestException(
          `Invalid ${model}.${field} "${value}"; allowed: ${allowed.join(", ")}`,
        );
      }
      target[field] = match;
    }
  }
}
