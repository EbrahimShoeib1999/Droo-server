import { BadRequestException } from "@nestjs/common";

/**
 * The list conventions every real-estate resource speaks (docs/API-REALESTATE.md §0.2–0.3):
 * `page`/`limit` with a hard cap, one free-text `q`, and `sort=<field>:<asc|desc>` against a
 * per-resource allowlist.
 *
 * Shared by the owners slice (owners, ownerships, agreements, statements) and the services
 * slice (service charges, meters, meter readings) so the two folders cannot drift apart.
 */

export interface ListSort {
  field: string;
  direction: "asc" | "desc";
}

export interface ListQuery {
  page: number;
  limit: number;
  skip: number;
  take: number;
  q?: string;
  sort: ListSort;
}

export interface RawListQuery {
  page?: string | number;
  limit?: string | number;
  q?: string;
  sort?: string;
}

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

function badField(field: string, allowed: readonly string[], message?: string): never {
  throw new BadRequestException({
    message: message ?? `Invalid ${field}`,
    errors: { [field]: [message ?? `allowed: ${allowed.join(", ")}`] },
  });
}

function toInt(value: string | number | undefined, field: string): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || !Number.isInteger(n)) {
    badField(field, [], `${field} must be an integer`);
  }
  return n as number;
}

/**
 * Parses `page`, `limit`, `q` and `sort`. A sort field outside the allowlist is a 400 that
 * names the field and what is allowed — never a silent fall back to the default order, which
 * would hand the caller a different page than the one it asked for.
 */
export function parseListQuery(
  raw: RawListQuery,
  allowedSort: readonly string[],
  defaultField = "createdAt",
): ListQuery {
  const page = toInt(raw.page, "page") ?? 1;
  if (page < 1) badField("page", [], "page must be 1 or greater");

  const rawLimit = toInt(raw.limit, "limit") ?? DEFAULT_LIMIT;
  if (rawLimit < 1) badField("limit", [], "limit must be 1 or greater");
  const limit = Math.min(rawLimit, MAX_LIMIT);

  let sort: ListSort = { field: defaultField, direction: "desc" };
  const rawSort = raw.sort?.trim();
  if (rawSort) {
    const [field, rawDirection] = rawSort.split(":");
    if (!field) badField("sort", allowedSort, "sort must be <field>:<asc|desc>");
    if (!allowedSort.includes(field)) {
      badField("sort", allowedSort, `sort field "${field}" is not allowed; allowed: ${allowedSort.join(", ")}`);
    }
    const direction = (rawDirection ?? "asc").trim().toLowerCase();
    if (direction !== "asc" && direction !== "desc") {
      badField("sort", allowedSort, `sort direction must be asc or desc`);
    }
    sort = { field, direction: direction as "asc" | "desc" };
  }

  const q = raw.q?.trim();
  return {
    page,
    limit,
    skip: (page - 1) * limit,
    take: limit,
    ...(q ? { q } : {}),
    sort,
  };
}

/** `q` matched case-insensitively across the given text columns. */
export function containsAny(q: string | undefined, fields: readonly string[]) {
  if (!q) return undefined;
  return fields.map((field) => ({
    [field]: { contains: q, mode: "insensitive" as const },
  }));
}

/** The `{items,total,page,limit}` body every list endpoint returns inside `data`. */
export function pageOf<T>(items: T[], total: number, query: ListQuery) {
  return { items, total, page: query.page, limit: query.limit };
}

/** `YYYY-MM-DD` (or a full ISO timestamp) to a Date; anything else is a 400. */
export function parseDate(value: string | undefined, field: string): Date | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    badField(field, [], `${field} must be an ISO date`);
  }
  return date as Date;
}

export function requireDate(value: string | undefined, field: string): Date {
  const date = parseDate(value, field);
  if (!date) badField(field, [], `${field} is required`);
  return date;
}

/**
 * Named filters only: an unknown query parameter is a 400 that names it, never a filter that is
 * silently dropped (a client that asked for `status=paid` and got every status back would
 * paginate the wrong list and never know).
 */
export function assertKnownParams(
  raw: Record<string, unknown>,
  allowed: readonly string[],
  label = "query",
): void {
  const unknown = Object.keys(raw).filter((key) => !allowed.includes(key));
  if (unknown.length === 0) return;
  throw new BadRequestException({
    message: `Unknown ${label} parameter "${unknown[0]}"`,
    errors: { [unknown[0]]: [`unknown parameter; allowed: ${allowed.join(", ")}`] },
  });
}
